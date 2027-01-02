import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {serviceSheetSections} from '../../lib/customer-service-pdf.js';
import {garageReminderItems,runGarageAlerts} from '../../lib/customer-garage-alerts.js';
import {garageSnapshot} from '../../lib/customer-garage.js';
import {londonDay} from '../../lib/job-progress.js';

// Real public projection and reminder producer; only transport, clock and fake rows are controlled.
const day=(now,delta)=>londonDay(now+delta*86400000);
const now=Date.parse('2027-01-02T13:00:00Z');
const account={id:'11111111-1111-4111-8111-111111111111',email:'owner@example.invalid'};
const vehicle={id:'22222222-2222-4222-8222-222222222222',account_id:account.id,registration:'AB12CDE',vehicle_data:{},mot_due:day(now,7),service_due:day(now,7),reminders:true};
const makeJob=(job_type,work_required,changes={})=>({id:randomUUID(),registration:'AB12 CDE',customer_email:account.email,booking_date:day(now,3),status:'booked',job_type,work_required,card_type:'job',archived:false,...changes});
function memoryDb(jobs,car=vehicle){
 const table={customers:[],jobs,customer_garage_accounts:[account],customer_garage_vehicles:[car],customer_garage_push:[{id:'one-device',account_id:account.id,last_seq:'0',ready_jobs:[],reminder_receipts:{},subscription:{},next_check_at:new Date(now-1000).toISOString()}],customer_portal_events:[],workshop_settings:[]};
 const writes=[];const db=async(path,options={})=>{const [key,search]=path.split('?'),q=new URLSearchParams(search),rows=table[key];assert.ok(rows,key);
  const matching=rows.filter(row=>[...q].every(([k,v])=>{if(['select','order','limit','offset','or'].includes(k))return true;const i=v.indexOf('.'),op=v.slice(0,i),val=v.slice(i+1);if(op==='eq')return String(row[k])===val;if(op==='ilike')return new RegExp('^'+val.replace(/[.*+?^${}()|[\]\\]/g,m=>m==='*'?'.*':'\\'+m)+'$','i').test(String(row[k]||''));if(op==='lte')return row[k]<=val;if(op==='gt')return row[k]>val;if(op==='in')return val.slice(1,-1).split(',').includes(String(row[k]));throw Error(k+': '+v);}));
  if(options.method==='PATCH'){const body=JSON.parse(options.body);writes.push({key,body});for(const row of matching)Object.assign(row,body);return structuredClone(matching)}
  assert.ok(!options.method||options.method==='GET',options.method);if(q.get('order')?.startsWith('booking_date.desc'))matching.sort((a,b)=>String(b.booking_date).localeCompare(String(a.booking_date)));return structuredClone(matching.slice(Number(q.get('offset')||0),Number(q.get('offset')||0)+Number(q.get('limit')||5000)));};
 return {db,table,writes};
}
async function snapshotLabels(jobs,car=vehicle){const {db}=memoryDb(jobs,car);const snapshot=await garageSnapshot(db,account,{now});return garageReminderItems(snapshot.vehicles,{now,bookingRows:jobs.filter(job=>job.customer_email===account.email)}).map(item=>item.label);}

