import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const html=readFileSync('index.html','utf8');
const helper=html.slice(html.indexOf('function syncOfficeJobActions(account)'),html.indexOf('function openJobModal(id,preset)'));
function setup({mechanic=true,account='Staff',saved=true}={}){
 const {window,document}=parseHTML('<html><body><div id="jobModal"><input id="job_status" value="booked"><div class="modalFoot"><button id="markComplete">Mark as complete</button><button id="markReady">Ready to invoice</button><button id="deleteJob">Delete</button><button id="saveJob">Save & Close</button></div></div></body></html>');
 window.VECTA_MECHANIC_DEPLOYMENT=mechanic;const saves=[];const c={window,document,editingJobId:'j',savedInvoiceForJobId:()=>null,vectaStartCustomerProgress:()=>{},vectaInstallTrackingLink:()=>{},installWebsiteBookingConfirmationButton:()=>{},fleetIsContractorIncome:value=>String(value).toUpperCase()==='CONTRACTOR'};vm.createContext(c);
 vm.runInContext(readFileSync('public/js/vecta-invoice-rules.js','utf8'),c);
 // Match the real app boundary: app and saveJob are private to its closure.
 vm.runInContext(`(function(){const app={jobs:[{id:'j',status:'booked',customer_account:${JSON.stringify(account)}}]};function gatherJob(){return {id:'j'};}async function saveJob(id){capture(id,document.getElementById('job_status').value);return ${saved};}${helper}window.installForTest=installDashboardJobActions;})();`,Object.assign(c,{capture:(...args)=>saves.push(args)}));
 window.installForTest('j');return {window,document,saves,c};
}
for(const account of ['Staff','NMUK','CONTRACTOR'])test(`mechanic ${account} card uses its private app/save scope and only offers Complete`,async()=>{
 const t=setup({account});assert.equal(t.c.app,undefined);assert.equal(t.c.saveJob,undefined);assert.equal(t.document.getElementById('markReady'),null);assert.equal(t.document.getElementById('markComplete'),null);assert.equal(t.document.getElementById('deleteJob'),null);const button=t.document.getElementById('v280MechanicWorkComplete');assert.equal(button.textContent,'Complete');await button.onclick();assert.deepEqual(t.saves,[['j','work_complete']]);
});
test('Main retains completion handlers and Staff readiness',()=>{
 const t=setup({mechanic:false});assert.equal(t.document.getElementById('markComplete').style.display,'');assert.equal(t.document.getElementById('markComplete').staffInvoiceCheck,true);assert.equal(t.document.getElementById('markComplete').textContent,'Mark complete');assert.equal(t.document.getElementById('markReady').textContent,'Ready to invoice');assert.equal(t.document.getElementById('v280MechanicWorkComplete'),null);
});
test('mechanic action does not recheck mileage and restores status on rejected save',async()=>{
 const noMileage=setup();noMileage.c.requireCurrentJobMileage=()=>assert.fail('unexpected mileage recheck');
 await noMileage.document.getElementById('v280MechanicWorkComplete').onclick();
 assert.deepEqual(noMileage.saves,[['j','work_complete']]);
 const rejected=setup({saved:false});const button=rejected.document.getElementById('v280MechanicWorkComplete');await button.onclick();assert.equal(rejected.document.getElementById('job_status').value,'booked');assert.equal(button.disabled,false);
});
test('editor installs dashboard actions after helper setup for internal and external openings',()=>{
 const core=html.slice(html.indexOf('function openJobModal(id,preset)'),html.indexOf('function gatherJob(id)'));
 assert.ok(core.indexOf('installDashboardJobActions(id);')>core.indexOf('window.initHaynesJobTools(m)'));
 const t=setup();t.window.installForTest('j');assert.equal(t.document.querySelectorAll('#v280MechanicWorkComplete').length,1);
});


test('work-complete jobs leave the mechanics planner and remain visible to Main for invoicing',()=>{
 const source=html.match(/function allJobsForDate\(\)\{[^\n]+/)[0];const c={window:{VECTA_MECHANIC_DEPLOYMENT:true},app:{jobs:[{id:'j',status:'work_complete',booking_date:'2026-10-20'}]},todayIso:()=> '2026-10-20',selectedIso:()=> '2026-10-20',vectaJobIsDeletedForLists:()=>false,isVehicleTaxJob:()=>false,isUnallocatedJob:()=>false};vm.runInNewContext(source,c);assert.equal(c.allJobsForDate().length,0);c.window.VECTA_MECHANIC_DEPLOYMENT=false;assert.equal(c.allJobsForDate().length,1);
});


test('Main NMUK jobs retain Mark as complete and the monthly completion handler',()=>{
 const t=setup({mechanic:false,account:'NMUK'});const button=t.document.getElementById('markComplete');let completed=0;button.onclick=()=>completed++;t.window.installForTest('j');assert.equal(button.textContent,'Mark complete');button.onclick();assert.equal(completed,1);assert.equal(t.document.getElementById('v280MechanicWorkComplete'),null);
});

test('NMUK footer hides invoice controls, preserves completion and updates when the customer changes',()=>{
 const t=setup({mechanic:false,account:'Staff'}),foot=t.document.querySelector('.modalFoot');
 const invoice=t.document.createElement('button');invoice.id='createInvoiceFromJob';invoice.textContent='Create Invoice';foot.appendChild(invoice);
 const account=t.document.createElement('input');account.id='job_customer_account';account.value='NMUK';t.document.getElementById('jobModal').appendChild(account);
 t.window.installForTest('j');assert.equal(t.document.getElementById('markComplete').textContent,'Mark complete');assert.equal(t.document.getElementById('markComplete').style.display,'');assert.equal(t.document.getElementById('markReady').style.display,'none');assert.equal(invoice.style.display,'none');
 account.value='Staff';t.window.installForTest('j');assert.equal(t.document.getElementById('markReady').style.display,'');assert.equal(invoice.style.display,'');
});


test('named contractor WGZ 7062 uses completion and only Staff shows Ready to invoice',()=>{for(const account of ['BIDVEST','CONTRACTOR','NMUK','Staff']){const t=setup({mechanic:false,account});t.window.installForTest('j');assert.equal(t.document.getElementById('markComplete').textContent,'Mark complete');assert.equal(t.document.getElementById('markReady').style.display,account==='Staff'?'':'none');}});
