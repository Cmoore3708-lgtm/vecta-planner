import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parse} from '@babel/parser';
import gen from '@babel/generator';
import traverse from '@babel/traverse';
import {parseHTML} from 'linkedom';

const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const functions=new Map();
for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)){
  const ast=parse(match[1],{sourceType:'script'});
  (traverse.default||traverse)(ast,{FunctionDeclaration(path){
    if(['openInvoiceForJob','canCompleteFromInvoice','openInvoice','gatherInvoice','invoiceTotals','normaliseCurrentJobMileage','saveInvoiceBase','vectaSaveInvoiceRowConfirmed'].includes(path.node.id.name))functions.set(path.node.id.name,(gen.default||gen)(path.node).code);
  }});
}
const readyStart=html.indexOf("var readyButton=document.getElementById('markReady');");
assert.ok(readyStart>0);
const readyBindings=html.slice(readyStart,html.indexOf('var serviceButton=',readyStart));

function setup(){
  const {document}=parseHTML('<html><body><div id="jobModal" class="open"><button id="markReady">Ready to invoice</button><button id="createInvoiceFromJob">Create invoice</button><input id="job_status" value="work_complete"></div><div id="invoiceModal"></div></body></html>');
  const events=[],job={id:'job',status:'work_complete',customer_account:'Staff',customer_name:'Jane Smith',customer_phone:'07700123456',customer_email:'',registration:'AB12 CDE',vehicle:'Nissan Qashqai',amount_quoted:175};
  const c={document,console,window:{},j:job,id:job.id,app:{jobs:[job],invoices:[],settings:{nextInvoiceNumber:42}},
    alert:message=>events.push(['alert',message]),uid:()=> 'invoice',todayIso:()=> '2026-11-11',nextInvoiceNumberText:()=> 'VECTA-00042',
    savedInvoiceForJobId:()=>c.app.invoices[0],privatePricingItemsForJob:()=>[],invoiceLineWithMotVat:line=>line,invoiceDescriptionText:()=> 'Full service',invoiceJobTypeLabel:()=> 'Service',
    invoiceIsStaff:()=>true,invoiceMotTestLine:()=>false,jobVehicleDueData:()=>({}),knownRegistrationDetails:()=>({}),latestServiceMileage:()=>'',currentJobMileageUnknown:()=>false,confirmedJobMileage:()=> '12345',fleetInvoiceJobDate:()=> '2026-11-11',
    fleetNmukInvoiceChargesDraft:inv=>inv,fleetInvoiceCustomerProfile:()=>({}),invoiceSenderHtml:()=>'',vehicleTaxInvoiceHeading:()=>'',invoiceCustomerAccount:()=> 'STAFF',
    esc:value=>String(value??''),fieldInv:(label,key,value)=>'<input id="inv_'+key+'" value="'+String(value||'')+'">',invoicePlate:reg=>reg,niceDate:value=>value,
    staffInvoiceLineHtml:line=>'<tr><td>'+line.description+'</td></tr>',invoicePaymentMethodOptions:()=>'',bindInvoiceFields(){},calcInvoice(){},invoiceCustomerNotification:()=>({channel:'whatsapp'}),
    gatherJob:()=>({...job}),validatePrivatePricingForFinalStatus:()=>true,vectaCheckInvoiceActionAgainstCloud:async()=>true,
    saveJob:async()=>{events.push(['save-job']);job.status=document.getElementById('job_status').value;return true;},
    jobCompletionEvidence:()=>false,vectaJobIsDeletedForLists:()=>false,isVehicleTaxJob:()=>false,
    saveInvoiceAndComplete:async id=>{events.push(['save-complete',id]);return true;},
    saveInvoice:async id=>{events.push(['save-invoice',id]);return true;},saveInvoiceAndNotify:async id=>{events.push(['save-message',id]);return true;},
    closeModals:()=>document.querySelectorAll('.open').forEach(el=>el.classList.remove('open')),
    vectaSendReadyInvoice:async()=>events.push(['email']),vectaProgressRequest:async()=>events.push(['progress-request'])
  };
  vm.createContext(c);vm.runInContext([...functions.values()].join('\n')+'\n'+readyBindings,c);
  return {c,events,job,document};
}

