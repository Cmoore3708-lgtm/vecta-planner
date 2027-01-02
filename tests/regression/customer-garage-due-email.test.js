import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {dueEmailContent,dueEmailUnsubscribeToken,parseDueEmailUnsubscribe,runGarageDueEmails,dueEmailUnsubscribeHandler,reminderCarImage,inlineReminderCar} from '../../lib/customer-garage-due-email.js';
import {customerGarageAction} from '../../lib/customer-garage.js';
import {garageHash} from '../../lib/customer-garage-auth.js';

const now=Date.parse('2027-01-02T13:00:00Z');
const stamp=new Date(now).toISOString();
const secret='fictional-testing-key';
const account={id:randomUUID(),email:'owner@example.invalid',name:'Alex Example'};
const baseCar={id:randomUUID(),account_id:account.id,registration:'AB12CDE',reminders:true,email_reminders_consented_at:stamp,email_reminders_revision:randomUUID(),email_reminders_next_check:stamp,mot_manual:true,mot_due:'2027-01-10',service_due:'2027-01-15',vehicle_data:{vehicle:'Nissan Qashqai'},nickname:''};
const session='s'.repeat(43);
function mock({car={},jobs=[],push=[],receipts=[],onRead,onClaim}={}){
 const table={customer_garage_accounts:[{...account}],customer_garage_vehicles:[{...baseCar,...car}],customer_garage_push:structuredClone(push),customer_garage_due_email_receipts:structuredClone(receipts),jobs:structuredClone(jobs),customers:[],workshop_settings:[],customer_garage_sessions:[{token_hash:garageHash(session),account_id:account.id,expires_at:'2027-05-01T00:00:00Z'}]};
 const writes=[],sent=[];let reads=0;
 const db=async(path,opt={})=>{
  const [name,query]=path.split('?'),params=new URLSearchParams(query),body=opt.body?JSON.parse(opt.body):null;
  if(name==='rpc/claim_garage_due_email'){
   onClaim?.(table,body);
   const v=table.customer_garage_vehicles.find(v=>v.id===body.p_vehicle&&v.account_id===body.p_account);
   if(!v||v.registration!==body.p_registration||!v.reminders||!v.email_reminders_consented_at||v.email_reminders_revision!==body.p_revision||v.mot_due!==body.p_mot_due||v.service_due!==body.p_service_due||!table.customer_garage_accounts.some(a=>a.id===body.p_account&&a.email===body.p_email)||table.customer_garage_push.some(p=>p.account_id===v.account_id))return [];
   return body.p_items.filter(i=>!table.customer_garage_due_email_receipts.some(r=>r.account_id===v.account_id&&r.registration===v.registration&&r.kind===i.kind&&r.due===i.due)).map(i=>{table.customer_garage_due_email_receipts.push({...i,account_id:v.account_id,registration:v.registration,attempt_id:body.p_attempt,status:'claimed'});return i;});
  }
  assert.ok(table[name],name);
  if(!opt.method||opt.method==='GET')onRead?.(table,name,params,++reads);
  let rows=table[name].filter(row=>[...params].every(([key,v])=>{
   if(['select','order','limit','offset','or'].includes(key))return true;
   if(v==='is.null')return row[key]==null;
   if(v==='not.is.null')return row[key]!=null;
   const at=v.indexOf('.'),op=v.slice(0,at),val=v.slice(at+1);
   if(op==='eq')return String(row[key])===val;
   if(op==='lte')return row[key]<=val;
   if(op==='gte')return row[key]>=val;
   if(op==='gt')return row[key]>val;
   if(op==='ilike')return new RegExp('^'+val.replace(/[.*+?^${}()|[\]\\]/g,m=>m==='*'?'.*':'\\'+m)+'$','i').test(String(row[key]||''));
   if(op==='in')return val.slice(1,-1).split(',').includes(String(row[key]));
   throw Error(key+':'+v);
  }));
  if(opt.method==='PATCH'){writes.push({name,body});for(const row of rows)Object.assign(row,body);return structuredClone(rows);}
  if(params.get('order')?.startsWith('booking_date.desc'))rows.sort((a,b)=>String(b.booking_date).localeCompare(String(a.booking_date)));
  return structuredClone(rows.slice(Number(params.get('offset')||0),Number(params.get('offset')||0)+Number(params.get('limit')||5000)));
 };
 const send=async payload=>{sent.push(payload);return 'provider-test-id';};
 const run=(overrides={})=>runGarageDueEmails(db,{now,send,secret,car:async()=>null,...overrides});
 return {table,db,writes,sent,run};
}

