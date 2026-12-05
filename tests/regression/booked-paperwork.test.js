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
 const sheet=document.querySelector('.servicePrint'),job={id:'current',registration:'TEST'};
 ctx.prepareBookedPaperwork(sheet,job);
 assert.equal(sheet.querySelector('.ssHealth,.ssMeasureGrid'),null);
 assert.equal(sheet.querySelector('.ssHaynesRequiredCheck').getAttribute('aria-checked'),'true');
 for(const status of ['work_complete','ready_to_invoice','completed'])assert.equal(await ctx.paperworkAllowsStatus(job,status,'booked'),false);
 sheet.dataset.mechanicSigned='true';record={job_id:'current',html:sheet.outerHTML};
 assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
 for(const tick of sheet.querySelectorAll('.ssDone span,.ssRoadChecks span'))tick.classList.add('selected');
 record.html=sheet.outerHTML;assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),true);
 record.job_id='earlier';assert.equal(await ctx.paperworkAllowsStatus(job,'completed','booked'),false);
});
