import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {setTimeout as delay} from 'node:timers/promises';
const helpers=fs.readFileSync('public/js/vecta-ev-service.js','utf8');
const haynes=fs.readFileSync('public/js/haynes-service-sheet.js','utf8');
const shell=fs.readFileSync('index.html','utf8');
const allGreen=shell.slice(shell.indexOf('function tickAllServiceGreen(){'),shell.indexOf('function toggleServiceCheck(',shell.indexOf('function tickAllServiceGreen(){')));
const core=['Interim service','Air filter','Pollen filter'];
const optional=['Fuel filter','Spark plugs'];
const routine=['Brake fluid check','Coolant level / antifreeze','Power steering fluid','Screenwash level','Battery condition','Tyre pressures set'];
const rows=[...core,...optional,...routine].map(label=>'<tr><td>'+label+'</td><td class="ssDone"><span class="ssCheck" role="checkbox"></span></td></tr>').join('');
const job={job_type:'MOT || Full Service',fuel_type:'Diesel'};
const initial='<div class="servicePrint" data-sheet-type="service"><div class="ssHeader"></div><div class="ssDocumentTitle">Service Sheet</div><div class="ssInfo"><div></div><div><span class="ssMileageEntry">50000</span></div><div></div></div><div class="ssSection"><div class="ssFluidsHorizontal"><div class="ssFluidInline"><b>Oil Specification</b><div class="ssField"></div></div><div class="ssFluidInline"><b>Quantity</b><div class="ssField"></div></div></div></div><table class="ssOps"><tr><th>Item</th><th>Completed</th></tr>'+rows+'</table><div class="ssRoadChecks"><div><span class="ssTickBox selected"></span></div></div></div>';
const registration='ZZ00ZZ';
function fixture(html=initial){
 const {document,window}=parseHTML('<div id="printSheet">'+html+'</div>');
 const context={window,document,URLSearchParams,setTimeout:(fn,ms)=>setTimeout(fn,Math.min(ms,10)),clearTimeout,updateServiceHealthScore:()=>{},persistServiceSheetDraft:()=>{}};
 const requests=[];
 context.fetch=async(url)=>{
  if(url==='/api/supabase-config')return {json:async()=>({haynesServiceTest:true})};
  const params=new URL(url,'https://fixture.invalid').searchParams;
  const mileage=Number(params.get('mileage'));requests.push(mileage);
  const parts=mileage<60000?['Oil filter','Air filter','Fuel filter','Brake fluid']:['Oil filter','Spark plugs','Coolant'];
  return {json:async()=>({status:'MATCHED',result:{kind:'service',menuFlow:'guided',vehicle:{registration},mileage,period:'mp_1',conditions:'Normal',periods:[{id:'mp_1',label:'Example'}],parts,additional:[],oil:[]}})};
 };
 vm.runInNewContext(helpers+'\n'+allGreen+'\n'+haynes,context);
 const sheet=document.querySelector('.servicePrint');
 const parts=()=>[...sheet.querySelectorAll('.ssOps td:first-child')];
 const row=name=>parts().find(cell=>cell.textContent.trim()===name)?.parentElement;
 const required=name=>row(name).querySelector('.ssHaynesRequiredCheck').classList.contains('selected');
 const attended=name=>row(name).querySelector('.ssDone .ssCheck').classList.contains('selected');
 return {...context,sheet,requests,row,required,attended};
}
function snapshot(ui,flags){
 const first=ui.row('Interim service')?'Interim service':'Oil & filter change';
 for(const name of [first,'Air filter','Pollen filter',...flags])assert.equal(ui.required(name),true,name+' is a replacement');
 for(const name of [...optional,...routine].filter(name=>!flags.includes(name)))assert.equal(ui.required(name),false,name+' must be unmarked in Required');
 for(const name of routine)assert.equal(ui.row(name).dataset.bookedRequired,'true',name+' still counts towards completion');
}
async function waitUntil(fn){
 for(let i=0;i<100;i++){if(fn())return;await delay(10);}
 throw Error('The synthetic schedule did not update in time');
}
test('Full routine checks never appear automatically Required, but the existing completion rule and All Green remain unchanged',async()=>{
 const ui=fixture();
 ui.prepareBookedPaperwork(ui.sheet,job);
 snapshot(ui,[]);
 assert.equal(ui.paperworkFilled(ui.sheet),false);
 ui.tickAllServiceGreen();
 assert.equal(ui.paperworkFilled(ui.sheet),true);
 for(const name of routine)assert.equal(ui.attended(name),true);
 snapshot(ui,[]);
 await ui.window.initHaynesServiceSheet(ui.sheet,registration,'service');
 await waitUntil(()=>ui.required('Fuel filter'));
 snapshot(ui,['Fuel filter']);
 // A saved sheet restores the supplier schedule without erasing mechanic checks.
 const saved=fixture(ui.sheet.outerHTML);
 saved.prepareBookedPaperwork(saved.sheet,job);
 await saved.window.initHaynesServiceSheet(saved.sheet,registration,'service');
 snapshot(saved,['Fuel filter']);
 for(const name of routine)assert.equal(saved.attended(name),true);
 const field=saved.sheet.querySelector('.ssMileageEntry');
 field.textContent='66000';field.dispatchEvent(new saved.window.Event('input',{bubbles:true}));
 snapshot(saved,[]);
 await waitUntil(()=>saved.sheet.querySelector('.ssHaynesParts')?.textContent.includes('Spark plugs'));
 snapshot(saved,[]);
 for(const name of routine)assert.equal(saved.attended(name),true);
});
test('only booked filters are marked Required, even if a non-filter item is explicitly booked',()=>{
 const ui=fixture();
 ui.prepareBookedPaperwork(ui.sheet,{...job,work_required:'Replace brake fluid.\nTop up coolant if required.\nReplace fuel filter.'});
 snapshot(ui,['Fuel filter']);
});

