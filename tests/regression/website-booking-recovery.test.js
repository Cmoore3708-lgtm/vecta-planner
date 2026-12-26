import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {portalSnapshot} from '../../lib/customer-portal.js';
import handler from '../../api/website-booking.js';
import {verifyProgressToken,requestProgressSecret,requestProgressJob,claimMatchesJob} from '../../lib/job-progress.js';

const html=fs.readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
const helper=html.slice(html.indexOf('let bookingSubmission = null;'),html.indexOf('async function submit(){'));
const id='12345678-1234-4123-8123-123456789abc';
const payload={customer_name:'Booking test',email:'test@example.invalid',phone:'00000000000',registration:'AB12CDE',vehicle:'Test vehicle',job_types:['Brakes'],work_required:'Test only',appointment_date:new Date(Date.now()+86400000).toISOString().slice(0,10)};
function browser(fetch){let ids=0;const context=vm.createContext({fetch,crypto:{randomUUID:()=>`${id.slice(0,-1)}${++ids}`},AbortSignal:{timeout:()=>undefined},setTimeout:callback=>callback()});vm.runInContext(helper,context);return context;}
const reply=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>data});

test('the complete booking page scripts compile',()=>{
 for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(match[1]);
});
test('a timed out submission retries with a fresh timeout and the same identity',async()=>{
 let calls=0;const c=browser(async()=>{if(++calls===1){const error=new Error('Timed out');error.name='TimeoutError';throw error;}return reply(201,{ok:true,request_id:id});});
 await c.sendBookingRequest(payload);assert.equal(calls,2);
});

test('a lost response retries with the exact same booking identity and body',async()=>{
 const bodies=[];const c=browser(async(url,options)=>{bodies.push(options.body);if(bodies.length===1)throw new TypeError('Failed to fetch');return reply(200,{ok:true,request_id:id});});
 assert.equal((await c.sendBookingRequest(payload)).request_id,id);
 assert.equal(bodies.length,2);assert.equal(bodies[0],bodies[1]);
});
test('temporary gateway failures retry, validation failures do not',async()=>{
 for(const status of [400,409,500,502,503,504]){let calls=0;const c=browser(async()=>{calls++;return calls===1?reply(status,{error:'Rejected'}):reply(201,{ok:true,request_id:id});});
  if(status<500){await assert.rejects(c.sendBookingRequest(payload),/Rejected/);assert.equal(calls,1);}
  else{await c.sendBookingRequest(payload);assert.equal(calls,2);}
 }
});
test('exhausted retries keep the identity for another click; edited details get a new identity',async()=>{
 const bodies=[];const c=browser(async(url,options)=>{bodies.push(JSON.parse(options.body));throw new TypeError('Failed to fetch');});
 await assert.rejects(c.sendBookingRequest(payload),/details are still here/);
 await assert.rejects(c.sendBookingRequest(payload),/details are still here/);
 assert.equal(bodies.length,6);assert.equal(new Set(bodies.map(b=>b.request_id)).size,1);
 await assert.rejects(c.sendBookingRequest({...payload,appointment_date:'2026-12-02'}));
 assert.notEqual(bodies[6].request_id,bodies[0].request_id);
});

