import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {collectionAlertReady,progressSnapshot} from '../../lib/job-progress.js';
import {garageReadyForCollection} from '../../lib/customer-garage.js';
import {parseHTML} from 'linkedom';

test('an interim sheet has required operations, no health report and needs its own completed mechanic record',async()=>{
 const {document}=parseHTML('<main><div class="servicePrint interimServicePrint" data-sheet-type="service"><section class="ssSection"><div class="ssHealth"></div></section><div class="ssMeasureGrid"></div><table class="ssOps"><tr><th>Item</th><th>Completed</th></tr><tr><td>Engine oil and filter change</td><td class="ssDone"><span class="ssCheck"></span></td></tr></table><div class="ssRoadChecks"><div><span class="ssTickBox"></span></div></div></div></main>');
 let record;
 const ctx={document,alert(){},currentJobMileageRequired:()=>true,paperworkKindForJob:()=>'service',paperworkTitle:()=>'Service Sheet',fetchLatestServiceRecordRemote:async()=>record,serviceRecordJobId:r=>r.job_id};
 vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
 ctx.paperworkAllowsStatus=(job,status,previous)=>ctx.checkBookedPaperwork(job,status,previous,ctx);
 const sheet=document.querySelector('.servicePrint'),job={id:'current',registration:'TEST',job_type:'Interim Service'};
 ctx.prepareBookedPaperwork(sheet,job);
 assert.equal(sheet.querySelector('.ssHealth,.ssMeasureGrid'),null);
 assert.equal(sheet.querySelector('.ssHaynesRequiredCheck').getAttribute('aria-checked'),'true');
 for(const status of ['work_complete','ready_to_invoice','completed'])assert.equal(await ctx.paperworkAllowsStatus(job,status,'booked'),false);
 record={job_id:'current',html:sheet.outerHTML};
 assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
 sheet.dataset.mechanicSigned='true';
 record.html=sheet.outerHTML;
 for(const status of ['work_complete','ready_to_invoice','completed'])assert.equal(await ctx.paperworkAllowsStatus(job,status,'booked'),true);
 record.job_id='earlier';assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
});


test('a safety sheet needs each inspection and condition before it is complete',()=>{
 const {document}=parseHTML('<div class="servicePrint" data-sheet-type="safety"><div class="ssInspectionFluids"><span class="ssTickBox"></span></div><span class="ssRagDot selected" data-group="brakes"></span><span class="ssRagDot" data-group="tyres"></span></div>');
 const ctx={};vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
 const sheet=document.querySelector('.servicePrint');
 assert.equal(ctx.paperworkFilled(sheet),false);
 sheet.querySelector('.ssTickBox').classList.add('selected');
 assert.equal(ctx.paperworkFilled(sheet),false);
 sheet.querySelector('[data-group="tyres"]').classList.add('selected');
 assert.equal(ctx.paperworkFilled(sheet),true);
});

