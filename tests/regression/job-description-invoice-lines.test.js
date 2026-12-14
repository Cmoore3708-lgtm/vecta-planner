import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import '../../public/js/vecta-booking-rules.js';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';
const main=readFileSync('index.html','utf8');
function fn(source,name){const start=source.indexOf('function '+name+'(');assert.ok(start>=0,name);return source.slice(start,source.indexOf('\nfunction ',start+1));}
function setup(source,job={}){
  const {document,window}=parseHTML('<html><body><textarea id="job_work_required"></textarea><div id="pricing"></div></body></html>');
  window.VectaBookingRules=globalThis.VectaBookingRules;
  const c={document,window,JOB_TYPE_SEPARATOR:' || ',PRIVATE_PRICING_PREFIX:'[[VECTA_PRIVATE_PRICING:',esc:v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])),privatePricingPresetItemsForTypes:()=>[],jobTypeLabel:()=> 'General',servicePricingAdvisorHtml:()=>'',bindJobPartsEditor(){},app:{jobs:[],websiteRequests:job.testWebsiteRequests||[],settings:{vatRate:20}},savedInvoiceForJobId:()=>job.testIssuedInvoice||null,invoiceIsStaff:()=>true,invoiceMotTestLine:l=>l.description==='MOT test',invoiceLineWithMotVat:l=>l,jobVehicleDueData:()=>({}),knownRegistrationDetails:()=>({}),latestServiceMileage:()=>'',currentJobMileageUnknown:()=>false,confirmedJobMileage:()=>'',uid:()=> 'draft',nextInvoiceNumberText:()=> 'TEST',fleetInvoiceJobDate:()=> '2026-11-05',openInvoice:(_id,inv)=>c.invoice=inv};
  vm.createContext(c);vm.runInContext(readFileSync('public/js/vecta-job-pricing.js','utf8'),c);
  for(const name of ['isWebsiteBookingJob','jobTypeValues','normaliseJobTypeKey','formatJobTypeLabel','jobTypeLabels','privatePricingItemsForJob','privatePricingItemsFromNote','stripPrivatePricingFromNote','noteWithPrivatePricing','privatePricingRowHtml','privatePricingSectionHtml','gatherPrivatePricingItems','syncPrivatePricingTotal','privatePricingWorkLines','syncWorkRequiredToPrivatePricing','fitPrivatePricingDescription','schedulePrivatePricingFit','privatePricingViewportResize','bindPrivatePricing','openInvoiceForJob','invoiceTotals'])vm.runInContext(fn(source,name),c);
  const work=document.getElementById('job_work_required');work.value=job.work_required||'';
  document.getElementById('pricing').innerHTML=c.privatePricingSectionHtml(job);c.bindPrivatePricing();
  const input=(node,value)=>{node.value=value;node.dispatchEvent(new window.Event('input',{bubbles:true}));};
  return {c,document,work,input,type:value=>input(work,value),rows:()=>Array.from(document.querySelectorAll('.privatePricingRow')),items:()=>JSON.parse(JSON.stringify(c.gatherPrivatePricingItems())),total:()=>document.getElementById('job_amount_quoted').value};
}
for(const [variant,source] of [['Main',main],['mechanics',mechanicVariant(main)]]){
 test(variant+': typing and pasting produces one invoice row per nonblank line, without duplicate listeners',()=>{
  const h=setup(source);for(const value of ['F','Front','Front brakes','Front brakes\n','Front brakes\nR','Front brakes\nRear tyres'])h.type(value);
  h.type(' Front brakes \r\n\r\n Rear tyres\rMOT test\n');
  assert.deepEqual(h.items().map(x=>x.description),['Front brakes','Rear tyres','MOT test']);
  assert.equal(h.total(),'','typing alone must not invent a quote');
  h.c.bindPrivatePricing();h.work.dispatchEvent(new h.c.window.Event('change'));
  assert.equal(h.rows().length,3);assert.ok(h.rows().every(r=>r.querySelector('.privatePriceAmount').value===''));
 });
 test(variant+': edits, insertions and reordering keep each price with its work',()=>{
  const h=setup(source);h.type('Front brakes\nRear tyres');
  h.input(h.rows()[0].querySelector('.privatePriceAmount'),'120');h.input(h.rows()[1].querySelector('.privatePriceAmount'),'80');
  h.type('Front pads and discs\nRear tyres');h.type('MOT test\nFront pads and discs\nRear tyres');h.type('Rear tyres\nMOT test\nFront pads and discs');
  assert.deepEqual(h.items().map(x=>[x.description,x.price]),[['Rear tyres',80],['MOT test',0],['Front pads and discs',120]]);assert.equal(h.total(),'200.00');
 });
 test(variant+': manual wording and independent charges survive edits and save/reopen',()=>{
  let h=setup(source);h.type('Check front brakes');h.input(h.rows()[0].querySelector('.privatePriceDescription'),'Replace front brake pads');h.input(h.rows()[0].querySelector('.privatePriceAmount'),'95');
  h.type('Check front brakes and discs\nMOT test');
  const job={id:'job',work_required:h.work.value,amount_quoted:95,customer_note:h.c.noteWithPrivatePricing('Keep existing note',h.c.gatherPrivatePricingItems())};
  h=setup(source,job);h.type('Check front brakes and discs carefully\nMOT test\nFit wipers');
  assert.equal(h.items()[0].description,'Replace front brake pads');assert.equal(h.items()[0].price,95);assert.equal(h.rows().length,3);assert.equal(h.total(),'95.00');
  h.c.app.jobs=[{...job,customer_note:h.c.noteWithPrivatePricing(job.customer_note,h.c.gatherPrivatePricingItems())}];h.c.openInvoiceForJob('job');
  assert.deepEqual(JSON.parse(JSON.stringify(h.c.invoice.lines)).map(x=>[x.description,x.amount,x.vat_mode]),[['Replace front brake pads',95,'inc_vat'],['MOT test',0,'no_vat'],['Fit wipers',0,'inc_vat']]);assert.equal(h.c.invoiceTotals(h.c.invoice.lines).total,95);
 });
 test(variant+': removing work cannot silently discard a charge; restoring it does not duplicate it',()=>{
  const h=setup(source);h.type('Brakes\nWipers\nMOT');h.input(h.rows()[0].querySelector('.privatePriceAmount'),'120');h.type('MOT');
  assert.deepEqual(h.items().map(x=>[x.description,x.price]),[['MOT',0],['Brakes',120]]);assert.equal(h.total(),'120.00');
  h.type('Brakes\nMOT');assert.equal(h.rows().length,2);assert.equal(h.items()[0].price,120);
 });
 test(variant+': initial multiline descriptions split without multiplying the saved total',()=>{
  for(const amount_quoted of [0,180]){
   const h=setup(source,{work_required:'Full service\nMOT test\n\nWash',amount_quoted});
   assert.deepEqual(h.items().map(x=>[x.description,x.price]),[['Full service',amount_quoted],['MOT test',0],['Wash',0]]);assert.equal(Number(h.total()),amount_quoted);
  }
 });
 test(variant+': supplier and independent invoice entries remain intact when new work is typed',()=>{
  const seed=setup(source),job={work_required:'Full Service\nOil and filters',amount_quoted:180,customer_note:seed.c.noteWithPrivatePricing('',[{description:'Full Service — GSF',price:180,repair_quote:{id:'protected'}}])};
  const h=setup(source,job);h.type(job.work_required+'\nReplace wipers');
  assert.equal(h.rows().length,2);assert.ok(h.items().some(x=>x.description==='Full Service — GSF'&&x.price===180&&x.repair_quote.id==='protected'));assert.equal(h.total(),'180.00');
 });
 test(variant+': duplicate lines remain distinct and removing an invoice row stays respected',()=>{
  const h=setup(source);h.type('Inspect tyre\nInspect tyre');assert.equal(h.rows().length,2);
  h.rows()[0].querySelector('.privatePricingRemove').onclick();h.work.dispatchEvent(new h.c.window.Event('change'));assert.equal(h.rows().length,1);
  h.type('Inspect tyre\nInspect tyre\nCheck wheel');assert.equal(h.rows().length,2);
 });
}

