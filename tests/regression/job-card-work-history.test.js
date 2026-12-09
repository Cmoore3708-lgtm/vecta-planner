import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {parseHTML} from 'linkedom';

const html=fs.readFileSync('index.html','utf8');
const start=html.indexOf('function previousVehicleWork(');
const end=html.indexOf('\n\nfunction vectaWorkCompletedAt(',start);
const job=(id,status,fields={})=>({id,status,registration:'AB12 CDE',booking_date:'2026-01-01',work_required:id,...fields});
function setup(mechanic=false){
  const {document}=parseHTML('<main><input value="unsaved edit"><div id="jobPreviousWorkSection"></div></main>');
  const rows=[
    job('current','completed'),job('new','completed',{completed_at:'2026-11-20T09:00:00Z',work_required:'Tyre <check>\nService guide price: £100'}),
    job('active','booked',{booking_date:'2026-12-01'}),job('cancelled','cancelled',{archived:true}),
    job('deleted','deleted',{archived:true}),job('tombstoned','completed'),job('tax','completed'),
    job('older','work_complete',{booking_date:'2026-10-01'}),job('other','completed',{registration:'AB12 CDF'}),
  ];
  const legacy=[job('import','completed',{booking_date:'2026-08-01'}),job('deleted','completed'),job('new','completed')];
  const ctx=vm.createContext({
    window:{VECTA_MECHANIC_DEPLOYMENT:mechanic,CONTRACTOR_2026_JOBS:legacy},
    document,app:{jobs:rows},normReg:s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,''),
    esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;'),
    niceDate:s=>s,jobTypeLabels:()=>['Repairs'],mechanicWorkView:r=>({board:r.work_required}),
    isVehicleTaxJob:r=>r.id==='tax',vectaJobIsDeletedForLists:r=>r.status==='deleted'||r.id==='tombstoned',
  });
  vm.runInContext(fs.readFileSync('public/js/haynes-job-tools.js','utf8'),ctx);
  vm.runInContext(html.slice(start,end),ctx);
  return {ctx,document};
}
test('job card discloses every completed visit for its exact registration without leaving the editor',()=>{
  const {ctx,document}=setup();
  ctx.updatePreviousVehicleWorkPanel(' ab12cde ','current');
  const panel=document.getElementById('jobPreviousWorkSection'),details=panel.querySelector('details');
  assert.equal(details.hasAttribute('open'),false);
  assert.equal(details.querySelector('summary').textContent,'View all previous work (3)');
  assert.deepEqual([...details.querySelectorAll('strong')].map(n=>n.textContent),['2026-11-20','2026-10-01','2026-08-01']);
  assert.deepEqual([...details.querySelectorAll('p')].map(n=>n.textContent),['Tyre <check>\nService price: £100','older','import']);
  assert.equal(details.querySelector('check'),null);
  assert.equal(document.querySelector('input').value,'unsaved edit');
  ctx.updatePreviousVehicleWorkPanel('AB12CDF','');
  assert.equal(document.querySelector('summary').textContent,'View all previous work (1)');
  ctx.updatePreviousVehicleWorkPanel('XX11XXX','');
  assert.match(document.getElementById('jobPreviousWorkSection').textContent,/No completed work found/);
  assert.equal(document.querySelector('details'),null);
});
test('mechanic history preserves the job-card price redaction',()=>{
  const {ctx}=setup(true);
  assert.match(ctx.previousVehicleWorkPanelHtml('AB12CDE','current'),/Tyre &lt;check&gt;/);
  assert.doesNotMatch(ctx.previousVehicleWorkPanelHtml('AB12CDE','current'),/£100|Service price/);
});
