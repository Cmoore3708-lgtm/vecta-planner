import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const moduleSource=readFileSync('public/js/vecta-job-mot-advisories.js','utf8');
const index=readFileSync('index.html','utf8');
const job={id:'sample-job',registration:'AB12 CDE',booking_date:'2026-12-08'};
const taxed={registration:'ab12cde',taxLookupStatus:'available',taxStatus:'Taxed',taxDueDate:'2027-02-28'};
const sheetHtml=(id=job.id,reg=job.registration,kind='service')=>
 '<div class="servicePrint" data-sheet-type="'+kind+'" data-job-id="'+id+'"><div class="ssPlateReg">'+reg+'</div>'+
 '<span><input class="ssDueDateDisplay" value=""><input data-due-field="tax" type="date" value=""></span></div>';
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
for(const reopened of [false,true]){
 test((reopened?'reopened':'new')+' printService previews without waiting beyond its existing timeout, then fills tax from the same request',async()=>{
  const {window,document,control}=fixture(),request=deferred();
  document.getElementById('printSheet').innerHTML='';
  const code=index.slice(index.indexOf('async function printService('),index.indexOf('function vehicleTaxInvoiceTitle('));
  // Replace the presentation template only; use printService's actual lookup and preview control flow.
  const presentation=code.replace(/  var ops=inspection\?[\s\S]+?(?=  document.getElementById\('printSheet'\)\.innerHTML=html)/,'  var html=sheetHtml();\n');
  assert.notEqual(presentation,code);
  let calls=0,previews=0;
  const context={window,document,app:{jobs:[job]},sheetHtml,
   paperworkKindForJob:()=> 'service',normReg:r=>r.replace(/ /g,''),
   fetchDvsaVehicle:r=>{assert.equal(r,'AB12CDE');calls++;return request.promise},
   vectaWithTimeout:(pending,ms)=>{assert.equal(pending,request.promise);assert.equal(ms,2500);return Promise.reject(new Error('timeout'))},
   applyDvsaToJob:()=>{assert.fail('The original MOT wait has already timed out')},
   openLatestServiceSheet:async()=>{if(reopened){previews++;document.getElementById('printSheet').innerHTML=sheetHtml()}return reopened;},
   openServicePreview:async()=>{previews++;},
   serviceSheetDueData:()=>({taxDue:''}),
   saveLocal:()=>{assert.fail('Preview must not persist')},console:{warn(){}},
  };
  vm.runInNewContext(presentation,context);await context.printService(job.id);
  assert.equal(previews,1);
  assert.equal(control().value,'');
  request.resolve(taxed);await tick();
  assert.equal(control().value,'2027-02-28');
  assert.equal(calls,1);
  assert.equal(job.tax_due,undefined);
 });
}