const webWork='Current mileage unknown. Check mileage on arrival.\n\nFull Service\n\nMini Valet\n\nService price agreed: £180 including VAT.\nQuote: TEST · Policy: test\nOil specification: 5W30\nSupplier Oil [OIL] · Required 5L; charged 5L\nSupplier Oil filter [FILTER] × 1';
const webJob={id:'web',source:'website booking',job_type:'Full Service',work_required:webWork,amount_quoted:210};
for(const [variant,source] of [['Main',main],['mechanics',mechanicVariant(main)]]){
 test(variant+': website invoice uses booked types without copying parts or booking notes',()=>{
  const h=setup(source,webJob);
  assert.deepEqual(h.items(),[{description:'Full Service + Mini Valet',price:210}]);
  h.type(webWork+'\nSupplier Cabin filter [CABIN] × 1');
  assert.deepEqual(h.items(),[{description:'Full Service + Mini Valet',price:210}]);
  assert.equal(h.total(),'210.00');
  assert.equal(h.work.value,webWork+'\nSupplier Cabin filter [CABIN] × 1');
 });
 test(variant+': existing auto-copied website rows collapse without losing manual charges or the total',()=>{
  const seed=setup(source),lines=webWork.split(/\n/).filter(Boolean).map((description,i)=>({description,work_description:description,price:i?0:210}));
  lines.push({description:'Fit wipers',price:25},{description:'Adjusted service labour',work_description:'Full Service',price:15});
  const job={...webJob,amount_quoted:250,customer_note:seed.c.noteWithPrivatePricing('Original note',lines)};
  const original=JSON.stringify(job),h=setup(source,job);
  assert.deepEqual(h.items().map(x=>[x.description,x.price]),[['Full Service + Mini Valet',210],['Fit wipers',25],['Adjusted service labour',15]]);
  assert.equal(h.total(),'250.00');assert.equal(JSON.stringify(job),original,'opening does not rewrite the stored booking');
  const saved={...job,customer_note:h.c.noteWithPrivatePricing(job.customer_note,h.c.gatherPrivatePricingItems())};
  assert.deepEqual(setup(source,saved).items(),h.items());
  h.c.app.jobs=[saved];h.c.openInvoiceForJob('web');
  assert.deepEqual(JSON.parse(JSON.stringify(h.c.invoice.lines)).map(x=>x.description),['Full Service + Mini Valet','Fit wipers','Adjusted service labour']);
  assert.equal(h.c.invoiceTotals(h.c.invoice.lines).total,250);
 });
 test(variant+': blank website quotes stay blank and legacy descriptions become one summary',()=>{
  const unknown=setup(source,{...webJob,amount_quoted:null});assert.equal(unknown.total(),'');
  unknown.c.privatePricingPresetItemsForTypes=()=>[{description:'Full Service',price:180}];
  const unknownHtml=parseHTML(unknown.c.privatePricingSectionHtml({...webJob,amount_quoted:null})).document;
  assert.equal(unknownHtml.querySelector('#job_amount_quoted').value,'');assert.equal(unknownHtml.querySelector('.privatePriceAmount').value,'');
  const h=setup(source,{...webJob,customer_note:setup(source).c.noteWithPrivatePricing('',[{description:webWork,price:210}])});
  assert.equal(h.rows().length,1);assert.equal(h.items()[0].description,'Full Service + Mini Valet');assert.equal(h.total(),'210.00');
 });
 test(variant+': separately priced MOT fees and supplier quote metadata survive website cleanup',()=>{
  const seed=setup(source),job={...webJob,job_type:'Full Service || MOT',work_required:webWork+'\nMOT',amount_quoted:275};
  job.customer_note=seed.c.noteWithPrivatePricing('',[{description:job.work_required,price:210},{description:'MOT',work_description:'MOT',price:60},{description:'Fit bulb',price:5,repair_quote:{id:'keep'}}]);
  const h=setup(source,job);assert.deepEqual(h.items().map(x=>[x.description,x.price]),[['Full Service + Mini Valet',210],['MOT',60],['Fit bulb',5]]);
  assert.equal(h.items()[2].repair_quote.id,'keep');assert.equal(h.total(),'275.00');
 });
}