const job=(type,changes={})=>({id:randomUUID(),registration:'AB12 CDE',customer_email:account.email,booking_date:'2027-01-05',status:'booked',job_type:type,card_type:'job',archived:false,...changes});
test('one personal email combines MOT and annual service, and repeat/re-added cars do not resend',async()=>{
 const m=mock();assert.deepEqual(await m.run(),{checked:1,accepted:1,failed:0});
 assert.equal(m.sent.length,1);const mail=m.sent[0];assert.equal(mail.email,account.email);assert.match(mail.content.text,/Hi Alex,/);assert.match(mail.content.text,/Nissan Qashqai \(AB12CDE\)/);assert.match(mail.content.text,/MOT on 10 January 2027 and annual service on 15 January 2027/);assert.match(mail.content.html,/Book Online/);assert.match(mail.content.html,/Stop email reminders/);assert.equal(m.table.customer_garage_due_email_receipts.length,2);assert.ok(m.table.customer_garage_due_email_receipts.every(x=>x.status==='accepted'));
 m.table.customer_garage_vehicles[0].id=randomUUID();m.table.customer_garage_vehicles[0].email_reminders_next_check=stamp;
 await m.run();assert.equal(m.sent.length,1);
});
test('app-first, no consent, all reminders turned off and no due dates do not send',async()=>{
 for(const fixture of [{push:[{id:'one-device',account_id:account.id}]},{car:{email_reminders_consented_at:null}},{car:{reminders:false}},{car:{mot_due:null,service_due:null}},{car:{mot_due:'2026-12-30',service_due:'2027-03-01'}}]){
  const m=mock(fixture);await m.run();assert.equal(m.sent.length,0);assert.equal(m.table.customer_garage_due_email_receipts.length,0);
 }
});
test('existing exact booking suppresses only its own due email; cancelled/interim/other-account work does not',async()=>{
 for(const [jobs,expected] of [[[job('MOT')],['service']],[[job('Full Service')],['mot']],[[job('MOT || Full Service')],[]],[[job('MOT',{archived:true})],['mot','service']],[[job('MOT',{status:'cancelled'}),job('Interim Service')],['mot','service']],[[job('MOT',{customer_email:'someone@example.invalid'})],['mot','service']]]){
  const m=mock({jobs});await m.run();assert.deepEqual(m.table.customer_garage_due_email_receipts.map(x=>x.kind),expected);
 }
});
test('nonmanual MOT requires a current matching verified date',async()=>{
 for(const [car,expected] of [[{mot_manual:false,checked_at:stamp,vehicle_data:{mot_due:'2027-01-10',mot_date_source:'official MOT record'}},true],[{mot_manual:false,checked_at:'2026-12-01T00:00:00Z'},false],[{mot_manual:false,checked_at:stamp,vehicle_data:{mot_due:'2027-01-11',mot_date_source:'official MOT record'}},false]]){
  const m=mock({car:{...car,service_due:null}});await m.run();assert.equal(!!m.sent.length,expected);
 }
});
test('consent withdrawn or app enabled between check and claim fails closed',async()=>{
 for(const alter of [t=>t.customer_garage_vehicles[0].email_reminders_consented_at=null,t=>t.customer_garage_push.push({id:'push',account_id:account.id}),t=>t.customer_garage_accounts[0].email='changed@example.invalid',t=>t.customer_garage_vehicles[0].mot_due='2027-01-11']){
  const m=mock({onClaim:alter});await m.run();assert.equal(m.sent.length,0);
 }
});
test('parallel hosts cannot duplicate a combined email',async()=>{
 const m=mock();await Promise.all([m.run(),m.run(),m.run()]);assert.equal(m.sent.length,1);assert.equal(m.table.customer_garage_due_email_receipts.length,2);
});
test('ambiguous provider response is never retried automatically, even after 24 hours',async()=>{
 const m=mock();let attempts=0;await m.run({send:async()=>{attempts++;throw Error('timeout after possible accept');}});assert.equal(m.table.customer_garage_due_email_receipts[0].status,'uncertain');
 m.table.customer_garage_vehicles[0].email_reminders_next_check=stamp;await m.run({now:now+2*86400000,send:async()=>{attempts++;return 'other'}});assert.equal(attempts,1);
});
test('no send before London noon or on Test',async()=>{
 const m=mock();await m.run({now:Date.parse('2027-01-02T08:00:00Z')});assert.equal(m.sent.length,0);
 const old=process.env.VERCEL_ENV;process.env.VERCEL_ENV='preview';try{assert.deepEqual(await m.run(),{disabled:true});assert.equal(m.sent.length,0);}finally{if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old;}
});
test('only explicit changed consent is saved; old clients preserve it and stale changes conflict',async()=>{
 const m=mock({car:{email_reminders_consented_at:null}});
 const action=body=>customerGarageAction(m.db,{action:'garage-save',session,vehicle_id:baseCar.id,reminders:true,mot_due:baseCar.mot_due,service_due:baseCar.service_due,...body},{now});
 await action({nickname:'old app'});assert.equal(m.table.customer_garage_vehicles[0].email_reminders_consented_at,null);
 await action({email_reminders:true,email_reminders_revision:baseCar.email_reminders_revision});assert.equal(m.table.customer_garage_vehicles[0].email_reminders_consented_at,stamp);
 await assert.rejects(action({email_reminders:true,email_reminders_revision:baseCar.email_reminders_revision}),/preference changed/);
 await action({email_reminders:false,email_reminders_revision:m.table.customer_garage_vehicles[0].email_reminders_revision});assert.equal(m.table.customer_garage_vehicles[0].email_reminders_consented_at,null);
});
test('signed unsubscribe is car scoped; GET never changes data; tampered token denied; POST opts out only of email',async()=>{
 const m=mock(),token=dueEmailUnsubscribeToken(account.id,baseCar.id,secret);
 assert.deepEqual(parseDueEmailUnsubscribe(token,secret),{account:account.id,vehicle:baseCar.id});
 assert.equal(parseDueEmailUnsubscribe(token.slice(0,-1)+'!',secret),null);
 const req=(method,token)=>({method,query:{token}});
 const res=()=>({setHeader(){},status(code){this.code=code;return this},send(html){this.html=html;return this}});
 let response=res();await dueEmailUnsubscribeHandler(req('GET',token),response,{db:m.db,secret,now});assert.equal(response.code,200);assert.equal(m.writes.length,0);
 response=res();await dueEmailUnsubscribeHandler(req('POST',token+'x'),response,{db:m.db,secret,now});assert.equal(response.code,400);assert.equal(m.writes.length,0);
 response=res();await dueEmailUnsubscribeHandler(req('POST',token),response,{db:m.db,secret,now});assert.equal(response.code,200);assert.equal(m.table.customer_garage_vehicles[0].email_reminders_consented_at,null);assert.equal(m.table.customer_garage_vehicles[0].reminders,true);
});
test('email escapes names and vehicle details, includes correct car image and no arbitrary URL',()=>{
 const unsubscribe='https://www.vectamotors.co.uk/api/job-progress?dueEmailUnsubscribe=1&token=example';
 const vehicle={...baseCar,vehicle_data:{vehicle:'<img onerror=alert(1)>'},image_url:'https://evil.invalid/car.png'};
 const content=dueEmailContent({name:'<script>',vehicle,items:[{kind:'mot',due:'2027-01-10'}],unsubscribe});
 assert.doesNotMatch(content.html,/<script>|<img onerror|evil\.invalid/);assert.match(content.html,/&lt;script&gt;/);
 assert.equal(reminderCarImage({...vehicle,registration:'CM14KEL'}),'https://www.vectamotors.co.uk/assets/cm14kel-cutout.webp');
 assert.equal(reminderCarImage({...vehicle,image_url:'https://www.haynespro-assets.com/workshop/images/123.png'}),'https://www.haynespro-assets.com/workshop/images/123.png');
 assert.equal(reminderCarImage(vehicle),'');
 const inline=dueEmailContent({name:'Alex',vehicle,items:[{kind:'service',due:'2027-01-10'}],unsubscribe,attachment:{filename:'your-car.png',content:'test',content_id:'vecta-due-car'}});
 assert.match(inline.html,/cid:vecta-due-car/);assert.equal(inline.attachments.length,1);
});