test('owner invoicing does not require mechanic sign-off or change an unfinished job before the invoice is confirmed',async()=>{
 const html=fs.readFileSync('index.html','utf8');
 const save=html.slice(html.indexOf('async function saveInvoiceBase'),html.indexOf('async function saveInvoice(id)'))+html.match(/function jobCompletionEvidence\(row\)\{[\s\S]*?\n\}/)[0];
 const now=Date.parse('2026-12-08T12:00:00Z');
 const job={id:'11111111-1111-4111-8111-111111111111',registration:'DE12MOX',booking_date:'2026-12-08',status:'in_progress',source:'staff',archived:false},invoice={id:'invoice',job_id:job.id,registration:job.registration,status:'saved'};
 let writes=0,checks=0,fleetUpdates=0,linkedWrites=0,terminalWrites=0, completionAttempts=0, reject=true;
 const ctx={window:{},document:{getElementById:()=>null},app:{invoices:[],jobs:[job],settings:{}},
  gatherInvoice:()=>invoice,savedInvoiceForJobId:id=>ctx.app.invoices.find(i=>i.job_id===id),nextInvoiceSequence:()=>1,
  paperworkAllowsStatus:async()=>{checks++;return false;},
  vectaSaveInvoiceRowConfirmed:async()=>{writes++;assert.equal(job.status,'in_progress');assert.equal(job.archived,false);if(reject)throw Error('offline');},
  syncFleetMaintenanceFromJob(){fleetUpdates++;},saveLocal(){},upsertRemote:async()=>{linkedWrites++;return true;},vectaWriteTerminalJobState:async()=>{terminalWrites++;return true;},openInvoice(){},
  completePaidJob:async(previous,saved,issued)=>{assert.equal(previous,undefined);assert.equal(saved,invoice);assert.equal(issued,true);completionAttempts++;},
  persistInvoicePaymentMethod:async()=>true,persistMainSettings:async()=>true,closeModals(){},invoiceReturnAfterSave(){},
  alert(){},console:{error(){}},remoteClient:false,
 };
 vm.runInNewContext(save,ctx);
 ctx.window.VECTA_MECHANIC_DEPLOYMENT=true;
 assert.equal(await ctx.saveInvoiceBase(invoice.id),false);assert.equal(writes,0);
 ctx.window.VECTA_MECHANIC_DEPLOYMENT=false;
 assert.equal(await ctx.saveInvoiceBase(invoice.id),false);assert.equal(job.archived,false);assert.equal(ctx.app.invoices.length,0);
 reject=false;
 assert.equal(await ctx.saveInvoiceBase(invoice.id),true);assert.equal(writes,2);
 assert.equal(checks,0);assert.equal(completionAttempts,1);assert.equal(ctx.app.invoices.length,1);assert.equal(invoice.source,'workshop_early');
 assert.equal(job.status,'in_progress');assert.equal(job.archived,false);
 assert.equal(job.completed_at,undefined);
 assert.deepEqual([fleetUpdates,linkedWrites,terminalWrites],[0,0,0]);
 assert.equal(await ctx.saveInvoiceBase('duplicate'),false);assert.equal(writes,2);
 const db=async path=>path.startsWith('invoices?')?[invoice]:[{value:{customer_account:'Staff'}}];
 job.visit_billing='due'; // mirror the live invoice trigger without changing operational status
 assert.equal(progressSnapshot(job,{account:'Staff',invoice,now}).stage,'underway');
 assert.equal(await collectionAlertReady(db,job,now),false);
 assert.equal(garageReadyForCollection(job),false);
 const source=(from,to)=>html.slice(html.indexOf(from),html.indexOf(to,html.indexOf(from)));
 vm.runInNewContext(source('function jobCompletionEvidence','var vectaCompletionDateRepairs')+
  source('function allJobsForDate','function configuredMechanicNames')+
  source('function jobsForDate','function workloadValueForJob')+
  source('function completedJobCanUpdateFleet','function isActualCompletedMotJob'),ctx);
 Object.assign(ctx,{selectedIso:()=>job.booking_date,todayIso:()=>job.booking_date,
  isUnallocatedJob:()=>false,isVehicleTaxJob:()=>false,vectaJobIsDeletedForLists:()=>false,byTime:()=>0});
 ctx.window.VECTA_MECHANIC_DEPLOYMENT=true;
 assert.equal(ctx.jobsForDate()[0],job,'the mechanic can still open the invoiced job');
 assert.equal(ctx.completedJobCanUpdateFleet(job),false);
 job.status='work_complete'; // separate, existing signed mechanic action
 assert.equal(ctx.jobsForDate().length,0);
 assert.equal(progressSnapshot(job,{account:'Staff',invoice,now}).stage,'checking');
 assert.equal(await collectionAlertReady(db,job,now),false);
 job.status='completed'; // separate, explicit office release
 assert.equal(progressSnapshot(job,{account:'Staff',invoice,now}).stage,'ready');
 assert.equal(await collectionAlertReady(db,job,now),true);
 assert.equal(garageReadyForCollection(job),true);
 assert.equal(job.mechanicSigned,undefined);
});
test('owner billing staging is separate from actual completion and the mechanic cannot use it',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/await saveJob\(j.id,null,\{requireCloud:true\}\)!==true\)return;openInvoiceForJob/);
 assert.match(html,/if\(\['completed','work_complete','ready_to_invoice'\]\.includes\(j.status\)&&!await paperworkAllowsStatus/);
 assert.doesNotMatch(html,/billingOnly/);
});
test('the mechanic sees the actual missing check by the controls, not a modal alert',async()=>{
 const {document,window}=parseHTML('<div id="jobModal" class="open"><div class="modalFoot"></div></div>');
 window.VECTA_MECHANIC_DEPLOYMENT=true;
 const saved='<div class="servicePrint" data-sheet-type="service"><table class="ssOps"><tr data-booked-required="true"><td>Engine oil and filter change</td><td class="ssDone"></td></tr></table><div class="ssRoadChecks"><div><span class="ssTickBox selected"></span></div></div></div>';
 const ctx={document,window,alert(){assert.fail('no blocking alert for a mechanic');},currentJobMileageRequired:()=>true,paperworkKindForJob:()=>'service',paperworkTitle:()=>'Service Sheet',fetchLatestServiceRecordRemote:async()=>({job_id:'job',html:saved}),serviceRecordJobId:r=>r.job_id};
 vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
 assert.equal(await ctx.checkBookedPaperwork({id:'job',registration:'TEST'},'work_complete','in_progress',ctx),false);
 const notice=document.querySelector('[data-paperwork-completion-notice]');
 assert.equal(notice.getAttribute('role'),'status');
 assert.match(notice.textContent,/Engine oil and filter change.*Completed column/);
 const completed=saved.replace('class="servicePrint"','class="servicePrint" data-mechanic-signed="true"')
  .replace('<td class="ssDone"></td>','<td class="ssDone"><span class="selected"></span></td>')
  .replace('</table>','</table><span class="ssMileageEntry">73,963</span>');
 const deps={...ctx,fetchLatestServiceRecordRemote:async()=>({job_id:'job',html:completed}),
  normaliseCurrentJobMileage:value=>String(value).replaceAll(',','')};
 assert.equal(await ctx.checkBookedPaperwork({id:'job',registration:'TEST'},'work_complete','in_progress',deps),true);
 assert.equal(document.querySelector('[data-paperwork-completion-notice]'),null);
});


