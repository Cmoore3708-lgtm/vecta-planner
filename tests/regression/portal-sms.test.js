import test from 'node:test';
import assert from 'node:assert/strict';
import {portalSmsAction,portalSmsAuthorized,smsVerifyProvider,ukPortalMobile,smsPortalScope,smsConsentVersion} from '../../lib/portal-sms.js';
import {verifyProgressToken} from '../../lib/job-progress.js';

const now=Date.parse('2026-12-11T10:00:00Z'),secret='synthetic app secret';
const phone='+447700900123', registration='AB12CDE', sid='VE'+'a'.repeat(32);
const primary={id:'00000000-0000-0000-0000-000000000001',customer_phone:'07700 900123',registration:'AB12 CDE',booking_date:'2026-12-11',status:'booked',customer_email:''};
const input={action:'portal-sms-start',registration,phone,consent:smsConsentVersion};
const env={VECTA_SMS_BOOKING_ENABLED:'1'};
const cookie=value=>value.split(';')[0];
function harness(initial,{scope={mode:'public'},failConsent=false}={}){
 let jobs=initial, sends=[], checks=[], receipts=[], used=false;
 const db=async (path,options)=>{
  if(path==='portal_sms_consents'){
   if(failConsent)return [];
   receipts.push(JSON.parse(options.body));
   return [{id:'00000000-0000-0000-0000-000000000050'}];
  }
  const id=new URLSearchParams(path.split('?')[1]).get('id');
  return id?jobs.filter(job=>'eq.'+job.id===id):jobs;
 };
 const provider={start:async to=>{assert.ok(receipts.length>sends.length);sends.push(to);return {status:'pending',sid,to};},verify:async (id,code)=>{
  checks.push(id);if(code!=='123456'||used)return null;used=true;return {status:'approved',sid,to:phone};
 }};
 const call=(body,cookie='')=>portalSmsAction(db,{headers:{cookie}},body,{now,secret,provider,scope,delay:()=>{}});
 return {call,sends,checks,receipts,change:value=>{jobs=value;}};
}
test('UK mobile formats match without accepting landlines, personal 070 or pagers',()=>{
 for(const value of ['07700 900123','+44 (7700) 900-123','00447700900123'])assert.equal(ukPortalMobile(value),phone);
 for(const value of ['0191 555 5555','07000900123','07600900123','+337700900123','07700900123 ext 4'])assert.equal(ukPortalMobile(value),'');
});
test('walk-in booking unlocks with the correct code and only that booking',async()=>{
 const h=harness([primary]),started=await h.call(input);
 assert.deepEqual(h.sends,[phone]);assert.deepEqual(h.receipts,[{
  job_id:primary.id,recipient_phone:phone,notice_version:smsConsentVersion,consented_at:new Date(now).toISOString(),mode:'public'
 }]);assert.deepEqual(Object.keys(started.data),['challenge']);
 const check={action:'portal-sms-check',challenge:started.data.challenge,code:'123456'};
 await assert.rejects(h.call(check),e=>e.status===401);
 await assert.rejects(h.call({...check,code:'654321'},cookie(started.cookie)),e=>e.status===401);
 const accepted=await h.call(check,cookie(started.cookie));
 assert.equal(verifyProgressToken(accepted.data.token,secret,now).id,primary.id);
 const req={headers:{cookie:cookie(accepted.cookie[0])}};
 assert.match(accepted.cookie[0],/HttpOnly; Secure; SameSite=Strict/);
 assert.equal(portalSmsAuthorized(req,primary,{now,secret,env}),true);
 for(const altered of [{status:'cancelled'},{customer_phone:'07700 900124'},{id:'00000000-0000-0000-0000-000000000002'},{booking_date:'2026-12-12'}]){
  assert.equal(portalSmsAuthorized(req,{...primary,...altered},{now,secret,env}),false);
 }
 assert.equal(portalSmsAuthorized(req,primary,{now:now+86400000,secret,env}),false);
 await assert.rejects(h.call(check,cookie(started.cookie)),e=>e.status===401);
});
test('non-matching or ambiguous bookings never initiate a text',async()=>{
 for(const jobs of [[],[{...primary,customer_phone:'07700 900124'}],[primary,{...primary,id:'00000000-0000-0000-0000-000000000002'}],[primary,{...primary,id:'00000000-0000-0000-0000-000000000002',customer_phone:'07700 900124'}]]){
  const h=harness(jobs),started=await h.call(input);
  assert.deepEqual(h.sends,[]);assert.deepEqual(Object.keys(started.data),['challenge']);
  await assert.rejects(h.call({action:'portal-sms-check',challenge:started.data.challenge,code:'123456'},cookie(started.cookie)),e=>e.status===401);
 }
});
test('changing the customer after a code request invalidates it before provider check',async()=>{
 const h=harness([primary]),started=await h.call(input);h.change([{...primary,customer_name:'New customer'}]);
 await assert.rejects(h.call({action:'portal-sms-check',challenge:started.data.challenge,code:'123456'},cookie(started.cookie)),e=>e.status===401);
 assert.deepEqual(h.checks,[]);
});
test('SMS is off without explicit enablement and a configured verification provider',async()=>{
 assert.equal(smsVerifyProvider({VECTA_SMS_BOOKING_ENABLED:'1'}),null);
 const config=await portalSmsAction(null,{}, {action:'portal-sms-config'},{provider:null});
 assert.deepEqual(config,{data:{enabled:false}});
});
test('provider checks use the verification SID, not a user-supplied phone',async()=>{
 const service='VA'+'a'.repeat(32),account='AC'+'b'.repeat(32),key='SK'+'c'.repeat(32),requests=[];
 const provider=smsVerifyProvider({VECTA_SMS_BOOKING_ENABLED:'1',TWILIO_ACCOUNT_SID:account,TWILIO_VERIFY_SERVICE_SID:service,TWILIO_VERIFY_API_KEY:key,TWILIO_VERIFY_API_SECRET:'synthetic'},async(url,options)=>{
  requests.push([url,Object.fromEntries(options.body)]);return Response.json({service_sid:service,account_sid:account,status:'pending'});
 });
 await provider.start(phone,'192.0.2.1');await provider.verify(sid,'123456');
 assert.deepEqual(requests[0],[`https://verify.twilio.com/v2/Services/${service}/Verifications`,{To:phone,Channel:'sms','RateLimits[ip]':'192.0.2.1'}]);
 assert.deepEqual(requests[1],[`https://verify.twilio.com/v2/Services/${service}/VerificationCheck`,{VerificationSid:sid,Code:'123456'}]);
});