test('small colour vehicle drawing is rendered from the actual saved identity, not another registration',async()=>{
 const vehicle={...baseCar,vehicle_data:{make:'NISSAN',model:'QASHQAI'},image_url:'https://www.haynespro-assets.com/workshop/images/123.svgz'};
 const art={registration:vehicle.registration,make:'NISSAN',model:'QASHQAI',colour:'Red',imageUrl:vehicle.image_url};
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><g id="transparant_colour"><path fill="#ffffff" d="M5 5H95V45H5Z"/></g></svg>';
 const db=async path=>path.includes('vehicle_image_source')?[{value:{svg}}]:[{id:'vehicle_artwork:'+vehicle.registration,value:art}];
 const image=await inlineReminderCar(db,vehicle);assert.ok(image);assert.equal(image.content_id,'vecta-due-car');
 const sharp=(await import('sharp')).default,metadata=await sharp(Buffer.from(image.content,'base64')).metadata();
 assert.equal(metadata.format,'png');assert.ok(metadata.width<=320&&metadata.height<=180);
 assert.equal(await inlineReminderCar(async()=>[{id:'vehicle_artwork:'+vehicle.registration,value:{...art,registration:'OTHER'}}],vehicle),null);
 const actual=await inlineReminderCar(async()=>{throw Error('no supplier lookup needed')},{...vehicle,registration:'CM14KEL'});
 assert.ok(actual);assert.equal((await sharp(Buffer.from(actual.content,'base64')).metadata()).format,'png');
});