test('the saved booking’s exact replace choice counts but check-first and negative instructions do not',()=>{
 const confirmed=fixture();
 confirmed.prepareBookedPaperwork(confirmed.sheet,{...job,work_required:'Optional service item — Fuel filter\nCustomer requests replacement.\nEstimated additional cost: £45.00 including fitting and VAT.\nSpark plugs: Yes please, change them.'});
 snapshot(confirmed,['Fuel filter']);
 const conditional=fixture();
 conditional.prepareBookedPaperwork(conditional.sheet,{...job,work_required:'Optional service item — Fuel filter\nCheck the manufacturer’s guidance; replace if due.\nDo not replace spark plugs.'});
 snapshot(conditional,[]);
});


test('an older Full booking with a generic scalar type has the Full template and filter-only defaults',()=>{
 const ui=fixture();
 const booking={job_type:'Service',job_types:['Full Service','MOT'],work_required:'Oil and filter change'};
 assert.equal(ui.bookedServiceSheetVariant(booking),'full');
 ui.prepareBookedPaperwork(ui.sheet,booking);
 assert.ok(ui.sheet.classList.contains('ssFullLayout'));
 snapshot(ui,[]);
 assert.equal(ui.paperworkFilled(ui.sheet),false);
 for(const name of routine)assert.equal(ui.attended(name),false);
});

test('an incorrectly generated Interim checklist for a Full booking gains its filter rows without replacing recorded checks',()=>{
 const ui=fixture();
 for(const name of ['Air filter','Pollen filter','Fuel filter','Spark plugs'])ui.row(name).remove();
 const brake=ui.row('Brake fluid check').querySelector('.ssDone .ssCheck');
 brake.classList.add('selected');ui.sheet.classList.add('interimServicePrint');
 const booking={job_type:'Full Service',work_required:'Oil and filter change'};
 ui.prepareBookedPaperwork(ui.sheet,booking);
 assert.ok(ui.sheet.classList.contains('ssFullLayout'));
 assert.ok(!ui.sheet.classList.contains('interimServicePrint'));
 snapshot(ui,[]);
 assert.equal(ui.row('Brake fluid check').querySelector('.ssDone .ssCheck'),brake);
 assert.ok(ui.attended('Brake fluid check'));
});


test('the fresh builder and saved sheet share booked type, never infer it from work notes',()=>{
 const ctx=fixture();
 const statement=shell.match(/^  var interimService=kind==='service'.*$/m)?.[0];
 assert.ok(statement);
 const buildInterim=(j)=>vm.runInNewContext(statement+' interimService;',{
  bookedServiceSheetVariant:ctx.bookedServiceSheetVariant,kind:'service',j
 });
 const full={job_type:'Full Service',work_required:'Oil and filter change'};
 const structured={job_type:'Service',job_types:['Full Service','MOT']};
 const interim={job_type:'MOT || Oil & Filter Change'};
 const unknown={job_type:'Service',work_required:'Check brakes and change oil and filter'};
 assert.equal(buildInterim(full),false);
 assert.equal(buildInterim(structured),false);
 assert.equal(buildInterim(interim),true);
 assert.equal(ctx.serviceSheetVariant(unknown,ctx.sheet),'');
 ctx.sheet.dataset.serviceVariant='interim';
 assert.equal(ctx.serviceSheetVariant(unknown,ctx.sheet),'interim');
 assert.equal(ctx.serviceSheetVariant(full,ctx.sheet),'full','the actual booked type overrides a stale draft choice');
});
