import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const moduleSource=readFileSync('public/js/vecta-job-mot-advisories.js','utf8');
const index=readFileSync('index.html','utf8');
const job={id:'sample-job',registration:'AB12 CDE',booking_date:'2026-12-08'};
const taxed={registration:'ab12cde',taxLookupStatus:'available',taxStatus:'Taxed',taxDueDate:'2027-02-28'};
const sheetHtml=(id=job.id,reg=job.registration,kind='service',layout='ssInterimLayout')=>
 '<div class="servicePrint '+layout+'" data-service-date="2026-12-08" data-sheet-type="'+kind+'" data-job-id="'+id+'"><div class="ssPlateReg">'+reg+'</div>'+
 '<span><input class="ssDueDateDisplay" value=""><input data-due-field="tax" type="date" value=""></span><table class="ssMotTable"><tr><th>Advisory</th></tr><tr><td contenteditable="true"></td><td><span class="ssCheck"></span></td></tr><tr><td contenteditable="true"></td><td><span class="ssCheck"></span></td></tr></table></div>';
function fixture(){
 const {window,document}=parseHTML('<div id="printSheet">'+sheetHtml()+'</div>');
 vm.runInNewContext(moduleSource,{window,document,setTimeout,clearTimeout});
 return {window,document,apply:window.VectaJobMotAdvisories.paperworkTax,
  control:()=>document.querySelector('[data-due-field="tax"]')};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){
 let resolve;
 const promise=new Promise(r=>{resolve=r});
 return {promise,resolve};
}
test('uses matching tax date and sets editable and serialized fields',async()=>{
 const {control,apply}=fixture();
 assert.equal(await apply(job.id,job.registration,Promise.resolve(taxed)),true);
 assert.equal(control().value,'2027-02-28');
 assert.equal(control().getAttribute('value'),'2027-02-28');
 assert.equal(control().previousElementSibling.value,'28/02/2027');
});
test('keeps stored dates and skips missing, wrong-vehicle or non-Taxed results',async()=>{
 const {control,apply}=fixture();
 const lookup=Promise.resolve(taxed);
 assert.equal(await apply(job.id,job.registration,lookup,()=> '2027-01-31'),true);
 assert.equal(control().value,'2027-01-31');
 assert.equal(await apply(job.id,job.registration,lookup),false);
 for(const data of [
  undefined,{...taxed,registration:'AB12CDF'},{...taxed,taxStatus:'SORN'},
  {...taxed,taxStatus:'Untaxed'},{...taxed,taxStatus:'Not Taxed for on Road Use'},
  {...taxed,taxDueDate:'2027-02-29'},{...taxed,taxDueDate:null},
  {...taxed,taxDueDate:'2027-02-28T00:00:00Z'},
  {...taxed,taxLookupStatus:'unavailable'},{...taxed,lookupPartial:true},
 ]){
  const next=fixture();
  assert.equal(await next.apply(job.id,job.registration,Promise.resolve(data)),false);
  assert.equal(next.control().value,'');
 }
 const rejected=fixture();
 assert.equal(await rejected.apply(job.id,job.registration,Promise.reject(new Error('timeout'))),false);
});
test('late tax result cannot change another sheet, changed plate or edited-and-cleared date',async()=>{
 for(const action of ['new sheet','other job','changed plate','manual edit','non-service']){
  const {window,document,control,apply}=fixture();
  const previous=control(),request=deferred();
  if(action==='non-service')previous.closest('.servicePrint').dataset.sheetType='safety';
  const update=apply(job.id,job.registration,request.promise);
  if(action==='new sheet')document.getElementById('printSheet').innerHTML=sheetHtml();
  if(action==='other job')previous.closest('.servicePrint').dataset.jobId='another-job';
  if(action==='changed plate')document.querySelector('.ssPlateReg').textContent='AB12 CDF';
  if(action==='manual edit')previous.previousElementSibling.dispatchEvent(new window.Event('input'));
  request.resolve(taxed);
  assert.equal(await update,false,action);
  assert.equal(previous.value,'');
  assert.equal(control().value,'');
 }
});
for(const layout of ['ssInterimLayout','ssFullLayout'])for(const reopened of [false,true]){
 test(layout+' '+(reopened?'reopened':'new')+' paperwork uses one late lookup for tax and advisory rows',async()=>{
  const {window,document,control}=fixture(),request=deferred();
  document.getElementById('printSheet').innerHTML='';
  const code=index.slice(index.indexOf('async function printService('),index.indexOf('function vehicleTaxInvoiceTitle('));
  // Replace the presentation template only; use printService's actual lookup and preview control flow.
  const presentation=code.replace(/  var ops=inspection\?[\s\S]+?(?=  document.getElementById\('printSheet'\)\.innerHTML=html)/,'  var html=sheetHtml();\n');
  assert.notEqual(presentation,code);
  let calls=0,previews=0;
  const renderSheet=()=>sheetHtml(job.id,job.registration,'service',layout);
  const context={window,document,app:{jobs:[job]},sheetHtml:renderSheet,
   paperworkKindForJob:()=> 'service',normReg:r=>r.replace(/ /g,''),
   fetchDvsaVehicle:r=>{assert.equal(r,'AB12CDE');calls++;return request.promise},
   vectaWithTimeout:(pending,ms)=>{assert.equal(pending,request.promise);assert.equal(ms,2500);return Promise.reject(new Error('timeout'))},
   applyDvsaToJob:()=>{assert.fail('The original MOT wait has already timed out')},
   openLatestServiceSheet:async()=>{if(reopened){previews++;document.getElementById('printSheet').innerHTML=renderSheet()}return reopened;},
   openServicePreview:async()=>{previews++;},
   serviceSheetDueData:()=>({taxDue:''}),
   saveLocal:()=>{assert.fail('Preview must not persist')},console:{warn(){}},
  };
  vm.runInNewContext(readFileSync('public/js/vecta-ev-service.js','utf8'),context);
  vm.runInNewContext(presentation,context);await context.printService(job.id);
  assert.equal(previews,1);
  assert.equal(control().value,'');
  request.resolve({...taxed,motTests:[
   {completedDate:'2026-09-03',defects:[{type:'ADVISORY',text:'Front tyre worn'}]},
   {completedDate:'2025-08-13',defects:[{type:'ADVISORY',text:'Older test only'}]},
   {completedDate:'2027-01-01',defects:[{type:'ADVISORY',text:'Future vehicle history'}]},
  ]});await tick();
  assert.equal(control().value,'2027-02-28');
  assert.equal(document.querySelector('.ssMotTable td').textContent,'Front tyre worn');
  assert.equal(calls,1);
  assert.equal(job.tax_due,undefined);
 });
}

