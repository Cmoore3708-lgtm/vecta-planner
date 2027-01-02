import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/app/garage.js','utf8');
const runSource=source.slice(source.indexOf(' async function run('),source.indexOf(' function showSignedOut('));
const mileageSource=source.slice(source.indexOf(' function annualServiceMileage('),source.indexOf(' function dueClass('));
const detailsSource=source.slice(source.indexOf(' function details('),source.indexOf(' async function insuranceImage('));

function harness(){
 const cars=[{id:'a',registration:'ZZ00AAA',nickname:'First car'},{id:'b',registration:'ZZ00BBB',nickname:'Second car'}];
 const dialog={open:false},messages=[],requests=[];
 let form,button,pending;
 const controls={modal:dialog,serviceAutomatic:{},refreshCar:{},removeCar:{}};
 const context={garage:{vehicles:cars},modalVersion:0,
  $:id=>id==='vehicleForm'?form:controls[id],plate:r=>r,esc:v=>String(v??''),carArt:()=>'',date:v=>v,insurancePanel(){},
  message:(value,modal=false)=>messages.push({value,modal}),
  FormData:class {constructor(f){return new Map([['nickname',f.nickname]])}},
  modal(html){dialog.open=true;const car=cars.find(c=>html.startsWith(c.registration));form={nickname:car.nickname};button={disabled:false};return ++context.modalVersion;},
  api(action,body){requests.push({action,body});return new Promise((resolve,reject)=>{pending={resolve:()=>{Object.assign(cars.find(c=>c.id===body.vehicle_id),{nickname:body.nickname});resolve({ok:true});},reject:()=>reject(Error('Save failed'))};});},
  refresh:async()=>{}
 };
 vm.createContext(context);
 vm.runInContext(runSource+'\n'+mileageSource+'\n'+detailsSource,context);
 return {cars,dialog,messages,requests,open:id=>context.details(id),
  close:()=>{dialog.open=false;context.modalVersion++;},
  draft:value=>{form.nickname=value;},current:()=>form.nickname,
  save:value=>{form.nickname=value;form.onsubmit({preventDefault(){},target:form,submitter:button});},
  settle:async fail=>{const p=pending;assert(p);fail?p.reject():p.resolve();await new Promise(r=>setImmediate(r));}
 };
}

test('Manage car save stays within the original modal and shows the existing success message',async()=>{
 const h=harness();h.open('a');h.save('Saved A');await h.settle();
 assert.equal(h.dialog.open,true);assert.equal(h.current(),'Saved A');
 assert.equal(h.requests[0].body.vehicle_id,'a');assert.deepEqual(h.messages.at(-1),{value:'Your dates and preferences are saved.',modal:true});
});
test('Manage car save completing after close does not reopen it',async()=>{
 const h=harness();h.open('a');h.save('Saved A');h.close();await h.settle();
 assert.equal(h.dialog.open,false);assert.equal(h.cars[0].nickname,'Saved A');assert.equal(h.messages.at(-1).modal,false);
});
test('Manage car save completing while another car is being edited preserves its draft',async()=>{
 const h=harness();h.open('a');h.save('Saved A');h.close();h.open('b');h.draft('Unsaved B');await h.settle();
 assert.equal(h.current(),'Unsaved B');assert.equal(h.cars[0].nickname,'Saved A');assert.equal(h.cars[1].nickname,'Second car');assert.equal(h.messages.at(-1).modal,false);
});
test('Manage car failures display in original modal, but not in a newer modal',async()=>{
 const h=harness();h.open('a');h.save('Unsaved A');await h.settle(true);
 assert.equal(h.current(),'Unsaved A');assert.deepEqual(h.messages.at(-1),{value:'Save failed',modal:true});
 h.save('Another A');h.close();h.open('b');h.draft('Unsaved B');await h.settle(true);
 assert.equal(h.current(),'Unsaved B');assert.deepEqual(h.messages.at(-1),{value:'Save failed',modal:false});
});
test('public and standalone website portal assets remain identical',()=>assert.equal(source,fs.readFileSync('website/app/garage.js','utf8')));