test('a mechanic can sign with no service book, and office completion trusts that sign-off', async () => {
  const {document}=parseHTML('<html><body><div id="jobModal" class="open"><div class="modalFoot"></div></div></body></html>'), alerts=[];
  const notice=()=>document.querySelector('[data-paperwork-completion-notice]');
  const job={id:'job',registration:'QA12ABC'};
  const sheet='<div class="servicePrint" data-sheet-type="service"><span class="ssMileageEntry">50,811</span><table class="ssOps"><tr data-booked-required="true"><td>Oil &amp; filter change</td><td class="ssDone"><span class="selected"></span></td></tr></table><div class="ssRoadChecks"><div><b>Service book stamped:</b><span class="ssTickBox"></span></div></div></div>';
  let saved={job_id:job.id,html:sheet};
  const ctx={document,window:{VECTA_MECHANIC_DEPLOYMENT:false},alert:message=>alerts.push(message),currentJobMileageRequired:()=>true,paperworkKindForJob:()=>'service',paperworkTitle:()=>'Service Sheet',fetchLatestServiceRecordRemote:async()=>saved,serviceRecordJobId:record=>record.job_id,normaliseCurrentJobMileage:value=>String(value||'').replaceAll(',','')};
  vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
  const complete=()=>ctx.checkBookedPaperwork(job,'completed','booked',ctx);
  const wrap=document.createElement('div');wrap.innerHTML=sheet;
  assert.equal(ctx.paperworkFilled(wrap.querySelector('.servicePrint')),true);
  assert.equal(await complete(),false);
  assert.match(notice().textContent,/filled in.*no mechanic sign-off/);
  const signed=sheet.replace('data-sheet-type="service"','data-sheet-type="service" data-mechanic-signed="true"');
  saved.html=signed.replace('>50,811<','><').replace('class="selected"','class="ssCheck"');
  assert.equal(await complete(),true);
  assert.equal(alerts.length,0);
  assert.equal(notice(),null);
  saved.job_id='another-visit';
  assert.equal(await complete(),false);
  assert.match(notice().textContent,/No shared Service Sheet/);
  assert.equal(alerts.length,0);
});