test('reminders follow exact booked work, not “motor”, advisories, or a description edited after booking',async()=>{
 for(const row of [makeJob('Other','Repair electric motor'),makeJob('Brakes','Rectify old MOT advisories'),makeJob('Other','Discuss service history'),makeJob('Six Month Safety Check','Service safety inspection'),makeJob('Interim Service','Interim service')])assert.deepEqual(await snapshotLabels([row]),['MOT','Annual service'],row.work_required);
 assert.deepEqual(await snapshotLabels([makeJob('MOT','Carry out annual statutory inspection')]),['Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('Full Service','Replace oil and filters')]),['MOT']);
 assert.deepEqual(await snapshotLabels([makeJob('MOT || Full Service','Customer requested usual work')]),[]);
 assert.deepEqual(await snapshotLabels([makeJob('MOT, Full Service','Website arrival confirmed')]),[]);
});
test('only current matching bookings before the due date count',async()=>{
 for(const changes of [{archived:true},{status:'cancelled'},{status:'provisional'},{status:'quote'},{status:'completed'},{status:'void'},{deleted:true},{customer_note:'[[VECTA_SOFT_DELETE:2027-01-02]]'},{booking_date:day(now,8)},{booking_date:day(now,-1)},{registration:'ZZ99ZZZ'},{customer_email:'different@example.invalid'}])assert.deepEqual(await snapshotLabels([makeJob('MOT || Full Service','MOT and Full Service',changes)]),['MOT','Annual service'],JSON.stringify(changes));
 assert.deepEqual(await snapshotLabels([makeJob('MOT || Full Service','Actual booking due today',{booking_date:day(now,7)})]),[]);
 assert.deepEqual(await snapshotLabels([makeJob('MOT','Same-day finished test',{status:'completed',archived:true,booking_date:day(now,0)})]),['Annual service']);
});
test('producer sends only unsatisfied due reminders and retains receipt deduplication (fake push)',async()=>{
 const old=process.env.VERCEL_ENV;process.env.VERCEL_ENV='production';
 try{
  const {db,table,writes}=memoryDb([makeJob('Other','Replace motor'),makeJob('Full Service','Oil and filters')]);const sent=[];const send=async(_,payload)=>sent.push(payload.body);
  await runGarageAlerts(db,{now,send});await runGarageAlerts(db,{now:now+300000,send});
  assert.deepEqual(sent,['MOT is due soon. Open Vecta for your vehicle’s dates.']);assert.equal(Object.keys(table.customer_garage_push[0].reminder_receipts).length,1);assert.ok(writes.every(row=>row.key==='customer_garage_push'));
 }finally{if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old;}
});

test('typed selections override legacy text; actual active bookings suppress only their own kind',async()=>{
 assert.deepEqual(await snapshotLabels([makeJob('MOT','Generic workshop visit',{job_types:['Brakes']})]),['MOT','Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('Other','Generic workshop visit',{job_types:['MOT','Tyres']})]),['Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('MOT Test','Generic test',{status:'in_progress'})]),['Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('MOT','Vehicle has arrived',{status:'arrived',booking_date:day(now,0)})]),['Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('EV Servicing','Routine EV maintenance')]),['MOT']);
 assert.deepEqual(await snapshotLabels([makeJob('Oil & Filter Change','Full service work in progress')]),['MOT','Annual service']);
 assert.deepEqual(await snapshotLabels([makeJob('Full Service','Annual service',{archived:true})]),['MOT','Annual service']);
});
test('producer recovers a legitimate booking beyond the first history page without treating fleet or other owners as coverage',async()=>{
 const old=process.env.VERCEL_ENV;process.env.VERCEL_ENV='production';
 try{
  const history=Array.from({length:101},()=>makeJob('Other','Another visit',{registration:'ZZ99ZZZ',booking_date:day(now,90)}));
  const booked=makeJob('MOT','Annual safety inspection');
  const wrongOwner=makeJob('Full Service','Annual service',{customer_email:'fleet@example.invalid',customer_account:'NMUK'});
  const {db,table}=memoryDb([...history,booked,wrongOwner]);const sent=[];
  await runGarageAlerts(db,{now,send:async(_,payload)=>sent.push(payload.body)});
  assert.deepEqual(sent,['Annual service is due soon. Open Vecta for your vehicle’s dates.']);assert.equal(Object.keys(table.customer_garage_push[0].reminder_receipts).length,1);
 }finally{if(old===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=old;}
});

test('automatic annual service date uses only finished or truly booked annual service visits',async()=>{
 const car={...vehicle,service_due:null};const full=makeJob('Full Service','Prior annual service',{status:'completed',archived:true,booking_date:day(now,-358)});
 for(const row of [makeJob('Interim Service','More recent interim service',{status:'completed',booking_date:day(now,-60)}),makeJob('Full Service','Later soft-deleted completed service',{status:'completed',booking_date:day(now,-30),archived:true,customer_note:'[[VECTA_SOFT_DELETE:2027-01-02]]'}),makeJob('Interim Service','Future interim work'),makeJob('Full Service','Archived future annual service',{archived:true}),makeJob('Full Service','Provisional booking',{status:'provisional'}),makeJob('Full Service','Quote',{status:'quote'}),makeJob('Full Service','Unknown status',{status:'pending'})]){
  const {db}=memoryDb([full,row],car);const snapshot=await garageSnapshot(db,account,{now});
  assert.equal(snapshot.vehicles[0].service_due,day(now,7),row.work_required);assert.equal(snapshot.vehicles[0].service_booked,false,row.work_required);
  assert.deepEqual(garageReminderItems(snapshot.vehicles,{now,bookingRows:[full,row]}).map(item=>item.label),['MOT','Annual service'],row.work_required);
 }
 const {db}=memoryDb([full,makeJob('MOT || Full Service','Actual combined booking')],car);const snapshot=await garageSnapshot(db,account,{now});
 assert.equal(snapshot.vehicles[0].service_due,day(now,3));assert.equal(snapshot.vehicles[0].service_booked,true);
 assert.deepEqual(garageReminderItems(snapshot.vehicles,{now,bookingRows:[full]}).map(item=>item.label),['MOT']);
});

test('recognized legacy annual choices keep historical dates but generic or historical EV Service cannot suppress a new reminder',async()=>{
 const car={...vehicle,service_due:null};
 for(const name of ['Full Service','Annual Service','Minor Service','Small Service','Major Service','EV Major Service','EV Servicing','EV Annual Service','Service','EV Service']){
  const previous=makeJob(name,'Historical service',{status:'completed',archived:true,booking_date:day(now,-358)});
  const {db}=memoryDb([previous,makeJob('Service','New booking of unspecified kind'),makeJob('EV Service','New EV booking of unspecified kind')],car);const snapshot=await garageSnapshot(db,account,{now});
  assert.equal(snapshot.vehicles[0].service_due,day(now,7),name);assert.equal(snapshot.vehicles[0].service_booked,false,name);
  assert.deepEqual(garageReminderItems(snapshot.vehicles,{now,bookingRows:[previous,makeJob('EV Service','Unspecified booking')]}).map(item=>item.label),['MOT','Annual service'],name);
 }
 for(const name of ['Internal Service','On-Site Service','Interim Service','Oil & Filter Change','DPF Service','Six Month Safety Service','Service || Interim Service','EV Service || Interim Service']){
  const {db}=memoryDb([makeJob(name,'Nonannual',{status:'completed',booking_date:day(now,-358)})],car);const snapshot=await garageSnapshot(db,account,{now});
  assert.equal(snapshot.vehicles[0].service_due,null,name);
 }
});
test('latest qualified annual visit keeps date and exact service-sheet mileage aligned after a subsequent interim',async()=>{
 const full=makeJob('Full Service','Prior annual service',{status:'completed',archived:true,booking_date:day(now,-358)});
 const interim=makeJob('Interim Service','More recent interim service',{status:'completed',booking_date:day(now,-60)});
 const {db,table}=memoryDb([full,interim],{...vehicle,service_due:null});
 table.workshop_settings=[{id:'service:'+vehicle.registration+':'+full.id,value:{html:'<div>Completed paperwork</div>',registration:vehicle.registration,job_id:full.id,sheet_type:'service',mileage:51000}},{id:'service:'+vehicle.registration+':'+interim.id,value:{html:'<div>Interim paperwork</div>',registration:vehicle.registration,job_id:interim.id,sheet_type:'service',mileage:56000}}];
 const result=(await garageSnapshot(db,account,{now})).vehicles[0];assert.equal(result.service_due,day(now,7));assert.equal(result.service_due_mileage,63000);
 const manual=(await garageSnapshot(memoryDb([full],{...vehicle,service_due:day(now,20)}).db,account,{now})).vehicles[0];assert.equal(manual.service_due,day(now,20));assert.equal(manual.service_due_mileage,null);
});


test('isolated customer portal browser and producer agree with the saved UK interval and printed mileage despite interim bookings',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:60000
},async()=>{
 const car={...vehicle,service_due:null};const full=makeJob('Full Service','Last complete annual service',{status:'completed',archived:true,booking_date:day(now,-358)});
 const interim=makeJob('Interim Service','More recent interim service',{status:'completed',archived:true,booking_date:day(now,-60)});
 const upcoming=makeJob('Interim Service','Upcoming interim work');
 const fullSheet={html:'<div class="servicePrint"><div class="ssDueSummary"><div><b>Next service due</b><input value="09/01/2027"></div><div class="ssDueMileage"><b>Next service mileage</b><span>60,000 miles</span></div></div></div>',registration:vehicle.registration,job_id:full.id,sheet_type:'service',mileage:51000};
 const menu=JSON.parse(fs.readFileSync('tests/fixtures/haynes/uk-9000-mile-guided-menu.json','utf8'))[3].result.menu;
 const early={source:'HaynesPro',job_id:full.id,scope:'full',registration:vehicle.registration,typeId:'t_1',mileage:51000,interval:9000,menu,path:[{label:'Maintenance schedule',option:'Standard interval, Normal conditions (United Kingdom)'},{label:'Service options',option:'United Kingdom'}],fetchedAt:'2026-01-09T12:00:00Z'};
 const {db,table}=memoryDb([full,interim,upcoming],car);
 table.workshop_settings=[{id:'service:'+vehicle.registration+':'+full.id,value:fullSheet},{id:'service:'+vehicle.registration+':'+interim.id,value:{html:'<div>Interim paperwork</div>',registration:vehicle.registration,job_id:interim.id,sheet_type:'service',mileage:56000}},{id:'job_service_interval:'+full.id+':'+vehicle.registration+':full',value:early}];
 let snapshot=await garageSnapshot(db,account,{now});
 assert.equal(snapshot.vehicles[0].service_due_mileage,60000);assert.equal(snapshot.vehicles[0].service_due,day(now,7));assert.equal(snapshot.vehicles[0].service_booked,false);
 assert.ok(serviceSheetSections(fullSheet).some(section=>section.lines.includes('Next service mileage: 60,000 miles')));
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const root=path.resolve('public'),origin='https://vecta-reminder-fixture.example',calls=[];
 const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
 const oldEnv=process.env.VERCEL_ENV;process.env.VERCEL_ENV='production';
 try{
  const context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',reducedMotion:'reduce'});
  try{
   await context.addInitScript(()=>localStorage.setItem('vecta.garage.session.v1','synthetic-private-session'));
   await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
    if(u.pathname==='/api/job-progress'&&req.method()==='POST'){
     const {action}=req.postDataJSON();calls.push(action);
     if(action==='garage-status')return route.fulfill({json:snapshot});
     if(action==='garage-rewards')return route.fulfill({json:{active:true,earned_bonus_pence:0,paid_spend_pence:0,payments:[],pending_bookings:[]}});
     if(action==='garage-push-config')return route.fulfill({json:{enabled:false}});
     throw Error('Unexpected browser action '+action);
    }
    if(req.method()!=='GET')return route.abort();const file=path.resolve(root,'.'+(u.pathname==='/app/home'?'/app/home.html':u.pathname));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.abort();
    return route.fulfill({contentType:types[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
   });
   const page=await context.newPage();await page.clock.install({time:new Date(now)});
   const show=async()=>{await page.goto(origin+'/app/home');await page.locator('#signin').waitFor({state:'hidden',timeout:10000});await page.locator('[data-tab="garage"]').click();await page.locator('#vehicleGrid .serviceMileageDue').waitFor();return page.locator('#vehicleGrid .dueGrid');};
   let due=await show();assert.match(await due.textContent(),/Annual service09\/01\/2027or 60,000 milesWhichever comes first/);
   const sent=[];const send=async(_,payload)=>sent.push(payload.body);await runGarageAlerts(db,{now,send});
   assert.deepEqual(sent,['You have 2 vehicle reminders. Open Vecta to check your dates.']);
   const booking=makeJob('Full Service || MOT','Confirmed annual service and test');table.jobs.push(booking);
   snapshot=await garageSnapshot(db,account,{now});assert.equal(snapshot.vehicles[0].service_due_mileage,60000);assert.equal(snapshot.vehicles[0].service_booked,true);
   due=await show();assert.match(await due.textContent(),/Service booked05\/01\/2027Due at 60,000 miles/);assert.equal(await page.locator('#vehicleGrid .serviceMileageNote').count(),0);
   table.customer_garage_push[0].reminder_receipts={};await runGarageAlerts(db,{now:now+300000,send});assert.equal(sent.length,1);
   assert.ok(calls.every(action=>['garage-status','garage-rewards','garage-push-config'].includes(action)));
  }finally{await context.close();}
 }finally{if(oldEnv===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=oldEnv;await browser.close();}
});