const findings={registration:job.registration,motTests:[{completedDate:'2026-08-29',defects:[{type:'ADVISORY',text:'Tyre worn'}]}]};
test('no previous MOT advisories needs explicitly empty findings on the latest test',async()=>{
 for(const layout of ['ssInterimLayout','ssFullLayout']){
  for(const [tests,verified] of [[[],false],[[{completedDate:'2026-08-29'}],false],[[{completedDate:'2026-08-29',defects:[]}],true]]){
   const {window,document}=fixture();document.getElementById('printSheet').innerHTML=sheetHtml(job.id,job.registration,'service',layout);
   const result=await window.VectaJobMotAdvisories.paperworkMot(job,job.registration,Promise.resolve({...findings,motTests:tests}));
   assert.equal(result,verified);
   assert.equal(document.querySelector('.ssMotTable td').dataset.motEmptyLabel,verified?'No previous MOT advisories':'Previous MOT advisories not confirmed');
  }
 }
});
test('does not replace edits, ticks, completed or signed sheets, or a different vehicle/job',async()=>{
 for(const action of ['text','tick','edit-and-clear','new sheet','wrong lookup','completed','signed completed','archive','saving','non-service']){
  const {window,document}=fixture(),request=deferred();
  const sheet=document.querySelector('.servicePrint'),cell=sheet.querySelector('td'),check=sheet.querySelector('.ssCheck');
  if(action==='signed completed')sheet.dataset.mechanicSigned='true';
  if(action==='saving')sheet.dataset.saving='true';
  if(action==='non-service')sheet.dataset.sheetType='safety';
  const info={...job,status:['completed','signed completed'].includes(action)?'completed':'in progress',archived:action==='archive'};
  const update=window.VectaJobMotAdvisories.paperworkMot(info,job.registration,request.promise);
  if(action==='text')cell.textContent='Workshop note';
  if(action==='tick')check.setAttribute('aria-checked','true');
  if(action==='new sheet')document.getElementById('printSheet').innerHTML=sheetHtml('other job');
  if(action==='edit-and-clear')cell.dispatchEvent(new window.Event('input',{bubbles:true}));
  request.resolve(action==='wrong lookup'?{...findings,registration:'WR12 ONG'}:findings);
  assert.equal(await update,false,action);
  assert.equal(cell.textContent,action==='text'?'Workshop note':'',action);
  assert.equal(check.getAttribute('aria-checked'),action==='tick'?'true':null,action);
 }
});
test('offline can use matching saved evidence, and extra advisories get their own editable row',async()=>{
 const {window,document}=fixture(),expected=['Tyre worn','Corroded brake pipe','Oil leak'];
 const saved={...job,dvsa_mot_tests:[{completedDate:'2026-08-29',defects:expected.map(text=>({type:'ADVISORY',text}))}]};
 const lookup=Promise.reject(new Error('offline'));
 assert.equal(await window.VectaJobMotAdvisories.paperworkMot(saved,job.registration,lookup),true);
 const cells=Array.from(document.querySelectorAll('.ssMotTable td[contenteditable]'));
 assert.deepEqual(cells.map(c=>c.textContent),expected);
});

test('an active signed service sheet shows verified history without editing its saved record',async()=>{
 for(const layout of ['ssInterimLayout','ssFullLayout']){
  for(const [defects,expected] of [[[],'No previous MOT advisories'],[[{type:'ADVISORY',text:'Front tyre worn'}],'Front tyre worn']]){
   const {window,document}=fixture();
   vm.runInNewContext(readFileSync('public/js/vecta-paperwork-recovery.js','utf8'),{window,document});
   document.getElementById('printSheet').innerHTML=sheetHtml(job.id,job.registration,'service',layout);
   const sheet=document.querySelector('.servicePrint');
   sheet.dataset.mechanicSigned='true';
   const info={...job,status:'in_progress'};
   const result={...findings,motTests:[{completedDate:'2025-11-27T14:30:07.000Z',testResult:'PASSED',defects}]};
   assert.equal(await window.VectaJobMotAdvisories.paperworkMot(info,job.registration,Promise.resolve(result)),true);
   const preview=sheet.querySelector('[data-optional-tool="mot-history-preview"]');
   assert.equal(preview.textContent,expected);
   assert.equal(preview.getAttribute('contenteditable'),'false');
   assert.equal(sheet.dataset.mechanicSigned,'true');
   const saved=window.VectaServiceSheetRecovery.snapshot(sheet,'');
   assert.ok(saved.includes('data-mechanic-signed="true"'));
   assert.ok(!saved.includes('mot-history-preview')&&!saved.includes('Front tyre worn'));
   assert.equal(parseHTML(saved).document.querySelector('.ssMotTable td').textContent,'');
  }
 }
});