for(const button of ['markReady','createInvoiceFromJob'])test(button+' opens an editable staff invoice without saving or emailing, even without an email address',async()=>{
  const {c,events,job,document}=setup();
  await document.getElementById(button).onclick();
  assert.equal(document.getElementById('invoiceModal').classList.contains('open'),true);
  assert.ok(document.getElementById('invoiceLines'));
  assert.deepEqual(events,button==='markReady'?[['save-job']]:[]);
  assert.equal(c.app.invoices.length,0);assert.equal(c.app.settings.nextInvoiceNumber,42);assert.notEqual(job.archived,true);assert.equal(job.status,'work_complete');
  await Promise.resolve();assert.ok(document.getElementById('saveInvoice'));
});

test('Save only saves; Save & Message is a separate explicit action',async()=>{
  const {c,events,document}=setup();c.openInvoiceForJob('job');
  assert.equal(document.getElementById('saveInvoice').textContent,'Save invoice only');
  await document.getElementById('saveInvoice').onclick();assert.deepEqual(events,[['save-invoice','invoice']]);
  events.length=0;await document.getElementById('completeInvoiceJob').onclick();assert.deepEqual(events,[['save-complete','invoice']]);
  events.length=0;await document.getElementById('notifyInvoiceCustomer').onclick();assert.deepEqual(events,[['save-message','invoice']]);
});

test('opening an existing staff invoice leaves it unchanged until a save action',()=>{
  const {c,events,document}=setup();const inv={id:'saved',job_id:'job',invoice_number:'VECTA-00041',mileage:'12345',mot_due:'2027-01-01',status:'saved',lines:[{description:'Full service',amount:175,vat_mode:'inc_vat'}]};
  c.app.invoices=[inv];const before=JSON.stringify(inv);c.openInvoice('saved');
  assert.equal(JSON.stringify(inv),before);assert.deepEqual(events,[]);assert.ok(document.getElementById('invoiceLines'));
});

test('a failed job save or stale cloud check does not open an invoice',async()=>{
  const {c,events,document}=setup();c.saveJob=async()=>false;
  await document.getElementById('markReady').onclick();assert.equal(document.getElementById('invoiceModal').classList.contains('open'),false);
  c.vectaCheckInvoiceActionAgainstCloud=async()=>false;
  await document.getElementById('createInvoiceFromJob').onclick();assert.equal(document.getElementById('invoiceModal').classList.contains('open'),false);assert.deepEqual(events,[]);
});

function mileageEdit(){
  const {c,events,job,document}=setup();
  c.confirmedJobMileage=()=>'';c.app.settings.vatRate=20;
  const saved={id:'saved',job_id:job.id,invoice_number:'VECTA-00041',updated_at:'2026-11-11T10:00:00Z',mileage:'',mot_due:'2027-01-01',invoice_date:'2026-11-11',status:'saved',subtotal:100,vat:20,total:120,lines:[{description:'Synthetic work',type:'Work',amount:120,vat_mode:'inc_vat'}]};
  let cloud=saved;
  c.app.invoices=[saved];
  Object.assign(c,{
    console:{error:()=>{}},invoicePaidDate:()=>'',invoicePaymentDateForChange:()=>'',setInvoicePaidDate:()=>{},
    staffInvoiceLineHtml:line=>'<tr><td><input data-line-desc value="'+line.description+'"></td></tr>',invoiceEditorLineValue:()=>({amount:120,vat_mode:'inc_vat'}),
    savedInvoiceForJobId:()=>null,VECTA_AUDIT_PREVIEW:false,navigator:{onLine:true},
    persistInvoicePaymentMethod:async()=>{},persistMainSettings:async()=>true,nextInvoiceSequence:()=>42,
    saveLocal(){},invoiceReturnAfterSave(){},vectaWithTimeout:p=>p,
    remoteClient:{from(name){assert.equal(name,'invoices');return {select(){return this},eq(){return this},single:async()=>({data:{...cloud}})};}},
    vectaProtectInvoiceSnapshot:async inv=>events.push(['protect',inv.mileage])
  });
  c.window.alert=c.alert;
  vm.runInContext(fs.readFileSync('public/js/vecta-invoice-save.js','utf8'),c);
  c.window.VectaInvoiceSave.edit=async(_client,inv)=>{events.push(['edit',inv.mileage]);cloud={...inv};return {...cloud};};
  c.saveInvoice=id=>c.saveInvoiceBase(id);
  c.openInvoice(saved.id);
  return {c,events,job,document,saved};
}