test('without explicit opt-in or a confirmed consent receipt nothing is sent',async()=>{
 const missing=harness([primary]);
 await assert.rejects(missing.call({...input,consent:undefined}),e=>e.status===409);
 assert.deepEqual(missing.sends,[]);
 const failed=harness([primary],{failConsent:true});
 const result=await failed.call(input);
 assert.deepEqual(Object.keys(result.data),['challenge']);
 assert.deepEqual(failed.sends,[]);
});
test('pilot requires a staff access key and remains limited to one job and handset',async()=>{
 const pilotKey='p'.repeat(43);
 const env={VECTA_SMS_PILOT_JOB_ID:primary.id,VECTA_SMS_PILOT_PHONE:phone,VECTA_SMS_PILOT_KEY:pilotKey};
 assert.equal(smsPortalScope(env,{}),null);
 assert.equal(smsPortalScope(env,{pilot:true,pilotKey:'wrong'}),null);
 const scope=smsPortalScope(env,{pilot:true,pilotKey});
 assert.deepEqual(scope,{mode:'pilot',id:primary.id,phone});
 const other={...primary,id:'00000000-0000-0000-0000-000000000003'};
 const wrong=harness([other],{scope});
 await wrong.call(input);assert.deepEqual(wrong.sends,[]);
 const ok=harness([primary],{scope});
 assert.deepEqual((await ok.call({action:'portal-sms-config'})).data,{enabled:false});
 const started=await ok.call(input);
 const done=await ok.call({action:'portal-sms-check',challenge:started.data.challenge,code:'123456'},cookie(started.cookie));
 const req={headers:{cookie:cookie(done.cookie[0])}};
 assert.equal(portalSmsAuthorized(req,primary,{now,secret,env}),true);
 assert.equal(portalSmsAuthorized(req,primary,{now,secret,env:{}}),false);
 assert.equal(ok.receipts[0].mode,'pilot');
});