test('an office sign-off override is explicit, visit-specific and never available to mechanics', async () => {
  const {document,window}=parseHTML('<div id="jobModal" class="open"><div class="modalFoot"></div></div>');
  const job={id:'current',registration:'QA12ABC'};
  const html='<div class="servicePrint" data-sheet-type="service"><span class="ssMileageEntry">50,811</span><table class="ssOps"><tr data-booked-required="true"><td>Engine oil and filter change</td><td class="ssDone"><span class="selected"></span></td></tr></table></div>';
  let record={job_id:job.id,html},confirmations=[],accept=false,kind='service',unavailable=false;
  const notices=[];
  window.VECTA_MECHANIC_DEPLOYMENT=false;
  window.confirm=message=>{confirmations.push(message);return accept;};
  const ctx={document,window,alert:message=>notices.push(message),currentJobMileageRequired:()=>true,paperworkKindForJob:()=>kind,paperworkTitle:()=>'Service Sheet',fetchLatestServiceRecordRemote:async()=>{if(unavailable)throw Error('Offline');return record;},serviceRecordJobId:r=>r.job_id,normaliseCurrentJobMileage:value=>String(value||'').replaceAll(',','')};
  vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
  const complete=(status='completed')=>ctx.checkBookedPaperwork(job,status,'booked',ctx);
  assert.equal(await complete(),false);
  assert.match(confirmations.pop(),/no mechanic sign-off.*complete anyway/);
  accept=true;
  assert.equal(await complete(),true);assert.equal(confirmations.length,1);
  assert.equal(record.html,html);
  confirmations=[];
  window.VECTA_MECHANIC_DEPLOYMENT=true;
  assert.equal(await complete(),false);
  assert.match(document.querySelector('[data-paperwork-completion-notice]').textContent,/Save the completed/);
  window.VECTA_MECHANIC_DEPLOYMENT=false;
  assert.equal(await complete('ready_to_invoice'),false);
  record={job_id:'other',html};assert.equal(await complete(),false);
  record=null;assert.equal(await complete(),false);
  record={job_id:job.id,html:html.replace('class="selected"','class="ssCheck"')};assert.equal(await complete(),false);
  record={job_id:job.id,html:html.replace('>50,811<','><')};assert.equal(await complete(),false);
  kind='safety';record={job_id:job.id,html};assert.equal(await complete(),false);
  kind='service';
  unavailable=true;assert.equal(await complete(),false);
  unavailable=false;record={job_id:job.id,html:html.replace('data-sheet-type="service"','data-sheet-type="service" data-mechanic-signed="true"')};assert.equal(await complete(),true);
  assert.equal(confirmations.length,0);
});

test('office can confirm on-site work for this visit without creating paperwork or sign-off', async () => {
  const {document,window}=parseHTML('<div id="jobModal" class="open"><div class="modalFoot"></div></div>');
  const job={id:'new-visit',registration:'SERVENG'};
  const html='<div class="servicePrint" data-sheet-type="internal"><div class="ssInspectionFluids"><span class="ssTickBox selected"></span></div><span class="ssRagDot selected" data-group="brakes"></span></div>';
  let kind='internal',record=null,accept=false,online=true,error=false,safety=false;
  let confirmations=0,reads=0;
  window.VECTA_MECHANIC_DEPLOYMENT=false;
  window.confirm=message=>{assert.match(message,/On-Site Service.*mechanic sign-off/);confirmations++;return accept;};
  const ctx={document,window,alert(){},currentJobMileageRequired:()=>true,isSixMonthSafetyCheck:()=>safety,
    paperworkKindForJob:()=>kind,paperworkTitle:()=> 'On-Site Service',canVerifySharedPaperwork:()=>online,
    fetchLatestServiceRecordRemote:async(reg,type,id)=>{reads++;assert.equal(reg,job.registration);assert.equal(type,kind);assert.equal(id,job.id);if(error)throw Error('Cloud unavailable');return record;},
    serviceRecordJobId:r=>r.job_id};
  vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
  const complete=(status='completed')=>ctx.checkBookedPaperwork(job,status,'booked',ctx);
  assert.equal(await complete(),false);assert.equal(confirmations,1);
  accept=true;assert.equal(await complete(),true);assert.equal(confirmations,2);
  kind='onsite';assert.equal(await complete(),true);assert.equal(confirmations,3);
  record={job_id:job.id,html};assert.equal(await complete(),true);assert.equal(confirmations,4);
  assert.deepEqual(record,{job_id:job.id,html});
  record={job_id:'previous-visit',html};assert.equal(await complete(),false);
  record={job_id:job.id,html:html.replace('ssTickBox selected','ssTickBox')};
  accept=false;assert.equal(await complete(),false);
  accept=true;assert.equal(await complete(),true);
  window.VECTA_MECHANIC_DEPLOYMENT=true;assert.equal(await complete(),false);
  window.VECTA_MECHANIC_DEPLOYMENT=false;
  record=null;
  assert.equal(await complete('ready_to_invoice'),false);
  safety=true;assert.equal(await complete(),false);safety=false;
  error=true;assert.equal(await complete(),false);error=false;
  online=false;const before=reads;assert.equal(await complete(),false);assert.equal(reads,before);online=true;
  window.VECTA_MECHANIC_DEPLOYMENT=true;assert.equal(await complete(),false);
  assert.equal(confirmations,6);
});

