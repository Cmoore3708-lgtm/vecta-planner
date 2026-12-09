import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const rules=readFileSync('public/js/vecta-job-rules.js','utf8');
const html=readFileSync('index.html','utf8');
function editor({website=false,id=null,mechanic=false,jobType='general',rows=[]}={}){
 const window={queueMicrotask,VECTA_MECHANIC_DEPLOYMENT:mechanic};
 vm.runInNewContext(rules,{window});
 const element=(value,options=[])=>Object.assign(new EventTarget(),{value,options:options.map(value=>({value}))});
 const fields={technician:element('Alfie',['Unallocated','Alfie','Chris','Anyone']),job_type:element(jobType),
  registration:element('QA00 AAA'),booking_date:element('2026-12-15'),work_required:element('')};
 const modal={querySelector:s=>fields[s.slice(5)]};
 window.VectaJobRules.bindMotTechnician(modal,id,()=>rows,()=> '2026-12-09',website,row=>row.deleted);
 const set=(k,value,event)=>{fields[k].value=value;fields[k].dispatchEvent(new Event(event));};
 return {fields,set,modal,rules:window.VectaJobRules};
}
test('MOT preset selects Chris, mixed work restores original allocation in either selection order',async()=>{
 for(const first of ['general','Full Service']){
  const {fields,set}=editor({jobType:first});
  set('job_type','MOT','vecta-service-type');
  fields.work_required.value='MOT test / MOT preparation.';
  await Promise.resolve();
  assert.equal(fields.technician.value,'Chris');
  set('job_type','Full Service || MOT','vecta-service-type');
  await Promise.resolve();
  assert.equal(fields.technician.value,'Alfie');
  set('job_type','MOT','vecta-service-type');
  await Promise.resolve();
  assert.equal(fields.technician.value,'Chris');
  set('work_required','MOT test / MOT preparation.\nCheck coolant leak','input');
  assert.equal(fields.technician.value,'Alfie');
 }
});
test('MOT default checks other live work for same vehicle, excluding completed/cancelled work and other registrations',()=>{
 const rows=[{registration:'qa00aaa',booking_date:'2026-12-16',job_type:'Full Service',status:'booked'}];
 const {fields,set,modal}=editor({jobType:'mot',rows});
 assert.equal(fields.technician.value,'Alfie');
 rows[0].status='cancelled';modal.syncMotTechnician();assert.equal(fields.technician.value,'Chris');
 rows[0].status='booked';set('registration','QA00AAA','change');assert.equal(fields.technician.value,'Alfie');
 set('registration','QA00BBB','change');assert.equal(fields.technician.value,'Chris');
 rows[0].status='completed';set('registration','QA00AAA','change');assert.equal(fields.technician.value,'Chris');
});
test('explicit allocation, website and existing jobs retain their technician; absent Chris has no effect',()=>{
 const office=editor({jobType:'MOT'});
 office.set('technician','Anyone','change');office.modal.syncMotTechnician();
 assert.equal(office.fields.technician.value,'Anyone');
 for(const context of [{website:true},{id:'existing'},{mechanic:true}]){
  const existing=editor({...context,jobType:'MOT'});
  assert.equal(existing.fields.technician.value,'Alfie');assert.equal(existing.modal.syncMotTechnician,null);
 }
});
test('successful new bookings use their final date; quotes, undated jobs, and normal edits do not navigate',()=>{
 const {rules}=editor(), job={booking_date:'2026-12-15',status:'booked',source:'manual'};
 assert.equal(rules.showSavedBookingDate(job,null),true);
 assert.equal(rules.showSavedBookingDate(job,job),false);
 assert.equal(rules.showSavedBookingDate({...job,booking_date:null},null),false);
 assert.equal(rules.showSavedBookingDate({...job,status:'quote'},null),false);
 assert.equal(rules.showSavedBookingDate({...job,source:'website booking'},job),true);
 const save=html.slice(html.indexOf('async function saveJob(id)'),html.indexOf('function prepareLinkedCustomerVehicleLocal'));
 assert.ok(save.indexOf('syncMotTechnician?.()')<save.indexOf('gatherJob(id)'));
 assert.match(save,/if\(window\.VectaJobRules\?\.showSavedBookingDate\?\.\(j,existingJob\)\)\{selectedDate=new Date\(j\.booking_date\+'T12:00:00'\);view='planner';plannerShowFullDay=false;\}/);
 assert.ok(save.indexOf("if(savedResult===false)")<save.indexOf('showSavedBookingDate'));
 assert.ok(save.indexOf('showSavedBookingDate')<save.indexOf('closeModals()'));
});
