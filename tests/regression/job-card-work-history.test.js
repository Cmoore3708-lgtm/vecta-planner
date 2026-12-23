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
  assert.deepEqual([...details.querySelectorAll('button[data-history-job]')].map(n=>n.dataset.historyJob),['new','older','import']);
  assert.equal(panel.querySelector('.jobPreviousWorkLatest button').dataset.historyJob,'new');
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

test('prior job selection is exact, and a missing, deleted or current job is never opened',()=>{
  const {ctx}=setup();
  assert.equal(ctx.window.vectaOpenHistoryJob('ab12cde','current','older').id,'older');
  assert.equal(ctx.window.vectaOpenHistoryJob('ab12cde','current','import').id,'import');
  for(const id of ['current','other','active','deleted','cancelled','tombstoned','tax','missing'])
    assert.equal(ctx.window.vectaOpenHistoryJob('ab12cde','current',id),undefined);
  assert.match(JSON.stringify(ctx.window.VectaVehicleWorkHistory.details(null,null)),/Job unavailable/);
});

test('read-only details preserve stored work, notes and parts without leaking mechanic pricing or contact info',()=>{
  const {ctx}=setup();
  const prior=job('prior','completed',{job_number:7,vehicle:'Sample car',customer_phone:'07700 900123',customer_email:'synthetic@example.invalid',amount_quoted:740});
  const common={types:'Tyres',work:'Detailed repair complete',notes:'Workshop only',reference:'Saved reference',parts:[{description:'Rear tyre',quantity:2,cost_price:35}],prices:[{description:'Invoice line',price:100}],mileage:'54321',day:x=>x,partName:p=>p.description,money:n=>'£'+n};
  const detail=model=>JSON.stringify(ctx.window.VectaVehicleWorkHistory.details(prior,{...common,...model}));
  assert.match(detail({mechanic:false}),/£35 each|£100|£740/);
  assert.match(detail({mechanic:false}),/synthetic@example.invalid/);
  const technician=detail({mechanic:true});
  assert.match(technician,/Detailed repair complete/);
  assert.match(technician,/Workshop only/);
  assert.match(technician,/Rear tyre × 2/);
  assert.doesNotMatch(technician,/£|Invoice|example.invalid|07700/);
});

test('opening a previous visit sends its exact ID to the full editor and preserves the draft',()=>{
  const {ctx,document}=setup();
  const form=document.querySelector('main');
  form.id='jobModal';form.className='open';
  ctx.updatePreviousVehicleWorkPanel('AB12 CDE','current');
  const calls=[];
  ctx.window.VectaCalendarJobPopup={open:(...args)=>calls.push(args)};
  for(const id of ['older','import']){
    ctx.window.VectaVehicleWorkHistory.openCard(form.querySelector('[data-history-job="'+id+'"]'));
    assert.equal(document.querySelector('input').value,'unsaved edit');
  }
  assert.deepEqual(calls,[['older','AB12 CDE'],['import','AB12 CDE']]);
});