test('reopening inspection paperwork preserves saved fluid checks',()=>{
  for(const current of [true,false]){
    const {document,window}=parseHTML('<div class="ssFluidsHorizontal'+(current?' ssInspectionFluids':'')+'"><div class="ssFluidInline"><b>Coolant / Top Up</b><span class="ssTickBox selected" aria-checked="true"></span></div></div>');
    const ctx={document,window};
    vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
    const wrap=document.querySelector('.ssFluidsHorizontal');
    ctx.upgradeInspectionFluidChecks(wrap);
    assert.equal(wrap.querySelectorAll('.ssTickBox.selected').length,1);
    assert.equal(wrap.querySelector('.ssTickBox.selected').previousElementSibling.textContent,'Coolant / Top Up');
  }
});

test('owner paperwork checks show one inline message and never a browser alert',async()=>{
  const {document,window}=parseHTML('<html><body><main id="content"><div data-job-id="job"><button data-mobile-status="job">Mark complete</button></div></main><div id="jobModal" class="open"><div class="modalFoot"></div></div></body></html>');
  window.confirm=()=>assert.fail('a missing check cannot be overridden accidentally');
  const job={id:'job',registration:'QA12ABC',job_type:'EV Servicing'};
  const base='<div class="servicePrint" data-sheet-type="service"><span class="ssMileageEntry">24,304</span><span class="ssRagDot selected" data-group="brakes"></span><div class="ssDiagnostic"><button aria-checked="false">Diagnostic scan complete?</button></div></div>';
  const record={job_id:job.id,html:base};
  const ctx={document,window,alert:()=>assert.fail('no browser validation alert'),
    currentJobMileageRequired:()=>true,paperworkKindForJob:()=>'service',paperworkTitle:()=>'Service Sheet',
    fetchLatestServiceRecordRemote:async()=>record,serviceRecordJobId:r=>r.job_id};
  vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
  const complete=()=>ctx.checkBookedPaperwork(job,'completed','booked',ctx);
  const notice=()=>document.querySelector('[data-paperwork-completion-notice]');
  assert.equal(await complete(),false);
  assert.match(notice().textContent,/diagnostic scan check/);
  assert.equal(notice().nextElementSibling.className,'modalFoot');
  record.html=base.replace('class="ssRagDot selected"','class="ssRagDot"');
  assert.equal(await complete(),false);
  assert.match(notice().textContent,/vehicle condition checks/);
  assert.equal(document.querySelectorAll('[data-paperwork-completion-notice]').length,1);
  document.getElementById('jobModal').classList.remove('open');
  assert.equal(await complete(),false);
  assert.equal(notice().previousElementSibling.dataset.jobId,job.id);
  record.html=base.replace('data-sheet-type="service"','data-sheet-type="service" data-mechanic-signed="true"');
  assert.equal(await complete(),true);
  assert.equal(notice(),null);
});

test('Work Required shows just the booked service type in new, saved and switched sheets',()=>{
 const ctx={};vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
 const notes='Full Service\nEngine oil and filter\nAirbag light on\nSlow puncture';
 const markup='<div class="ssPre"><div><div class="ssPreHead">Work Required</div><div class="ssPreBody editable" contenteditable="true">Legacy notes</div></div><div><div class="ssPreHead">Other observations</div><div class="ssPreBody">Keep this</div></div></div>';
 for(const [type,label] of [['Full Service || MOT','Full Service'],['Interim Service || Tyres','Interim Service']]){
  const {document}=parseHTML('<section class="servicePrint" data-sheet-type="service">'+markup+'</section>');
  const sheet=document.querySelector('.servicePrint'),job={job_type:type,work_required:notes,fuel_type:'DIESEL'};
  const apply=()=>ctx.prepareBookedPaperwork(sheet,job);
  const work=()=>sheet.querySelector('.ssBookedServiceWork');
  apply();assert.equal(work().textContent,label);assert.equal(work().hasAttribute('contenteditable'),false);
  assert.equal(sheet.querySelector('.ssPre>div:last-child .ssPreBody').textContent,'Keep this');assert.equal(job.work_required,notes);
  sheet.dataset.sheetChoice='ev';apply();assert.equal(work(),null);
  sheet.dataset.sheetChoice='standard';apply();assert.equal(work().textContent,label);
  apply();assert.equal(sheet.querySelectorAll('.ssBookedServiceWork').length,1);
 }
 const {document}=parseHTML('<section class="servicePrint" data-sheet-type="safety">'+markup+'</section>');
 ctx.prepareBookedPaperwork(document.querySelector('.servicePrint'),{job_type:'Full Service'});
 assert.equal(document.querySelector('.ssPreBody').textContent,'Legacy notes');
});
