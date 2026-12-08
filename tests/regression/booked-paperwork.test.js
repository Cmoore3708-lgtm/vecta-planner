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

test('invoicing checks the linked job before allocating an invoice or updating job status',()=>{
 const html=fs.readFileSync('index.html','utf8');
 const save=html.slice(html.indexOf('async function saveInvoiceBase'),html.indexOf('async function saveInvoice(id)'));
 assert.match(save,/if\(linkedJob&&!await paperworkAllowsStatus[\s\S]*?return false;[\s\S]*?await vectaSaveInvoiceRowConfirmed/);
});
