import {createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {issueProgressToken, londonDay, progressSecret, trackable, uuid} from './job-progress.js';
import {isTestProject} from '../api/_database-environment.js';

const cookieName='__Host-vecta-sms-booking';
const day=86400000;
export const smsConsentVersion='booking-sms-v1';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const invalid=()=>fail('The code was not accepted. Check it or request a new one.',401);
const normaliseReg=value=>String(value||'').toUpperCase().replace(/[\s-]/g,'');
const digest=(secret,purpose,value)=>createHmac('sha256',secret).update('vecta-sms-v1:'+purpose+':'+value).digest('base64url');
function equal(a,b){
 const left=Buffer.from(String(a)),right=Buffer.from(String(b));
 return left.length===right.length&&timingSafeEqual(left,right);
}
export function ukPortalMobile(value){
 if(typeof value!=='string'||value.length>35||!/^[+\d ().-]+$/.test(value))return '';
 const number=value.replace(/[ ().-]/g,'').replace(/^0044/,'+44').replace(/^0(?=7)/,'+44');
 return /^\+447(?:[1-5]|[7-9])\d{8}$/.test(number)?number:'';
}
function encode(secret,purpose,value){
 const raw=Buffer.from(JSON.stringify(value)).toString('base64url');
 return raw+'.'+digest(secret,purpose,raw);
}
function decode(secret,purpose,token,now){
 if(typeof token!=='string'||token.length>500||!/^[-\w]+\.[-\w]{43}$/.test(token))return null;
 const [raw,signature]=token.split('.');
 if(!equal(signature,digest(secret,purpose,raw)))return null;
 try{const claims=JSON.parse(Buffer.from(raw,'base64url'));return Number.isSafeInteger(claims.exp)&&claims.exp>now?claims:null;}catch{return null;}
}
function seal(secret,value){
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(digest(secret,'encryption','pending'),'base64url'),iv);
 const ciphertext=Buffer.concat([cipher.update(JSON.stringify(value),'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url');
}
function unseal(secret,value,now){
 if(typeof value!=='string'||!/^[-\w]{60,500}$/.test(value))return null;
 try{
  const raw=Buffer.from(value,'base64url'),decipher=createDecipheriv('aes-256-gcm',Buffer.from(digest(secret,'encryption','pending'),'base64url'),raw.subarray(0,12));
  decipher.setAuthTag(raw.subarray(12,28));
  const result=JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)),decipher.final()]));
  return Number.isSafeInteger(result.exp)&&result.exp>now?result:null;
 }catch{return null;}
}
const bookingBinding=(secret,job)=>digest(secret,'booking',JSON.stringify([
 job.id,normaliseReg(job.registration),ukPortalMobile(job.customer_phone),
 String(job.customer_email||'').trim().toLowerCase(),job.booking_date,job.customer_id||'',String(job.customer_name||'').trim().toLowerCase()
]));
const current=(job,now)=>trackable(job)&&(!job.archived||['completed','invoiced','invoice_created','ready_to_invoice','work_complete'].includes(job.status))&&Date.parse(job.booking_date+'T00:00:00Z')+8*day>now;
const cookie=(value,seconds)=>cookieName+'='+value+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+seconds;
export const clearPortalSmsCookie=()=>cookie('',0);
export function readPortalSms(req){
 return String(req.headers?.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith(cookieName+'='))?.slice(cookieName.length+1)||'';
}
export function portalSmsAuthorized(req,job,{now=Date.now(),secret=progressSecret(),env=process.env}={}){
 if(!job||!current(job,now)||!ukPortalMobile(job.customer_phone))return false;
 const claim=decode(secret,'session',readPortalSms(req),now);
 if(!claim)return false;
 const pilot=claim.mode==='pilot'?smsPilot(env):null;
 return (claim.mode==='public'?env.VECTA_SMS_BOOKING_ENABLED==='1':!!pilot&&job.id===pilot.id&&ukPortalMobile(job.customer_phone)===pilot.phone)&&equal(claim.binding,bookingBinding(secret,job));
}
export function smsPilot(env=process.env){
 const id=env.VECTA_SMS_PILOT_JOB_ID,phone=ukPortalMobile(env.VECTA_SMS_PILOT_PHONE),key=env.VECTA_SMS_PILOT_KEY;
 return uuid.test(id||'')&&phone&&/^[-\w]{43,128}$/.test(key||'')?{id,phone,key}:null;
}
export function smsVerifyProvider(env=process.env,fetcher=fetch){
 const {VECTA_SMS_BOOKING_ENABLED: enabled,TWILIO_ACCOUNT_SID:account,TWILIO_VERIFY_API_KEY:key,TWILIO_VERIFY_API_SECRET:pass,TWILIO_VERIFY_SERVICE_SID:service}=env;
 if((enabled!=='1'&&!smsPilot(env))||!/^AC[\da-f]{32}$/i.test(account||'')||!/^SK[\da-f]{32}$/i.test(key||'')||!pass||!/^VA[\da-f]{32}$/i.test(service||''))return null;
 async function call(path,data){
  const result=await fetcher('https://verify.twilio.com/v2/Services/'+service+'/'+path,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(key+':'+pass).toString('base64'),'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(data),signal:AbortSignal.timeout(2200)});
  if(!result.ok)return null;
  const body=await result.json();
  return body.account_sid===account&&body.service_sid===service?body:null;
 }
 return {
  start:(phone,ip)=>call('Verifications',{To:phone,Channel:'sms','RateLimits[ip]':ip}),
  verify:(sid,code)=>call('VerificationCheck',{VerificationSid:sid,Code:code})
 };
}
const cols='id,registration,booking_date,archived,card_type,status,customer_email,customer_phone,customer_id,customer_name,customer_note,job_type';
const read=(db,params)=>db('jobs?'+new URLSearchParams({...params,select:cols}));
const sidPattern=/^VE[\da-f]{32}$/i;
const takeIp=req=>String(req.headers?.['x-real-ip']||req.headers?.['x-forwarded-for']?.split(',')[0]||'unknown').trim().slice(0,80);
export function smsPortalScope(env=process.env,body={}){
 if(body.pilot===true){
  const pilot=smsPilot(env);
  return pilot&&typeof body.pilotKey==='string'&&body.pilotKey.length<=128&&equal(body.pilotKey,pilot.key)?{mode:'pilot',id:pilot.id,phone:pilot.phone}:null;
 }
 return env.VECTA_SMS_BOOKING_ENABLED==='1'?{mode:'public'}:null;
}
async function saveConsent(db,{phone,job,now,scope}){
 const result=await db('portal_sms_consents',{method:'POST',body:JSON.stringify({job_id:job.id,recipient_phone:phone,notice_version:smsConsentVersion,consented_at:new Date(now).toISOString(),mode:scope.mode})});
 if(result?.length!==1||!uuid.test(result[0]?.id||''))throw fail('The request could not be recorded. Please try again.',503);
}
export async function portalSmsAction(db,req,body,{now=Date.now(),provider=isTestProject()?null:smsVerifyProvider(),scope=smsPortalScope(process.env,body),recordConsent=saveConsent,secret,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
 if(body.action==='portal-sms-config')return {data:{enabled:!!provider&&scope?.mode==='public'}};
 if(!provider||!scope)throw fail('Text-message sign-in is not available. Use your booking email or call the workshop.',503);
 secret||=progressSecret();
 if(body.action==='portal-sms-start'){
  if(body.consent!==smsConsentVersion)throw fail('Use the form to request a single sign-in text.',409);
  const registration=normaliseReg(body.registration),phone=ukPortalMobile(body.phone);
  if(typeof body.registration!=='string'||body.registration.length>15||!/^[A-Z0-9]{2,8}$/.test(registration)||!phone)throw fail('Enter your registration and the UK mobile number you booked with.');
  const startTime=Date.now();
  const rows=await read(db,{registration:'ilike.'+registration.split('').join('*'),booking_date:'gte.'+new Date(now-8*day).toISOString().slice(0,10),limit:101});
  const today=londonDay(now);
  const eligible=(rows||[]).filter(job=>normaliseReg(job.registration)===registration&&current(job,now));
  const rank=job=>job.booking_date>=today?'0'+job.booking_date:'1'+String(99999999-Number(job.booking_date.replaceAll('-','')));
  const matches=eligible.filter(job=>ukPortalMobile(job.customer_phone)===phone).sort((a,b)=>rank(a).localeCompare(rank(b)));
  const chosen=matches[0];
  let id=null,binding=randomBytes(32).toString('base64url'),sid='VE'+randomBytes(16).toString('hex');
  if(rows?.length<=100&&chosen&&(scope.mode!=='pilot'||(chosen.id===scope.id&&phone===scope.phone))&&matches[1]?.booking_date!==chosen.booking_date&&
      !eligible.some(job=>job.booking_date===chosen.booking_date&&ukPortalMobile(job.customer_phone)!==phone)){
   try{
    await recordConsent(db,{phone,job:chosen,now,scope});
    const sent=await provider.start(phone,takeIp(req));
    if(sent?.status==='pending'&&sidPattern.test(sent.sid||'')&&sent.to===phone){
     id=chosen.id;binding=bookingBinding(secret,chosen);sid=sent.sid;
    }
   }catch{ /* Return the same acknowledgement without disclosing bookings. */ }
  }
  // Allow the same response time for matches and non-matches, including a
  // provider timeout. No contact, booking ID, or match flag is exposed.
  const challenge=encode(secret,'challenge',{sid,binding,mode:scope.mode,exp:now+10*60000});
  // The server-side browser cookie maps the request to one job; it is signed
  // and not available to JS. No account session is issued by SMS.
  const locator=seal(secret,{id:id||'00000000-0000-0000-0000-000000000000',sid,exp:now+10*60000});
  await delay(Math.max(0,2500-(Date.now()-startTime)));
  return {data:{challenge},cookie:'__Host-vecta-sms-pending='+locator+'; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Strict'};
 }
 if(body.action==='portal-sms-check'){
  const claim=decode(secret,'challenge',body.challenge,now);
  const pending=String(req.headers?.cookie||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('__Host-vecta-sms-pending='))?.slice('__Host-vecta-sms-pending='.length);
  const locator=unseal(secret,pending,now);
  if(!claim||claim.mode!==scope.mode||!locator||!uuid.test(locator.id)||!equal(claim.sid,locator.sid)||!/^\d{6}$/.test(String(body.code||'')))throw invalid();
  const [job]=await read(db,{id:'eq.'+locator.id,limit:1});
  if(!current(job,now)||(scope.mode==='pilot'&&(job.id!==scope.id||ukPortalMobile(job.customer_phone)!==scope.phone))||!equal(claim.binding,bookingBinding(secret,job)))throw invalid();
  let checked;
  try{checked=await provider.verify(claim.sid,String(body.code));}catch{throw fail('Could not check the code. Please try again.',503);}
  if(checked?.status!=='approved'||checked.sid!==claim.sid||checked.to!==ukPortalMobile(job.customer_phone))throw invalid();
  const [fresh]=await read(db,{id:'eq.'+locator.id,limit:1});
  if(!current(fresh,now)||!equal(claim.binding,bookingBinding(secret,fresh)))throw invalid();
  const token=issueProgressToken(fresh,secret,now);
  return {data:{token},cookie:[cookie(encode(secret,'session',{binding:claim.binding,mode:scope.mode,exp:now+day}),86400),'__Host-vecta-sms-pending=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict']};
 }
 throw fail('Invalid text-message sign-in action.');
}
