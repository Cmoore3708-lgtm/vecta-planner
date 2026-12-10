import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const html=fs.readFileSync('index.html','utf8');
const dateFunctions=html.split('\n').filter(line=>/^function (serviceSheetDate|serviceSheetDateIso|serviceSheetDateInput|updateServiceSheetDate)\(/.test(line)).join('\n');
const controls=html.slice(html.indexOf('function maintenanceDateInput('),html.indexOf('function openVehicleRecordBase('));
function fixture(value='2027-07-16',disabled=false){
  const c={esc:value=>String(value??'').replaceAll('"','&quot;')};
  vm.createContext(c);vm.runInContext(dateFunctions+'\n'+controls,c);
  const {document}=parseHTML('<html><body>'+c.maintenanceDateInput(value,'data-unified-plan-date="service"','Service due date',disabled)+'</body></html>');
  const display=document.querySelector('.ssDueDateDisplay'),input=document.querySelector('.ssDueDateInput');
  display.setCustomValidity=message=>{display.error=message};
  display.reportValidity=()=>{display.reported=true};display.focus=()=>{};
  c.bindMaintenanceDateInputs(document);
  return {c,document,display,input};
}
test('maintenance dates display day first and keep ISO values for saving',()=>{
  for(const [iso,uk] of [['2027-07-16','16/07/2027'],['2026-11-16','16/11/2026'],['2027-01-02','02/01/2027'],['','']]){
    const {c,display,input}=fixture(iso);
    assert.equal(display.type,'text');assert.equal(display.value,uk);assert.equal(input.value,iso);
    display.value='03/04/2027';assert.equal(c.validateMaintenanceDate(input),true);assert.equal(input.value,'2027-04-03');
    input.value='2028-02-29';input.oninput();assert.equal(display.value,'29/02/2028');
  }
});
test('invalid typed dates never overwrite a saved date; blank clears it',()=>{
  const {c,display,input}=fixture();
  for(const value of ['07/16/2027','31/02/2027','29/02/2027','1/2/27']){
    display.value=value;assert.equal(c.validateMaintenanceDate(input),false);
    assert.equal(input.value,'2027-07-16');assert.equal(display.reported,true);assert.match(display.error,/DD\/MM\/YYYY/);
  }
  display.value='';assert.equal(c.validateMaintenanceDate(input),true);assert.equal(input.value,'');
});
test('government-controlled dates remain disabled and cannot be typed over',()=>{
  const {c,display,input}=fixture('2027-07-16',true);
  assert.equal(display.disabled,true);assert.equal(input.disabled,true);
  display.value='03/04/2027';assert.equal(c.validateMaintenanceDate(input),true);
  assert.equal(input.value,'2027-07-16');assert.equal(display.value,'16/07/2027');
});
test('row and full-record save validate and submit only the explicitly edited date',async()=>{
  const source=fs.readFileSync('public/js/vecta-fleet-concurrency.js','utf8');
  for(const bulk of [false,true]){
    const {c,document,display}=fixture();
    const button=document.createElement('button');
    if(bulk)button.id='recordSaveVehicle';else button.setAttribute('data-unified-save-plan','service');
    document.body.appendChild(button);
    const plan={id:'service',type:'Annual Service',currentDueDate:'2027-07-16'};
    const writes=[];
    vm.runInContext(source,c);
    c.bindFleetVehiclePlanDates(document,'T3 TEST',()=>plan,c.validateMaintenanceDate,()=> 'service',async edits=>{writes.push(...edits);return []},()=>{});
    display.value='31/02/2027';await button.onclick();
    assert.equal(plan.currentDueDate,'2027-07-16');assert.equal(writes.length,0);
    display.value='03/04/2027';await button.onclick();
    assert.deepEqual(JSON.parse(JSON.stringify(writes)),[{id:'service',kind:'service',before:'2027-07-16',next:'2027-04-03'}]);
    assert.equal(plan.currentDueDate,'2027-07-16','only a confirmed writer may update the local date');
  }
});

test('vehicle record date events do not depend on window globals and preserve a new calendar date on save',()=>{
 const {c,input,display}=fixture();
 assert.equal(input.hasAttribute('oninput'),false);
 assert.equal(display.hasAttribute('oninput'),false);
 input.value='2027-12-23';input.onchange();
 assert.equal(display.value,'23/12/2027');
 assert.equal(c.validateMaintenanceDate(input),true);
 assert.equal(input.value,'2027-12-23');
 display.value='20/11/2027';display.onchange();
 assert.equal(input.value,'2027-11-20');
 assert.match(html,/modal\.setAttribute\('aria-hidden','false'\);bindMaintenanceDateInputs\(modal\)/);
});