async function withDatabase(run){
 const oldFetch=globalThis.fetch,oldEnv={...process.env};const rows=new Map();let notifications=0,loseInsertResponse=false;
 process.env.VERCEL_ENV='production';process.env.VERCEL_PROJECT_NAME='booking-test';process.env.VERCEL_PROJECT_PRODUCTION_URL='booking-test.invalid';process.env.VITE_SUPABASE_URL='https://booking-test.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='test-key';
 globalThis.fetch=async(url,options={})=>{
  const path=new URL(url).pathname;
  if(path.endsWith('/workshop_push_subscriptions')){notifications++;return reply(200,[]);}
  assert.ok(path.endsWith('/website_booking_requests'),'only booking requests may be written');
  if(options.method==='POST'){
   assert.match(options.headers.Prefer,/resolution=ignore-duplicates/);
   const row=JSON.parse(options.body);if(rows.has(row.id))return reply(201,[]);
   rows.set(row.id,row);if(loseInsertResponse){loseInsertResponse=false;throw new TypeError('Database response lost');}
   return reply(201,[row]);
  }
  const query=new URL(url).searchParams;const key=query.get('id');return reply(200,key?[rows.get(key.slice(3))].filter(Boolean):[...rows.values()]);
 };
 async function submit(body){const res={status(code){this.code=code;return this;},json(data){this.data=data;return this;}};await handler({method:'POST',body},res);return res;}
 try{await run({submit,rows,get notifications(){return notifications;},loseResponse(){loseInsertResponse=true;}});}finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in oldEnv))delete process.env[key];Object.assign(process.env,oldEnv);}
}
test('concurrent submissions create one inbox request and return the same receipt',async()=>withDatabase(async db=>{
 const responses=await Promise.all([db.submit({...payload,request_id:id}),db.submit({...payload,request_id:id})]);
 assert.deepEqual(responses.map(r=>r.code).sort(),[200,201]);assert.equal(db.rows.size,1);assert.equal(db.notifications,1);
 for(const response of responses){assert.equal(response.data.request_id,id);assert.equal(response.data.confirmed,false);assert.equal(response.data.receipt_email,'manual');
  assert.match(response.data.tracking_url,/^\/track#request\./);
  const claim=verifyProgressToken(response.data.tracking_url.split('#request.')[1],requestProgressSecret());
  assert.ok(claimMatchesJob(claim,requestProgressJob(db.rows.get(id))));
 }
 assert.equal(responses[0].data.tracking_url,responses[1].data.tracking_url);
 assert.equal(db.rows.get(id).status,'awaiting_review');
}));
test('saved database defaults and numeric formatting are valid retries, but a changed price conflicts',async()=>withDatabase(async db=>{
 const body={...payload,request_id:id,approximate_cost:65,job_types:['MOT']};
 assert.equal((await db.submit(body)).code,201);
 const row=db.rows.get(id);
 row.gsf_parts=null;
 row.approximate_cost='65.00';
 assert.equal((await db.submit(body)).code,200);
 row.gsf_parts=[];
 assert.equal((await db.submit(body)).code,200);
 assert.equal((await db.submit({...body,approximate_cost:64})).code,409);
 assert.equal(db.rows.size,1);
 assert.equal(db.notifications,1);
}));
test('a database insert whose response is lost recovers without a duplicate',async()=>withDatabase(async db=>{
 db.loseResponse();const first=await db.submit({...payload,request_id:id});assert.equal(first.code,500);
 const second=await db.submit({...payload,request_id:id});assert.equal(second.code,200);assert.equal(db.rows.size,1);
}));
test('reusing an identity for different details cannot overwrite the original',async()=>withDatabase(async db=>{
 await db.submit({...payload,request_id:id});const response=await db.submit({...payload,request_id:id,work_required:'Changed work'});
 assert.equal(response.code,409);assert.equal(db.rows.get(id).work_required,payload.work_required);
 assert.equal((await db.submit({...payload,request_id:'invalid'})).code,400);
}));
test('replaying a cancelled booking cannot show a fresh customer confirmation',async()=>withDatabase(async db=>{
 await db.submit({...payload,request_id:id});
 db.rows.get(id).status='cancelled';
 const replay=await db.submit({...payload,request_id:id});
 assert.equal(replay.code,409);
 assert.match(replay.data.error,/cancelled/);
 assert.equal(db.notifications,1);
}));
test('legacy submissions without a request identity still work',async()=>withDatabase(async db=>{
 const response=await db.submit(payload);assert.equal(response.code,201);assert.equal(db.rows.size,1);
}));

test('opted-in mini valet adds £30 once on retries and records the work for the workshop',async()=>{
 await withDatabase(async({submit,rows})=>{
  const body={...payload,job_types:['MOT'],request_id:id,approximate_cost:65,mini_valet:true};
  assert.equal((await submit(body)).code,201);
  assert.equal((await submit(body)).code,200);
  assert.equal(rows.size,1);
  assert.equal(rows.get(id).approximate_cost,95);
  assert.deepEqual(rows.get(id).job_types,['MOT','Mini valet']);
  rows.get(id).job_types=['MOT'];
  assert.equal((await submit(body)).code,200,'legacy paid-valet retry must reuse its reservation');
  assert.equal(rows.get(id).work_required,payload.work_required+'\n\nMini Valet');
  // A booking saved with the old description still gets its original receipt.
  rows.get(id).work_required=payload.work_required+'\n\nMini valet · £30 including VAT: snow-foam pressure wash, hoover inside, Dashboard & Media screens cleaned.';
  assert.equal((await submit(body)).code,200);
  rows.get(id).work_required=rows.get(id).work_required.replace('Dashboard & Media','dash &');
  assert.equal((await submit(body)).code,200);
  assert.equal((await submit({...body,work_required:'Different work'})).code,409);
  assert.equal((await submit({...body,mini_valet:false})).code,409);
 });
});
test('website service choices become job instructions and retain the original reservation on retry',async()=>{
 for(const [choice,label] of [['replace','Spark plugs: Yes please, change them.'],['check','Spark plugs: Check first — replace if due. If service history is unclear, contact the customer first.'],['none','']]){
  await withDatabase(async({submit,rows})=>{
   const body={...payload,request_id:id,job_types:['Full Service'],service_choice:'Full Service',approximate_cost:155,mini_valet:true,service_extra_kind:'spark_plug',service_extra_choice:choice};
   assert.equal((await submit(body)).code,201);
   const row=rows.get(id);assert.equal(row.approximate_cost,185);
   const [own,instructions]=row.work_required.split('\n\n');
   assert.equal(own,payload.work_required);assert.equal(instructions,['Mini Valet',label].filter(Boolean).join('\n'));
   assert.doesNotMatch(row.work_required,/Optional service item|Dashboard & Media screens cleaned/);
   assert.equal((await submit(body)).code,200);
   if(choice!=='none'){
    const decision=choice==='replace'?'Customer requests replacement.':'Check the manufacturer’s guidance; replace if due. If service history is unclear, contact the customer first.';
    row.work_required=[payload.work_required,'Mini valet · £30 including VAT: snow-foam pressure wash, hoover inside, Dashboard & Media screens cleaned.','Booking guide total: £185.00 including VAT.\nGuide price based on engine size.','Optional service item — Spark plugs\n'+decision+'\nWe will confirm the price before fitting. Obtain price approval before replacement.'].join('\n\n');
    assert.equal((await submit(body)).code,200);
    assert.equal((await submit({...body,service_extra_choice:choice==='check'?'replace':'check'})).code,409);
   }
  });
 }
});
test('the £130 service and £30 valet shown on review persist as £160 exactly once',async()=>withDatabase(async db=>{
 const body={...payload,request_id:id,job_types:['Oil & Filter Change'],service_choice:'Oil & Filter Change',approximate_cost:130,mini_valet:true};
 assert.equal((await db.submit(body)).code,201);
 assert.equal(db.rows.get(id).approximate_cost,160);
 assert.equal((await db.submit(body)).code,200);
 assert.equal(db.rows.size,1);
 assert.equal(db.rows.get(id).approximate_cost,160);
}));

test('leaving a mini valet unticked keeps the original estimate and work description',async()=>{
 await withDatabase(async({submit,rows})=>{
  assert.equal((await submit({...payload,request_id:id,approximate_cost:65,mini_valet:false})).code,201);
  assert.equal(rows.get(id).approximate_cost,65);
  assert.equal(rows.get(id).work_required,payload.work_required);
 });
});

test('customer preferences are validated, persisted separately and included in retry identity',async()=>withDatabase(async db=>{
 const preferences={version:1,parts:'oem',serious_repairs:'book_later'};
 const body={...payload,request_id:id,booking_phone:'android',customer_preferences:preferences};
 for(const invalid of [{}, {...preferences,parts:'premium'}, {...preferences,serious_repairs:''}, {...preferences,serious_repairs:'__proto__'}, {...preferences,version:'1'}]){
  assert.equal((await db.submit({...body,customer_preferences:invalid})).code,400);assert.equal(db.rows.size,0);
 }
 assert.equal((await db.submit(body)).code,201);
 assert.deepEqual(db.rows.get(id).customer_preferences,{...preferences,booking_phone:'android'});
 assert.equal(db.rows.get(id).work_required,payload.work_required,'preferences cannot become editable work or invoice lines');
 assert.equal((await db.submit({...body,booking_phone:null})).code,200);
 assert.equal((await db.submit({...body,customer_preferences:{...preferences,parts:'budget'}})).code,409);
 assert.equal((await db.submit({...body,customer_preferences:{...preferences,serious_repairs:'change_parts'}})).code,409);
 assert.deepEqual(db.rows.get(id).customer_preferences,{...preferences,booking_phone:'android'});
}));

for(const service of ['EV Servicing','Service'])for(const mot of [[],['MOT']])test(`EV booking submission and retry preserve the electric service: ${service} ${mot.join('')}`,async()=>withDatabase(async db=>{
 const body={...payload,request_id:id,vehicle:'Electric vehicle',job_types:[service,...mot],service_choice:'EV Servicing',work_required:'EV Servicing',mileage_unknown:true,approximate_cost:mot.length?60:null,customer_preferences:{version:1,parts:'mid_range',serious_repairs:'book_later'}};
 const first=await db.submit(body);assert.equal(first.code,201,JSON.stringify(first.data));assert.equal(first.data.ok,true);
 assert.deepEqual(db.rows.get(id).job_types,['EV Servicing',...mot]);assert.equal(db.rows.get(id).work_required,'EV Servicing');
 assert.equal(db.rows.get(id).preferred_date_1,body.appointment_date);
 const retry=await db.submit(body);assert.equal(retry.code,200);assert.equal(retry.data.request_id,first.data.request_id);assert.equal(db.rows.size,1);assert.equal(db.notifications,1);
}));

test('a pending combined booking keeps the same known total through save, the portal and retries',async()=>{
 for(const mini_valet of [false,true])await withDatabase(async({submit,rows})=>{
  const body={...payload,request_id:id,job_types:['Interim Service','MOT'],service_choice:'Interim Service',approximate_cost:60,service_price_pending:true,mini_valet};
  const expected=mini_valet?90:60;
  await submit(body);
  const row=rows.get(id);
  assert.equal(row.approximate_cost,expected);
  assert.match(row.work_required,/Service price to be confirmed/);
  assert.doesNotMatch(row.work_required,/Booking guide total/);
  async function assertPortal(){
   const {booking}=await portalSnapshot(async()=>[],{request:row});
   assert.equal(booking.estimate,'£'+expected+'.00 including VAT');
   assert.equal(booking.interim_service_price,'To be confirmed');
   assert.equal(booking.partial_estimate,true);
   assert.equal(booking.bonus_pence,expected*5);
  }
  await assertPortal();
  assert.equal((await submit(body)).code,200);
  const olderClient={...body,approximate_cost:65};delete olderClient.service_price_pending;
  assert.equal((await submit(olderClient)).code,200);
  // A reservation already made by the old calculator remains unchanged on retry.
  row.approximate_cost=expected+5;
  row.work_required=payload.work_required+(mini_valet?'\n\nMini Valet':'')+'\n\nBooking guide total: £'+row.approximate_cost.toFixed(2)+' including VAT.\nGuide price based on engine size.';
  await assertPortal();
  assert.equal((await submit(body)).code,200);
  assert.equal((await submit(olderClient)).code,200);
  assert.equal(row.approximate_cost,expected+5);
  assert.equal((await submit({...body,work_required:'Different work'})).code,409);
  assert.equal((await submit({...body,service_price_pending:false,approximate_cost:190})).code,409);
  assert.equal(rows.size,1);
 });
});

test('a genuine £130 service guide plus £60 MOT remains a priced £190 estimate',async()=>withDatabase(async({submit,rows})=>{
 const body={...payload,request_id:id,job_types:['Interim Service','MOT'],service_choice:'Interim Service',approximate_cost:190};
 assert.equal((await submit(body)).code,201);
 const row=rows.get(id);
 assert.match(row.work_required,/Booking guide total: £190.00/);
 const {booking}=await portalSnapshot(async()=>[],{request:row});
 assert.equal(booking.estimate,'£190.00 including VAT');
 assert.equal(booking.interim_service_price,'£130.00 including VAT');
 assert.equal(booking.partial_estimate,false);
}));

test('new MOT package prices persist once, and pending service keeps a £70 MOT component',async()=>withDatabase(async db=>{
 const common={...payload,request_id:id,service_estimate_version:3,customer_preferences:{version:1,parts:'budget',serious_repairs:'book_later'}};
 const mot={...common,job_types:['MOT'],approximate_cost:65,mini_valet:true};
 assert.equal((await db.submit(mot)).code,201);
 assert.equal((await db.submit(mot)).code,200);
 assert.equal(db.rows.get(id).approximate_cost,105);
 assert.equal(db.rows.get(id).customer_preferences.mot_package_pence,7500);
 const combined={...common,request_id:'11111111-1111-4111-8111-111111111111',job_types:['Interim Service','MOT'],service_price_pending:true,approximate_cost:65};
 assert.equal((await db.submit(combined)).code,201);
 assert.equal(db.rows.get(combined.request_id).approximate_cost,70);
 assert.equal(db.rows.get(combined.request_id).customer_preferences.mot_package_pence,7000);
 assert.match(db.rows.get(combined.request_id).work_required,/Service price to be confirmed/);
}));

test('new tariff quotes £69 standalone, £64 with service and £3.45 standalone loyalty',async()=>withDatabase(async db=>{
 const common={...payload,request_id:id,service_estimate_version:4,customer_preferences:{version:1,parts:'budget',serious_repairs:'book_later'}};
 const mot={...common,job_types:['MOT'],approximate_cost:75};
 const response=await db.submit(mot);
 assert.equal(response.code,201);
 assert.equal(response.data.bonus_pence,345);
 assert.equal(db.rows.get(id).approximate_cost,69);
 assert.equal(db.rows.get(id).customer_preferences.mot_package_pence,6900);
 const combined={...common,request_id:'11111111-1111-4111-8111-111111111111',job_types:['Interim Service','MOT'],service_price_pending:true,approximate_cost:70};
 assert.equal((await db.submit(combined)).code,201);
 assert.equal(db.rows.get(combined.request_id).approximate_cost,64);
 assert.equal(db.rows.get(combined.request_id).customer_preferences.mot_package_pence,6400);
}));

test('brake-fluid choices reach the job; £60 is added only for unconditional replacement and only once',async()=>{
 for(const [choice,total,note] of [
  ['replace',215,/Brake fluid — Replace as requested\. Estimated £60\.00 including VAT/],
  ['check',155,/Brake fluid — Test moisture; replace only if above 2\.5%\. Estimated £60\.00 including VAT only if replaced/],
  ['none',155,/Brake fluid — Customer declined replacement/],
  ['',155,null]
 ])await withDatabase(async({submit,rows})=>{
  const body={...payload,request_id:id,job_types:['Full Service'],service_choice:'Full Service',approximate_cost:155,brake_fluid_choice:choice};
  assert.equal((await submit(body)).code,201);
  assert.equal(rows.get(id).approximate_cost,total);
  if(note)assert.match(rows.get(id).work_required,note);
  else assert.doesNotMatch(rows.get(id).work_required,/Brake fluid/);
  assert.equal((await submit(body)).code,200);
  assert.equal(rows.size,1);
  if(choice)assert.equal((await submit({...body,brake_fluid_choice:''})).code,409);
 });
});
test('brake-fluid pricing is independent of the MOT, Mini Valet, and missing service price',()=>withDatabase(async({submit,rows})=>{
 const body={...payload,request_id:id,job_types:['Interim Service','MOT'],service_choice:'Interim Service',
  service_estimate_version:5,customer_preferences:{version:1,parts:'budget',serious_repairs:'book_later'},
  service_price_pending:true,mini_valet:true,approximate_cost:64,brake_fluid_choice:'replace'};
 assert.equal((await submit(body)).code,201);
 const row=rows.get(id);
 assert.equal(row.approximate_cost,154);
 assert.match(row.work_required,/Service price to be confirmed/);
 assert.match(row.work_required,/Brake fluid — Replace as requested/);
 assert.equal((await submit(body)).code,200);
}));
test('a brake-fluid add-on cannot be booked on its own or with an invalid choice',()=>withDatabase(async({submit,rows})=>{
 assert.equal((await submit({...payload,brake_fluid_choice:'replace'})).code,400);
 assert.equal((await submit({...payload,job_types:['Full Service'],service_choice:'Full Service',brake_fluid_choice:'maybe'})).code,400);
 assert.equal(rows.size,0);
}));

test('explicit MOT advisory decisions and exact snapshots survive the booking retry; older reservations are not altered',async()=>withDatabase(async db=>{
 const preferences={version:1,parts:'budget',serious_repairs:'book_later'};
 const common={...payload,request_id:id,customer_preferences:preferences,registration:'AB12 CDE',last_mot_date:'2026-11-30',mot_advisories:['Rear tyre worn','Minor defect']};
 const yesWork='MOT Advisories, customer would like these done: Rear tyre worn; Minor defect\n\n'+payload.work_required;
 const first={...common,inspect_mot_advisories:'yes',work_required:yesWork};
 assert.equal((await db.submit(first)).code,201);
 assert.deepEqual(db.rows.get(id).customer_preferences.mot_advisory_choice,{answer:'yes',registration:'AB12CDE',test_date:'2026-11-30',advisories:['Minor defect','Rear tyre worn']});
 assert.equal((await db.submit(first)).code,200);
 for(const changed of [{inspect_mot_advisories:'no'},{mot_advisories:['New finding']},{last_mot_date:'2026-12-01'},{inspect_mot_advisories:''}]){
  assert.equal((await db.submit({...first,...changed})).code,409);
 }
 const oldId='22345678-1234-4123-8123-123456789abc';
 const no={...common,request_id:oldId,inspect_mot_advisories:'no'};
 assert.equal((await db.submit(no)).code,201);
 assert.equal(db.rows.get(oldId).customer_preferences.mot_advisory_choice.answer,'no');
 assert.equal(db.rows.get(oldId).work_required,payload.work_required);
 assert.equal((await db.submit(no)).code,200);
 // Simulate a booking saved immediately before this release; the new retry
 // may contain the missing optional field but must not retrofit that answer.
 delete db.rows.get(oldId).customer_preferences.mot_advisory_choice;
 assert.equal((await db.submit(no)).code,200);
 assert.equal(Object.hasOwn(db.rows.get(oldId).customer_preferences,'mot_advisory_choice'),false);
 const unknownId='32345678-1234-4123-8123-123456789abc';
 assert.equal((await db.submit({...common,request_id:unknownId,inspect_mot_advisories:'',mot_advisories:[]})).code,201);
 assert.equal(Object.hasOwn(db.rows.get(unknownId).customer_preferences,'mot_advisory_choice'),false);
}));
