import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {mountRecommendedWork,recommendationItems} from '../../public/js/vecta-recommended-work.js';
import {renewalDecision} from '../../public/js/vecta-haynes-renewals.js';

const mileage=76000,job={id:'abc',registration:'AB12XYZ',fuel_type:'Diesel',job_type:'Full Service'};
const data={source:'HaynesPro',period:'mp_2',vehicle:{registration:'AB12XYZ'},mileage,ageMonths:48,additional:[
 'Renew fuel filter every 37,500 miles','Renew cabin filter every 20,000 miles','Renew coolant at 100,000 miles','Check gearbox oil every 60,000 miles',
 'Replace brake fluid every two years','Renew timing belt at 75,000 miles'
]};
test('only exact Haynes evidence is used; verified history resets recurring due mileage, and included filters are not upsold',()=>{
 const now=new Date('2026-12-08T07:00:00Z');
 const defaultArgs={job,mileage,data,decide:renewalDecision,now};
 const fresh=recommendationItems({...defaultArgs,saved:{items:[],history:{}}});
 assert.deepEqual(fresh.map(x=>x.key),['brake-fluid','fuel-filter','timing-belt']);
 assert.ok(fresh.every(x=>x.hint==='Check history'));
 const history={'fuel-filter':{mileage:37000,date:'2025-01-01',jobId:'other'}};
 const actual=recommendationItems({...defaultArgs,saved:{items:[],history}});
 const first=actual.find(item=>item.key==='fuel-filter');assert.equal(first.hint,'Due by schedule');assert.match(first.reason,/Next: 74,500 miles/);
 const recentlyDone=recommendationItems({...defaultArgs,saved:{items:[],history:{'fuel-filter':{mileage:72000,date:'2026-11-08'}}}});
 assert.ok(!recentlyDone.some(x=>x.key==='fuel-filter'));
 assert.deepEqual(recommendationItems({...defaultArgs,data:{...data,vehicle:{registration:'AB99XYZ'}}}),[]);
 assert.deepEqual(recommendationItems({...defaultArgs,data:{...data,mileage:50000}}),[]);
});
test('brake fluid uses its actual repeating interval after a different first change',()=>{
 const now=new Date('2026-12-08T07:00:00Z');
 const schedule={...data,additional:['Replace brake fluid first after three years, then every two years']};
 const [fluid]=recommendationItems({job,mileage,data:schedule,decide:renewalDecision,now,saved:{history:{'brake-fluid':{mileage:40000,date:'2024-12-07'}}}});
 assert.equal(fluid.key,'brake-fluid');assert.equal(fluid.hint,'Due by schedule');
 assert.match(fluid.reason,/first at 36 months, then every 24 months/);
 assert.match(fluid.reason,/7 Dec 2026/);
});
test('a saved checked or approved decision persists without lookup; no synthetic conditions from sheet defaults',()=>{
 const pending=recommendationItems({job,mileage,data:null,decide:renewalDecision,saved:{items:[
  {key:'tyres',state:'checked',reason:'Sidewall cut seen on left front.'},
  {key:'brake-fluid',state:'approved',reason:'Verified replacement due.'}
 ]}});
 assert.deepEqual(pending.map(x=>[x.key,x.state]),[['brake-fluid','approved'],['tyres','checked']]);
});

test('manager can stage only a private quote and mechanic can explicitly complete approved work at current mileage',async t=>{
 const {document,window}=parseHTML('<html><body><div id="panel"></div></body></html>');
 const host=document.querySelector('#panel'),calls=[],id='bead1bbd-1f2a-4a53-a304-c017bc592302';
 const state={status:'OK',role:'manager',version:0,items:[],history:{}};
 const answer=()=>Response.json(structuredClone(state));
 const urlJob={...job,id:'bb50f112-ccde-4305-bc9d-df9cfcc22df4',job_type:'Interim Service'};
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const body=options.body?JSON.parse(options.body):null;calls.push({url,body});
  if(body?.action==='approval-stage'){
   assert.equal(body.approval_id,id);
   assert.match(body.message,/^Replace brake fluid$/);
   state.items[0].state='draft';
   return Response.json({approval_id:id,stage:'draft'});
  }
  if(body?.action==='check'){
   assert.equal(body.version,0);
   state.version++;
   state.items.push({key:body.key,reason:body.reason,state:'checked',approvalId:id});
  }
  if(body?.action==='complete'){
   assert.equal(body.version,1);
   assert.equal(body.mileage,mileage);
   state.items[0].state='completed';state.version++;
  }
  return answer();
 });
 window.VectaFindings={pricingForm:()=>{const el=document.createElement('div');el.textContent='Existing estimate editor';return el;},notify(){}};
 const mounted=mountRecommendedWork(host,{job:urlJob,read:()=>({registration:job.registration,fuel:'Diesel',jobType:'Interim Service',current:mileage,visible:true}),decide:renewalDecision});
 const wait=()=>new Promise(r=>setTimeout(r,10));await wait();
 const component=host.querySelector('select'),observation=host.querySelector('input');
 component.querySelector('[value="brake-fluid"]').selected=true;observation.value='Measured condition confirmed';
 const click=text=>[...host.querySelectorAll('button')].find(b=>b.textContent===text).onclick();
 await click('Record confirmed finding');await wait();
 assert.match(host.textContent,/Confirmed by mechanic/);
 await click('Draft quote');await wait();
 assert.match(host.textContent,/Existing estimate editor/);
 assert.equal(calls.filter(c=>c.body?.action==='approval-request').length,0,'no quote sent');
 state.items[0].state='approved';state.role='mechanic';await mounted.refresh(true);
 assert.doesNotMatch(host.textContent,/Existing estimate editor/);
 await click('Mark completed');await click('Confirm replacement');await wait();
 assert.match(host.textContent,/Completed/);
 assert.equal(calls.filter(c=>c.body?.action==='complete').length,1);
});

test('a verified Haynes result received before the private history request still shows on initial load',async t=>{
 const {document}=parseHTML('<html><body><div id="panel"></div></body></html>');
 const host=document.querySelector('#panel');
 const f={registration:job.registration,fuel:'Diesel',jobType:'Full Service',current:mileage,visible:true};
 t.mock.method(globalThis,'fetch',async()=>Response.json({status:'OK',role:'manager',version:0,items:[],history:{}}));
 const panel=mountRecommendedWork(host,{job,read:()=>f,decide:renewalDecision});
 panel.setSchedule(data);
 await new Promise(r=>setTimeout(r,10));
 assert.match(host.textContent,/Brake fluidCheck history/);
 assert.match(host.textContent,/Diesel fuel filterCheck history/);
 f.current+=1;
 panel.setSchedule(data);
 assert.doesNotMatch(host.textContent,/Diesel fuel filterCheck history/);
});

test('an explicit brake-fluid booking choice is not suggested again',()=>{
 for(const instruction of ['Replace as requested.','Test moisture; replace only if above 2.5%.','Customer declined replacement.']){
  const items=recommendationItems({job:{...job,work_required:'Full Service\n\nBrake fluid — '+instruction},mileage,data,decide:renewalDecision});
  assert.ok(!items.some(item=>item.key==='brake-fluid'));
  assert.ok(items.some(item=>item.key==='fuel-filter'));
 }
});
