import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';

const js=readFileSync('public/js/vecta-fleet-concurrency.js','utf8');
const {saveFleetVehicleArchive:save,applyFleetArchiveSnapshot:apply}=vm.runInNewContext(js+'\n({saveFleetVehicleArchive,applyFleetArchiveSnapshot})',{});
function fixture({lost=false,race=false,fail=false}={}){
 let revision='r1',writes=0;
 let value={vehicles:[{id:'v',registration:'ND01TST',status:'Active',model:'Original'},{id:'other',registration:'ND02TST',status:'Active'}],
  plans:[{id:'active',vehicleId:'v',status:'Active',currentDueDate:'2027-02-01'},
         {id:'previously_paused',vehicleId:'v',status:'Paused',currentDueDate:'2027-01-01'},
         {id:'untouched',vehicleId:'other',status:'Active',currentDueDate:'2027-02-02'}],
  completions:[{id:'history',vehicleId:'v'}],customers:{one:{name:'Not edited'}},deletedRegistrations:[]};
 const client={from(table){assert.equal(table,'workshop_settings');
  return {select(){return {eq(){return {single:async()=>({data:{value:structuredClone(value),updated_at:revision}})}}}},update(patch){
   let before;
   return {eq(key,v){if(key==='updated_at')before=v;return this},async select(){
    assert.equal(before,revision);writes++;
    if(fail)throw Error('Server refused the update');
    if(race&&writes===1){revision='r2';value.vehicles[0].model='New from another device';return {data:[]};}
    value=structuredClone(patch.value);revision=patch.updated_at;
    if(lost)throw Error('Response lost after commit');
    return {data:[{id:'fleet'}]};
   }};
  }};
 }};
 return {client,get value(){return value},get writes(){return writes}};
}
test('archive reconciles a concurrent change without touching history, dates or other vehicles',async()=>{
 const t=fixture({race:true});
 const archived=await save(t.client,'fleet','v','ND01 TST',false);
 assert.equal(t.writes,2);assert.equal(archived.vehicle.status,'Archived');
 assert.equal(t.value.vehicles[0].model,'New from another device');
 assert.equal(t.value.vehicles[1].status,'Active');
 assert.deepEqual(t.value.plans.map(p=>[p.status,p.currentDueDate]),[['Paused by vehicle archive','2027-02-01'],['Paused','2027-01-01'],['Active','2027-02-02']]);
 assert.equal(t.value.completions.length,1);
 assert.equal(t.value.customers.one.name,'Not edited');
 const restored=await save(t.client,'fleet','v','ND01TST',true);
 assert.equal(restored.vehicle.status,'Active');assert.equal(restored.vehicle.archived_at,undefined);
 assert.deepEqual(t.value.plans.map(p=>p.status),['Active','Paused','Active']);
});
test('lost archive response is accepted only if the exact write can be read back',async()=>{
 const t=fixture({lost:true});const out=await save(t.client,'fleet','v','ND01TST',false);
 assert.equal(t.writes,1);assert.equal(out.vehicle.status,'Archived');
 const pending=[{id:'v',status:'Active',model:'Unsaved local model'}],localPlans=[{id:'active',status:'Active',currentDueDate:'2027-06-01'}];
 apply(out,pending,localPlans);assert.equal(pending[0].status,'Archived');assert.equal(pending[0].model,'Unsaved local model');
 assert.equal(localPlans[0].status,'Paused by vehicle archive');assert.equal(localPlans[0].currentDueDate,'2027-06-01');
});
test('a rejected save never produces an archive success message or changes the local screen',async()=>{
 const t=fixture({fail:true}),alerts=[],button={id:'recordRemoveVehicle',textContent:'Archive vehicle'};
 const context={document:{getElementById:id=>button.id===id?button:null},alert:m=>alerts.push(m),confirm:()=>true};
 const archive=vm.runInNewContext(js+'\nthis.runFleetVehicleArchive',context);
 const local=t.value.vehicles[0];
 assert.equal(await archive(local,'ND01TST',true,restore=>save(t.client,'fleet','v','ND01TST',restore),()=>assert.fail('must not close the editor')),false);
 assert.equal(local.status,'Active');
 assert.equal(button.disabled,false);
 assert.equal(alerts.length,1);assert.match(alerts[0],/not confirmed archived/);assert.doesNotMatch(alerts[0],/has been archived/);
});