test('invoice mileage is editable from the invoice itself and saves/reopens without changing its identity, figures or linked job',async()=>{
  const {c,events,job,document,saved}=mileageEdit();
  const input=document.getElementById('inv_mileage'),before=JSON.stringify(job);
  assert.equal(input.type,'text');
  assert.equal(input.getAttribute('inputmode'),'numeric');
  assert.equal(document.querySelector('label[for="inv_mileage"]').textContent,'Mileage');
  assert.equal(input.value,'');
  input.value='54,321';
  assert.deepEqual(events,[]);
  assert.equal(await document.getElementById('saveInvoice').onclick(),true);
  assert.deepEqual(events,[['edit','54321'],['protect','54321']]);
  assert.equal(JSON.stringify(job),before);
  for(const field of ['id','job_id','invoice_number','invoice_date','subtotal','vat','total'])assert.equal(c.app.invoices[0][field],saved[field]);
  c.openInvoice(saved.id);
  assert.equal(document.getElementById('inv_mileage').value,'54321');
  assert.equal(saved.mileage,'');
});

test('invalid new mileage and a mismatched cloud readback keep the invoice open without reporting success',async()=>{
  const {c,events,document,saved}=mileageEdit();
  const input=document.getElementById('inv_mileage');
  input.value='-123';
  assert.equal(await document.getElementById('saveInvoice').onclick(),false);
  assert.deepEqual(events.map(e=>e[0]),['alert']);
  assert.equal(c.app.invoices[0],saved);
  input.value='54321';
  c.window.VectaInvoiceSave.edit=async(_client,inv)=>({...inv,mileage:''});
  assert.equal(await document.getElementById('saveInvoice').onclick(),false);
  assert.match(events.at(-1)[1],/did not confirm the invoice mileage/);
  assert.equal(document.getElementById('invoiceModal').classList.contains('open'),true);
  assert.equal(c.app.invoices[0],saved);
});

test('fleet monthly invoices keep the invisible mileage field and do not expose a vehicle mileage editor',()=>{
  const {c,document,saved}=mileageEdit();
  c.app.invoices[0]={...saved,fleet_month:'2026-11'};
  c.fleetInvoiceLineHtml=c.staffInvoiceLineHtml;
  c.openInvoice(saved.id);
  assert.equal(document.getElementById('inv_mileage').type,'hidden');
  assert.ok(document.querySelector('.fleetEomIdentityHidden'));
});

test('the Open Invoice action fetches only an existing linked invoice and never allows a new one',async()=>{
  const invoice={id:'saved',job_id:'job',invoice_number:'VECTA-00041',status:'saved'};
  const job={id:'job',status:'in_progress',visit_billing:'paid'};
  const events=[],calls=[],server={jobs:[job],invoices:[invoice]};
  const root={window:{},navigator:{onLine:true},console,alert:text=>events.push(['alert',text])};
  vm.runInNewContext(fs.readFileSync('public/js/vecta-invoice-rules.js','utf8'),root);
  const deps={openOnly:true,remoteClient:{from(table){return {select(){return this},eq(key,id){
    calls.push([table,key,id]);
    return table==='jobs'?{limit:async()=>({data:server.jobs})}:Promise.resolve({data:server.invoices});
  }}}},app:{invoices:[]},jobCompletionEvidence:()=>false,vectaInvoiceIsActive:root.window.VectaInvoiceRules.isActive,
    saveLocal:()=>events.push(['cache']),closeModals:()=>events.push(['close']),openInvoice:id=>events.push(['open',id])};
  assert.equal(await root.window.VectaInvoiceRules.checkJobInvoiceAction('job',false,deps),false);
  assert.deepEqual(events,[['cache'],['close'],['open','saved']]);
  assert.deepEqual(calls,[['jobs','id','job'],['invoices','job_id','job']]);
  assert.deepEqual(deps.app.invoices,[invoice]);
  assert.equal(job.status,'in_progress');
  events.length=0;server.invoices=[{...invoice,status:'void'},{...invoice,status:'draft'}];
  assert.equal(await root.window.VectaInvoiceRules.checkJobInvoiceAction('job',false,deps),false);
  assert.equal(events.length,1);
  assert.match(events[0][1],/saved invoice could not be found/);
});
