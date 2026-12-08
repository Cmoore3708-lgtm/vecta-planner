import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source=fs.readFileSync('public/js/vecta-job-rules.js','utf8');
const select=(value='')=>Object.assign(new EventTarget(),{value});
function fixture({account='Staff',type='',work='General',knownAccount='',knownType='',id=null,job={},mechanic=false}={}){
 const field={job_type:select(work),customer_account:select(account),nmuk_vehicle_type:select(type),registration:select('ZZ00ZZZ'),customer_name:select('Example driver'),customer_phone:select('07700000000'),customer_email:select('driver@example.invalid')};
 const ctx=vm.createContext({Event,queueMicrotask,VECTA_MECHANIC_DEPLOYMENT:mechanic,isWebsiteBookingJob:j=>j.source==='website booking',fleetIncomeCustomerFromVehicle:()=>knownAccount,fleetNmukTypeFromVehicle:()=>knownType});
 vm.runInContext(source,ctx);
 const pick=key=>field[key],values=()=>[pick('customer_account').value,pick('nmuk_vehicle_type').value];
 let normalUpdates=0;
 pick('customer_account').addEventListener('change',()=>{
  normalUpdates++;
  if(pick('customer_account').value==='NMUK'){pick('customer_phone').value='';pick('customer_email').value='';}
 });
 ctx.VectaJobRules.bindTowbarMvos({querySelector:key=>pick(key.slice(5))},job,id);
 const choose=(key,value,event='change')=>{pick(key).value=value;pick(key).dispatchEvent(new Event(event));};
 return {field,pick,values,choose,apply:work=>choose('job_type',work,'vecta-service-type'),updates:()=>normalUpdates,setKnown:(a,t)=>{knownAccount=a;knownType=t;}};
}
test('either towbar template defaults an unsaved office job to NMUK MVOS through normal UI handlers',()=>{
 for(const work of ['Tow Bar Fit','Towbar fitting','Tow Bar Removal','MOT || Towbar Removal']){
  const f=fixture();assert.deepEqual(f.values(),['Staff','']);
  f.apply(work);
  assert.deepEqual(f.values(),['NMUK','MVOS'],work);assert.equal(f.updates(),1);
  assert.equal(f.pick('customer_name').value,'Example driver');
 }
 const seeded=fixture({work:'Tow Bar Fit'});assert.deepEqual(seeded.values(),['NMUK','MVOS']);
});
test('removing the last towbar template restores original allocation and temporarily hidden contact details',()=>{
 const f=fixture();f.apply('Tow Bar Fit || Tow Bar Removal');f.apply('Tow Bar Removal');
 assert.deepEqual(f.values(),['NMUK','MVOS']);
 f.apply('MOT');assert.deepEqual(f.values(),['Staff','']);
 assert.equal(f.pick('customer_email').value,'driver@example.invalid');
 assert.equal(f.pick('customer_phone').value,'07700000000');
});
test('a staff or NMUK subtype override is never overwritten by template edits',()=>{
 const f=fixture();f.apply('Tow Bar Fit');f.choose('customer_account','Staff');f.apply('Tow Bar Removal');
 assert.equal(f.pick('customer_account').value,'Staff');assert.equal(f.pick('customer_email').value,'driver@example.invalid');
 const g=fixture();g.apply('Tow Bar Fit');g.choose('nmuk_vehicle_type','Pool');g.apply('Tow Bar Removal');assert.deepEqual(g.values(),['NMUK','Pool']);
 const h=fixture();h.choose('customer_account','Staff');h.apply('Tow Bar Fit');assert.deepEqual(h.values(),['Staff','']);
});
test('no default on existing jobs, website requests, mechanics, non-towbar work or known different fleets',()=>{
 for(const context of [{id:'existing'},{job:{source:'website booking'}},{mechanic:true},{knownAccount:'NMUK',knownType:'Pool'},{knownAccount:'Named contractor'}]){
  const f=fixture(context);f.apply('Tow Bar Fit');assert.deepEqual(f.values(),['Staff','']);
 }
 const f=fixture();f.apply('Tow Bar Inspection');assert.deepEqual(f.values(),['Staff','']);
});
test('a subsequently entered known pool vehicle wins over the provisional default',async()=>{
 const f=fixture();f.apply('Tow Bar Removal');f.setKnown('NMUK','Pool');f.choose('registration','XY12XYZ');
 await Promise.resolve();assert.deepEqual(f.values(),['NMUK','Pool']);
});
test('actual job editor installs the default and emits job-type changes from its presets',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/window\.VectaJobRules\.bindTowbarMvos\?\.\(m,j,id\)/);
 assert.match(html,/jobType\.dispatchEvent\?\.\(new Event\('vecta-service-type'\)\)/);
});
