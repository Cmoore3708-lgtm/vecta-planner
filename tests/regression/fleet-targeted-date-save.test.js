import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const s=readFileSync('public/js/vecta-fleet-concurrency.js','utf8');
const {saveFleetPlanDates:save}=vm.runInNewContext(s+'\n({saveFleetPlanDates})',{});
const category=name=>/safety/i.test(name)?'safety':/mot/i.test(name)?'mot':'service';
const edit={id:'safety',kind:'safety',before:'2026-07-01',next:'2027-02-12'};
function fixture({removed=false,status='Active',lost=false,retry=false,mot=false}={}){
 let revision='r1',writes=0;
 let data={vehicles:[{id:'v',registration:'XX67DJJ',contactEmail:'latest@example.test',status}],
   plans:[{id:'safety',vehicleId:'v',type:mot?'MOT':'Six-month Safety Check',currentDueDate:'2027-01-20'},{id:'service',vehicleId:'v',type:'Annual Service',currentDueDate:'2027-08-20'}],completions:[{id:'confirmed-history'}],removedMaintenance:removed?{'v|safety':{}}:{}};
 const client={from(){return {select(){return {eq(){return {single:async()=>({data:{value:structuredClone(data),updated_at:revision}})}}}},update(patch){
  let expected;
  return {eq(key,value){if(key==='updated_at')expected=value;return this},async select(){
   writes++;
   assert.equal(expected,revision);
   if(retry&&writes===1){revision='r2';data.vehicles[0].contactEmail='newer@example.test';return {data:[]};}
   data=structuredClone(patch.value);revision=patch.updated_at;
   if(lost)throw Error('response not received');
   return {data:[{id:'fleet'}]};
  }};
 }}}};
 return {client,get data(){return data},get writes(){return writes}};
}
test('confirmed stale-date edit merges only the requested plan into the current revision',async()=>{
 const t=fixture({retry:true}),prompts=[];
 const plans=await save(t.client,'fleet','v','XX67 DJJ',[edit],category,(...args)=>{prompts.push(args);return true});
 assert.equal(plans[0].currentDueDate,edit.next);
 assert.equal(plans[0].manualDueDate,true);
 assert.equal(t.data.vehicles[0].contactEmail,'newer@example.test');
 assert.equal(t.data.plans[1].currentDueDate,'2027-08-20');
 assert.equal(t.data.completions[0].id,'confirmed-history');
 assert.deepEqual(prompts,[['Six-month Safety Check','2027-01-20','2027-02-12']]);
 assert.equal(t.writes,2);
});
test('declining a same-plan conflict preserves the shared date with no write',async()=>{
 const t=fixture();
 assert.equal(await save(t.client,'fleet','v','XX67 DJJ',[edit],category,()=>false),null);
 assert.equal(t.writes,0);assert.equal(t.data.plans[0].currentDueDate,'2027-01-20');
});
test('an exact read-back proves the saved date after a lost acknowledgement',async()=>{
 const t=fixture({lost:true});
 assert.equal((await save(t.client,'fleet','v','XX67DJJ',[edit],category,()=>true))[0].currentDueDate,edit.next);
 assert.equal(t.writes,1);
});
test('removed and MOT plans and archived vehicles never get a date write',async()=>{
 for(const settings of [{removed:true},{mot:true},{status:'Archived'}]){
  const t=fixture(settings);
  await assert.rejects(save(t.client,'fleet','v','XX67DJJ',[edit],category,()=>true),/removed or is read-only|vehicle has changed/i);
  assert.equal(t.writes,0);
 }
});