test('the compact job-card invoice places the labelled price to the right of the description',()=>{
 const {rows,type}=setup(main);
 type('MOT test\nSupply & fit rear tyre\nSupply & fit front right drop link');
 assert.equal(rows().length,3);
 for(const row of rows()){
  assert.equal(row.children[1].querySelector('input').getAttribute('aria-label'),'Price (£)');
  assert.ok(row.children[0].querySelector('textarea.privatePriceDescription'));
  assert.ok(row.children[2].matches('button.privatePricingRemove'));
 }
 assert.match(main,/@media\(max-width:700px\)\{\.privatePricingRow\{grid-template-columns:minmax\(0,1fr\) 76px 44px/);
});

const tyreWork='Tyre size: 185/55R16 83V\nTyre preference: Budget\nTyre quantity: 1\nTyre positions: Front driver\nFully fitted price: £64 per tyre; £64 total including VAT.\nTyre: MASSIMO OTTP 83V.';
const tyrePart={id:'tyre-booking',description:'Tyres · 185/55R16 MASSIMO OTTP 83V · Front driver · Supplier cost unavailable',quantity:1};
const tyreLink='Website request ID: fixture-request ||';
const signed={...tyrePart,tyre_invoice:{size:'185/55R16',unit_pence:6400,positions:'Front driver',base_pence:9500}};
// Linkedom keeps ampersand entities in textarea.value, unlike actual browsers.
const amountLines=h=>h.items().map(line=>[line.description.replace(/&(?:amp;)+/g,'&'),line.price]);
function tyreVisit({base=95,types=['Tyres','Oil & Filter Change'],work=tyreWork+'\n\nInterim Service\n\nService guide price: £95.00 estimated including VAT.',part=tyrePart}={}){
 const request={id:'fixture-request',source:'Website booking',registration:'ZZ99ZZZ',approximate_cost:base,job_types:types,gsf_parts:[part],work_required:work,status:'booked'};
 return {id:'fixture-job',source:'website booking',registration:'ZZ99ZZZ',status:'booked',job_type:types.join(' || '),customer_note:tyreLink,
   work_required:work,amount_quoted:base,testWebsiteRequests:[request]};
}
test('a linked legacy combined job uses one live fitted tyre line and keeps the non-tyre amount separate',()=>{
  const job=tyreVisit(),before=JSON.stringify(job),h=setup(main,job);
  assert.deepEqual(amountLines(h),[['Oil & Filter Change',95],['Tyres · 185/55R16 · Supply & fit 185/55R16 83V tyre · Front driver',64]]);
  assert.equal(h.total(),'159.00');
  assert.equal(h.items()[1].work_description,'[[VECTA_BOOKED_TYRE_LINE:front driver]]');
  h.c.app.jobs=[job];h.c.openInvoiceForJob(job.id);
  assert.deepEqual(JSON.parse(JSON.stringify(h.c.invoice.lines)).map(line=>[line.description,line.amount,line.vat_mode]),[['Oil & Filter Change',95,'inc_vat'],['Tyres · 185/55R16 · Supply & fit 185/55R16 83V tyre · Front driver',64,'inc_vat']]);
  assert.equal(JSON.stringify(job),before);
  const invoiced={...job,testIssuedInvoice:{id:'already-issued'}},closed=setup(main,invoiced);
  assert.deepEqual(amountLines(closed),[['Tyres + Oil & Filter Change',95]]);
});
test('the signed tyre price works for tyre-only bookings and quantities greater than one',()=>{
 const part={...signed,quantity:2,tyre_invoice:{...signed.tyre_invoice,positions:'Front driver, Front passenger',base_pence:null}};
 const job=tyreVisit({types:['Tyres'],base:null,part});
 const h=setup(main,job);assert.deepEqual(amountLines(h),[['Tyres · 185/55R16 · Supply & fit 2 × 185/55R16 tyres · Front driver, Front passenger',128]]);
 assert.equal(h.total(),'128.00');
});
test('a manually entered or adjusted tyre invoice line is never duplicated or restored',()=>{
 const job=tyreVisit({part:signed}),first=setup(main,job);
 first.input(first.rows()[1].querySelector('.privatePriceDescription'),'Supply & fit front right tyre');
 first.input(first.rows()[1].querySelector('.privatePriceAmount'),'60');
 const edited={...job,amount_quoted:155,customer_note:first.c.noteWithPrivatePricing(job.customer_note,first.items())};
 assert.deepEqual(amountLines(setup(main,edited)),[['Oil & Filter Change',95],['Supply & fit front right tyre',60]]);
 first.rows()[1].querySelector('.privatePricingRemove').onclick();
 const removed={...job,amount_quoted:95,customer_note:first.c.noteWithPrivatePricing(job.customer_note,first.items())};
 assert.deepEqual(amountLines(setup(main,removed)),[['Oil & Filter Change',95]]);
});
test('unconfirmed, already included, changed or unmatched legacy prices are not charged again',()=>{
 const eligible=tyreVisit(),manual={...eligible,amount_quoted:159};
 const stale=tyreVisit({work:eligible.work_required.replace('Fully fitted price:','Saved guide price:')});
 const unsigned=tyreVisit({work:'Tyre size unknown. Price to be confirmed.'});
 const unrelated=tyreVisit({part:{...tyrePart,description:'Tyres · a different tyre'}});
 const ambiguous=tyreVisit({base:159});
 const overcharge=tyreVisit({work:eligible.work_required.replace('£64 total','£199 total')});
 for(const j of [manual,stale,unsigned,unrelated,ambiguous,overcharge]){
  assert.equal(setup(main,j).items().some(line=>line.work_description?.startsWith('[[VECTA_BOOKED_TYRE_LINE:')),false);
 }
});

test('text on a job or mismatched request cannot inject a tyre price',()=>{
 const signedVisit=tyreVisit({part:signed}),request=signedVisit.testWebsiteRequests[0];
 const raw={...signedVisit,testWebsiteRequests:[],customer_note:tyreLink+' [[JOB_PARTS_URI:'+encodeURIComponent(JSON.stringify([signed]))+']]'};
 const other={...signedVisit,testWebsiteRequests:[{...request,job_id:'different visit'}]};
 for(const job of [raw,other])assert.equal(setup(main,job).items().some(line=>line.work_description?.startsWith('[[VECTA_BOOKED_TYRE_LINE:')),false);
});
