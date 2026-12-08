import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';

test('an interim sheet has required operations, no health report and needs its own completed mechanic record',async()=>{
 const {document}=parseHTML('<main><div class="servicePrint interimServicePrint" data-sheet-type="service"><section class="ssSection"><div class="ssHealth"></div></section><div class="ssMeasureGrid"></div><table class="ssOps"><tr><th>Item</th><th>Completed</th></tr><tr><td>Engine oil and filter change</td><td class="ssDone"><span class="ssCheck"></span></td></tr></table><div class="ssRoadChecks"><div><span class="ssTickBox"></span></div></div></div></main>');
 let record;
 const ctx={document,alert(){},currentJobMileageRequired:()=>true,paperworkKindForJob:()=>'service',paperworkTitle:()=>'Service Sheet',fetchLatestServiceRecordRemote:async()=>record,serviceRecordJobId:r=>r.job_id};
 vm.runInNewContext(fs.readFileSync('public/js/vecta-ev-service.js','utf8'),ctx);
 ctx.paperworkAllowsStatus=(job,status,previous)=>ctx.checkBookedPaperwork(job,status,previous,ctx);
 const sheet=document.querySelector('.servicePrint'),job={id:'current',registration:'TEST'};
 ctx.prepareBookedPaperwork(sheet,job);
 assert.equal(sheet.querySelector('.ssHealth,.ssMeasureGrid'),null);
 assert.equal(sheet.querySelector('.ssHaynesRequiredCheck').getAttribute('aria-checked'),'true');
 for(const status of ['work_complete','ready_to_invoice','completed'])assert.equal(await ctx.paperworkAllowsStatus(job,status,'booked'),false);
 sheet.dataset.mechanicSigned='true';record={job_id:'current',html:sheet.outerHTML};
 assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
 for(const tick of sheet.querySelectorAll('.ssDone span,.ssRoadChecks span'))tick.classList.add('selected');
 vm.runInNewContext(fs.readFileSync('index.html','utf8').match(/^function normaliseCurrentJobMileage[^\n]+/m)[0],ctx);
 record.html=sheet.outerHTML;assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
 sheet.insertAdjacentHTML('afterbegin','<span class="ssMileageEntry">52,310</span>');
 record.html=sheet.outerHTML;assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),true);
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
 const save=html.slice(html.indexOf('async function saveInvoiceBase'),html.indexOf('async function saveInvoice(id)'));
 const job={id:'service-job',status:'in_progress',archived:false},invoice={id:'invoice',job_id:job.id};
 let writes=0,checks=0,reject=true;
 const ctx={window:{},document:{getElementById:()=>null},app:{invoices:[],jobs:[job],settings:{}},
  gatherInvoice:()=>invoice,savedInvoiceForJobId:()=>null,nextInvoiceSequence:()=>1,
  paperworkAllowsStatus:async()=>{checks++;return false;},
  vectaSaveInvoiceRowConfirmed:async()=>{writes++;assert.equal(job.status,'in_progress');assert.equal(job.archived,false);if(reject)throw Error('offline');},
  syncFleetMaintenanceFromJob(){},saveLocal(){},upsertRemote:async()=>true,vectaWriteTerminalJobState:async()=>true,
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
 assert.equal(checks,0);assert.equal(ctx.app.invoices.length,1);
 assert.equal(job.invoice_id,invoice.id);assert.equal(job.status,'completed');
 assert.equal(job.mechanicSigned,undefined);
});
test('owner billing staging is separate from actual completion and the mechanic cannot use it',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/status.value='ready_to_invoice';var savedOk=await saveJob\(j.id,null,\{billingOnly:true\}\)/);
 assert.match(html,/if\(!\(saveOptions.billingOnly&&j.status==='ready_to_invoice'&&!window.VECTA_MECHANIC_DEPLOYMENT\)&&\['completed','work_complete','ready_to_invoice'\].includes\(j.status\)&&!await paperworkAllowsStatus/);
});
test('the mechanic sees the actual missing check by the controls, not a modal alert',async()=>{
 const {document,window}=parseHTML('<div id="jobModal"><div class="modalFoot"></div></div>');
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
