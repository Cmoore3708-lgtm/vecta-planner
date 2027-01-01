import vm from 'node:vm';
import fs from 'node:fs/promises';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

// Normal suite needs no experimental flags; subprocess allows exact ESM linkage
// to isolated stubs instead of loading live database/push modules.
if(typeof vm.SourceTextModule!=='function'){
 test('customer notification tags (isolated ESM fixtures)',()=>{
  const result=spawnSync(process.execPath,['--experimental-vm-modules','--test',fileURLToPath(import.meta.url)],{encoding:'utf8'});
  if(result.error)throw result.error;
  assert.equal(result.status,0,result.stdout+'\n'+result.stderr);
 });
}else{
 const source=await fs.readFile(new URL('../../lib/customer-garage-alerts.js',import.meta.url),'utf8');
 const worker=await fs.readFile(new URL('../../public/app/service-worker.js',import.meta.url),'utf8');
const now=Date.parse('2026-12-29T12:05:00Z'),day=t=>new Date(t).toISOString().slice(0,10);
const account='synthetic-A',reg='ZZ00AAA';
const mkVehicle=(extra={})=>({id:'vehicle-A',registration:reg,reminders:true,mot_due:'2026-12-30',...extra});
const mkJob=(extra={})=>({id:'job-A',registration:reg,booking_date:'2026-12-29',status:'complete',ready:true,...extra});
const mkEvent=(extra={})=>({seq:3,kind:'booking_confirmed',job_id:'job-A',registration:reg,customer_email:'fixture@example.invalid',...extra});
async function run({vehicles=[mkVehicle()],jobs=[mkJob()],events=[],fails={},times=[0,5,10,15],seed={}}={}){
 let row={id:'fixture-account-A-subscription',account_id:account,subscription:{endpoint:'fixture-only'},last_seq:'0',ready_jobs:[],reminder_receipts:{},next_check_at:day(now),lease_id:null,lease_until:null,...seed};
 let db={};let sends=[],attempts=[],states=[],step=0;
 const read=async(_db,table,params)=>{
  if(table==='customer_garage_push')return row?[structuredClone(row)]:[];
  if(table==='customer_garage_accounts')return [{id:account,email:'fixture@example.invalid'}];
  if(table==='customer_portal_events')return events.filter(e=>e.seq>Number(row.last_seq));
  throw new Error(table);
 };
 const write=async(_db,table,body,{method,params})=>{
  assert.equal(table,'customer_garage_push');
  if(!row)return [];
  if(method==='DELETE'){row=null;return []}
  if(params.lease_id)assert.equal(params.lease_id,'eq.'+row.lease_id);
  Object.assign(row,structuredClone(body));return [structuredClone(row)];
 };
 const send=async(subscription,payload)=>{
  assert.equal(subscription.endpoint,'fixture-only');attempts.push({step,payload});
  if(fails[step])throw Object.assign(new Error('synthetic send failure'),{statusCode:fails[step]});
  sends.push({step,payload});};
 const exportsByPath={
  './paid-job-completion.js':{paymentCompletionEvent:(e,j)=>Boolean(e.payment),paymentCompletionStamp:j=>j?.paid??null},
  'node:crypto':{randomUUID},
  '../api/_database-environment.js':{isTestProject:()=>false},
  '../api/_push.js':{sendPushSubscription:()=>{throw new Error('real send forbidden')}},
  './customer-garage-auth.js':{garageRead:read,garageWrite:write,garageHash:s=>createHash('sha256').update(s).digest('hex')},
  './customer-garage.js':{accountJobs:async()=>jobs,garageReadyForCollection:j=>j.ready,garageSnapshot:async()=>({vehicles}),garageVehicleLookup:()=>{throw new Error('real lookup forbidden')},garageReg:s=>s.replace(/\s/g,'').toUpperCase()},
  './job-progress.js':{londonDay:day}
 };
 const mod=new vm.SourceTextModule(source);await mod.link(async p=>{let ex=exportsByPath[p];assert(ex,p);return new vm.SyntheticModule(Object.keys(ex),function(){for(const [k,v] of Object.entries(ex))this.setExport(k,v)})});await mod.evaluate();
 for(step=0;step<times.length;step++){let out=await mod.namespace.runGarageAlerts(db,{now:now+times[step]*60000,send});states.push({out:structuredClone(out),row:structuredClone(row)})}
 return {sends,attempts,states};
}

function fixture({warm=true}={}){
 const listeners={},notes=new Map(),badge=[],focus=[],open=[],post=[],calls=[];
 const self={location:{origin:'https://fixture.invalid'},registration:{
  async showNotification(title,options){const tag=options.tag;calls.push({title,options});const note={title,...structuredClone(options),close(){if(notes.get(tag)===this)notes.delete(tag)}};notes.set(tag,note)},
  async getNotifications(){return Array.from(notes.values())}},
  navigator:{async setAppBadge(n){badge.push(n)},async clearAppBadge(){badge.push(0)}},
  clients:{async matchAll(){return warm?[{url:'https://fixture.invalid/app/home',async focus(){focus.push(true)},postMessage(m){post.push(m)}}]:[]},async openWindow(u){open.push(u)}},addEventListener(name,fn){listeners[name]=fn}
 };
 vm.runInNewContext(worker,{self,URL});
 async function dispatch(name,e){let work=[];listeners[name]({...e,waitUntil:p=>work.push(p)});await Promise.all(work)}
 return {notes,badge,focus,open,post,calls,dispatch,push:p=>dispatch('push',{data:{json:()=>p}})};
}

 const getTags=result=>result.sends.map(({payload})=>payload.tag);
 const getBodies=result=>result.sends.map(({payload})=>payload.body);
 const collection='Your car is ready to collect. Open Vecta for the details.';
 const due='MOT is due soon. Open Vecta for your vehicle’s dates.';
 const booking='Good news, your booking is confirmed! Open VECTA for the details.';
 const causes={
  collectionDue:{},grouped:{vehicles:[mkVehicle({tax_due:'2026-12-30'})]},
  bookingThenBoth:{events:[mkEvent()]},collectionOnly:{vehicles:[mkVehicle({mot_due:null})]},
  dueOnly:{jobs:[]},dueOnlyNoRepeat:{jobs:[],times:[0,5,10,15,20]},
  collectionFailure:{fails:{0:503}},dueFailure:{fails:{1:503}},expiredSubscription:{fails:{0:410}},
  beforeNoon:{times:[-10,-5,0,5]},disabledReminders:{vehicles:[mkVehicle({reminders:false})]},
  paidCompletion:{jobs:[mkJob({paid:'2026-12-29T10:00:00Z'})]},
  sorn:{vehicles:[mkVehicle({mot_due:null,tax_due:'2026-12-30',vehicle_data:{tax_status:'SORN'}})]},
  bookedMot:{vehicles:[mkVehicle({upcoming:[{date:'2026-12-29',work:'MOT'}]})]},
  wrongAccountEvent:{events:[mkEvent({customer_email:'other@example.invalid'})]},
  alreadyReceipted:{seed:{ready_jobs:['job-A']}}
 };
 const expected={
  collectionDue:[collection,due],grouped:[collection,'You have 2 vehicle reminders. Open Vecta to check your dates.'],
  bookingThenBoth:[booking,collection,due],collectionOnly:[collection],dueOnly:[due],
  dueOnlyNoRepeat:[due],collectionFailure:[collection,due],dueFailure:[collection,due],
  expiredSubscription:[],beforeNoon:[collection,due],disabledReminders:[collection],
  paidCompletion:[due],sorn:[collection],bookedMot:[collection],wrongAccountEvent:[collection,due],alreadyReceipted:[due]
 };
 const prefix='vecta-garage-'+'fixture-account-A-subscription'.slice(0,16);
 const expectedTags=bodies=>bodies.map(body=>prefix+(body===booking?'-3':body===collection?'-collection':'-due'));
 for(const [name,opts] of Object.entries(causes)){
  test('producer and worker: '+name,async()=>{
   const result=await run(opts);
   assert.deepEqual(getBodies(result),expected[name]);
   assert.deepEqual(getTags(result),expectedTags(expected[name]));
   assert.equal(result.sends.length,new Set(getTags(result)).size,'does not emit redundant alert');
   const f=fixture();
   for(const {payload} of result.sends){
    assert.equal(payload.title,'Vecta Motors');assert.equal(payload.url,'/app/home');
    assert.equal(payload.messageSeq,payload.body===booking?'3':undefined);
    await f.push(payload);
    const last=f.calls.at(-1);
    assert.equal(last.title,'Vecta Motors');assert.equal(last.options.tag,payload.tag);
    assert.equal(last.options.data.url,'/app/home');assert.equal(last.options.data.messageSeq,payload.messageSeq);
    assert.equal(last.options.body,payload.body);
   }
   assert.deepEqual([...f.notes.values()].map(n=>n.body),expected[name]);
   assert.equal(f.focus.length,0);assert.equal(f.post.length,0);assert.equal(f.open.length,0);
   if(name==='collectionFailure')assert.deepEqual(result.sends.map(v=>v.step),[1,2]);
   if(name==='dueFailure'){
    assert.deepEqual(result.sends.map(v=>v.step),[0,2]);
    assert.equal(Object.keys(result.states[1].row.reminder_receipts).length,0);
   }
   if(name==='collectionDue'){
    assert.equal(Object.keys(result.states[0].row.reminder_receipts).length,0);
    assert.equal(Object.keys(result.states[1].row.reminder_receipts).length,1);
   }
   if(name==='expiredSubscription')assert.equal(result.states[0].row,null);
  });
 }
 test('same-type replacement, migration, click and reading one message preserve unrelated alerts',async()=>{
  const result=await run({events:[mkEvent()]});
  const [bookPayload,collectionPayload,duePayload]=result.sends.map(v=>v.payload);
  const f=fixture();
  for(const payload of [bookPayload,collectionPayload,duePayload,collectionPayload,duePayload])await f.push(payload);
  assert.equal(f.notes.size,3,'same kind replaces self, not other type');
  assert.deepEqual(f.badge,[1],'only message sequence sets app badge');
  await f.dispatch('message',{data:{type:'vecta-message-read',seq:'3'}});
  assert.deepEqual([...f.notes.keys()],[collectionPayload.tag,duePayload.tag]);
  assert.deepEqual(f.badge,[1,0]);
  const migration=fixture();
  await migration.push({...collectionPayload,tag:collectionPayload.tag.slice(0,-'-collection'.length)});
  await migration.push(duePayload);
  assert.deepEqual([...migration.notes.values()].map(n=>n.body),[collection,due],'legacy generic collection retained');
  await f.dispatch('notificationclick',{notification:f.notes.get(duePayload.tag)});
  assert.deepEqual([...f.notes.keys()],[collectionPayload.tag]);assert.deepEqual(f.focus,[true]);
  assert.deepEqual(JSON.parse(JSON.stringify(f.post)),[{type:'vecta-customer-update'}]);assert.deepEqual(f.open,[]);
  const cold=fixture({warm:false});
  await cold.push(duePayload);await cold.dispatch('notificationclick',{notification:cold.notes.get(duePayload.tag)});
  assert.deepEqual(cold.open,['/app/home']);assert.deepEqual(cold.post,[]);
 });
}
