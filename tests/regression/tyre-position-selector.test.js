import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML,DOMParser} from 'linkedom';
const booking=fs.readFileSync('website/booking/index.html','utf8');
const helper=fs.readFileSync('public/js/vecta-tyre-positions.js','utf8');
function setup(){
 const {document}=parseHTML('<html><body><main></main></body></html>');
 const form={job_types:['Tyres'],tyre_size:'205/55R16',tyre_quantity:1,tyre_prices_checked:true,tyre_choice:'Budget',tyre_brand:'FALKEN',nevos_vehicle:'no'};
 const calls=[],root={document,DOMParser,state:{form},haynesState:{vehicle:null},renderActions(){},esc:String,Intl,Date};root.window=root;
 const context=vm.createContext(root);
 vm.runInContext(fs.readFileSync('public/js/vecta-tyre-booking.js','utf8'),context);
 root.VectaTyreBooking.createController=()=>({update:(...args)=>calls.push(args)});
 vm.runInContext(helper,context);
 vm.runInContext(booking.slice(booking.indexOf('let tyreGuideState='),booking.indexOf('function pricingHtml(')),context);
 document.querySelector('main').innerHTML=context.tyreOptionsHtml();context.bindTyreCards();
 return {context,root,document,form,calls};
}
test('wheel positions control exact stock quantity, selected total and workshop instructions',()=>{
 const {context,document,form,calls}=setup();
 assert.equal(form.tyre_quantity,0);assert.equal(document.querySelectorAll('#tyrePositions .tp-controls button').length,4);
 assert.equal(document.getElementById('tyreCards').nextElementSibling.id,'tyrePositions');
 document.querySelector('[data-tyre-position="Front passenger"]').click();
 document.querySelector('[data-tyre-position="Rear driver"]').click();
 assert.equal(form.tyre_quantity,2);assert.deepEqual(calls.at(-1),['205/55R16',2]);
 const option={category:'budget',available:true,brand:'FALKEN',model:'TEST',unitPence:8500,totalPence:17000};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result:{size:form.tyre_size,quantity:2,checkedAt:new Date().toISOString(),options:[{...option,choices:[option]}]}})+';refreshTyrePanel()',context);
 assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,/2 tyres: £170/);
 assert.match(context.tyreBookingDescription(),/Tyre positions: Front passenger, Rear driver/);
 document.querySelector('[data-tyre-position="Front passenger"]').click();assert.equal(form.tyre_quantity,1);assert.equal(context.selectedTyreGuide(),null,'quantity change must clear stale prices');
 document.querySelector('[data-tyre-position="Rear driver"]').click();assert.equal(form.tyre_quantity,0);assert.equal(context.selectedTyreGuide(),null);assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,/0 tyres: £0/);
});
test('the fitted total emphasises the amount separately from quantity, unit price and unpriced cards',()=>{
 const {context,document,form}=setup();
 for(const wheel of [...document.querySelectorAll('#tyrePositions .tp-controls button')].slice(0,3))wheel.click();
 assert.equal(form.tyre_quantity,3);
 const option={category:'budget',available:true,brand:'FALKEN',model:'TEST',unitPence:5900,totalPence:17700};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result:{size:form.tyre_size,quantity:3,checkedAt:new Date().toISOString(),options:[{...option,choices:[option]}]}})+';refreshTyrePanel()',context);
 const selected=document.querySelector('.tyre-guide-card.selected'),total=selected.querySelector('.tyre-guide-total');
 assert.equal(total.getAttribute('aria-live'),'polite');
 assert.equal(total.textContent,'3 tyres: £177');
 assert.equal(total.querySelector('strong.tyre-guide-amount').textContent,'£177');
 assert.equal(selected.querySelector('.tyre-guide-price').textContent,'£59');
 for(const card of document.querySelectorAll('.tyre-guide-card:not(.selected)')){
  assert.equal(card.querySelector('.tyre-guide-total').textContent,'£TBC');
  assert.equal(card.querySelector('.tyre-guide-amount'),null);
 }
});
test('aligned drawings show four working wheel targets and brand logos; unknown artwork keeps labelled controls',()=>{
 const {context,document,form}=setup();const api=context.VectaTyrePositions;
 const vehicle={imageUrl:'https://www.haynespro-assets.com/workshop/images/319004664.svgz',make:'Nissan',model:'Juke'};
 document.querySelector('main').innerHTML=api.html(form,vehicle);
 const img=document.querySelector('[data-tyre-car]');img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="8 0 282 205"/>');img.dataset.vehicleReady='1';
 let changes=0;api.mount(form,()=>changes++);
 assert.equal(document.querySelectorAll('.tp-wheel').length,4);assert.equal(document.querySelectorAll('.tp-controls button').length,4);
 document.querySelector('.tp-far').click();assert.equal(changes,1);assert.equal(form.tyre_quantity,1);
 const tapped=document.querySelector('.tp-far');
 api.mount(form,()=>changes++);assert.equal(document.querySelector('.tp-far'),tapped,'wheel taps must retain the focused button');assert.equal(document.querySelector('.tp-far').getAttribute('aria-pressed'),'true');assert.match(document.querySelector('.tp-far .tp-brand').textContent||document.querySelector('.tp-far .tp-brand img').alt,/FALKEN/);
 assert.ok(document.querySelector('.tp-car-detail').style.maskImage.includes('radial-gradient'));
 vehicle.imageUrl=vehicle.imageUrl.replace('319004664','999999');document.querySelector('main').innerHTML=api.html(form,vehicle);api.mount(form,()=>changes++);assert.equal(document.querySelectorAll('.tp-wheel').length,0);assert.equal(document.querySelectorAll('.tp-controls button').length,4);
});
test('position module and styling are mirrored in both deployed websites',()=>{
 for(const name of ['js/vecta-tyre-positions.js','js/vecta-tyre-positions.css'])assert.deepEqual(fs.readFileSync('public/'+name),fs.readFileSync('website/'+name));
 assert.match(booking,/tyre_positions.length>0/);
 const css=fs.readFileSync('public/js/vecta-tyre-positions.css','utf8');assert.match(css,/\.tyre-position-picker \.tyre-quantity\{display:none\}/);
});
test('repeated selection updates reuse decoded artwork and keep every wheel interactive',()=>{
 const {context,root,document,form}=setup(),api=context.VectaTyrePositions;
 document.querySelector('main').innerHTML=api.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/319106279.svgz'});
 const img=document.querySelector('[data-tyre-car]');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 45 265 155"/>');img.dataset.vehicleReady='1';
 let parses=0,changes=0;root.DOMParser=class extends DOMParser{parseFromString(...args){parses++;return super.parseFromString(...args);}};
 api.mount(form,()=>changes++);
 const wheel=document.querySelector('.tp-wheel');
 for(let i=0;i<100;i++){wheel.click();api.mount(form,()=>changes++);}
 assert.equal(parses,1);assert.equal(changes,100);assert.equal(form.tyre_quantity,0);
 assert.equal(document.querySelector('.tp-wheel'),wheel);
});
test('the current Qashqai J12 artwork has four aligned, selectable tyre targets',()=>{
 const {context,document,form}=setup(),api=context.VectaTyrePositions;
 document.querySelector('main').innerHTML=api.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/319106279.svgz',make:'Nissan',model:'Qashqai J12'});
 const img=document.querySelector('[data-tyre-car]');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 45 265 155"/>');img.dataset.vehicleReady='1';
 let changes=0;api.mount(form,()=>changes++);
 assert.equal(document.querySelectorAll('.tp-wheel').length,4);
 assert.equal(document.querySelectorAll('.tp-far').length,2);
 const rear=document.querySelector('.tp-far[data-tyre-position="Rear driver"]');
 assert.ok(parseFloat(rear.style.top)>50,'the far rear target sits in the lower body, not near the windows');
 rear.click();assert.equal(changes,1);assert.deepEqual([...form.tyre_positions],['Rear driver']);assert.equal(form.tyre_quantity,1);
 api.mount(form,()=>changes++);assert.equal(document.querySelector('.tp-wheel[data-tyre-position="Rear driver"]').getAttribute('aria-pressed'),'true');
});
test('an unfamiliar drawing stays visible and each labelled control saves the exact tyre',()=>{
 const {context,document,form}=setup(),api=context.VectaTyrePositions;
 document.querySelector('main').innerHTML=api.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/999999.svgz'});
 const img=document.querySelector('[data-tyre-car]');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg viewBox="0 0 300 220"><g id="wheels"/></svg>');
 img.dataset.vehicleReady='1';api.mount(form,()=>{});
 assert.equal(document.querySelector('.tp-scene').dataset.artworkReady,'true');
 assert.equal(document.querySelectorAll('.tp-wheel').length,0);
 for(const button of document.querySelectorAll('.tp-controls button')){
  button.click();api.mount(form,()=>{});
  assert.deepEqual([...form.tyre_positions],[button.dataset.tyrePosition]);
  assert.equal(form.tyre_quantity,1);assert.equal(button.getAttribute('aria-pressed'),'true');
  button.click();api.mount(form,()=>{});
 }
});
test('late artwork readiness triggers targets even when another image mount returns early',async()=>{
 const {context,root,document,form}=setup();let changed,disconnected=false;
 root.MutationObserver=class{constructor(callback){changed=callback;}observe(){}disconnect(){disconnected=true;}};
 root.VectaVehicleImage={mount:async()=>{}};
 document.querySelector('main').innerHTML=context.VectaTyrePositions.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/319106279.svgz'});
 context.VectaTyrePositions.mount(form,()=>{});await Promise.resolve();
 assert.equal(document.querySelectorAll('.tp-wheel').length,0);
 const img=document.querySelector('[data-tyre-car]');img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="20 45 265 155"/>');img.dataset.vehicleReady='1';
 changed();assert.equal(document.querySelectorAll('.tp-wheel').length,4);assert.equal(disconnected,true);
});
test('Check Live Prices reveals the car before brand selection, and selection stays independent of quantity',()=>{
 const {context,document,form,calls}=setup();form.tyre_brand='';form.tyre_prices_checked=false;
 const option={category:'budget',available:true,brand:'FALKEN',model:'TEST',unitPence:8500,totalPence:8500};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result:{size:form.tyre_size,quantity:1,checkedAt:new Date().toISOString(),options:[{...option,choices:[option]}]}})+';refreshTyrePanel()',context);
 assert.equal(document.getElementById('tyrePositions').hidden,true);assert.equal(document.querySelectorAll('[data-tyre-position]').length,0);
 document.querySelector('.tyre-option[data-tyre-choice="Budget"]').click();assert.equal(document.getElementById('tyrePositions').hidden,true,'range selection alone must not reveal the car');
 context.bindTyreSearch();document.querySelector('[data-tyre-check]').click();assert.equal(document.getElementById('tyrePositions').hidden,false,'checking a valid size reveals the car before a brand is selected');
 document.querySelector('[data-tyre-brand="FALKEN"]').click();
 assert.equal(form.tyre_quantity,0);assert.equal(form.tyre_brand,'FALKEN');
 assert.equal(document.querySelector('[data-tyre-brand="FALKEN"]').getAttribute('aria-pressed'),'true');
 assert.equal(document.getElementById('tyrePositions').hidden,false);
 assert.equal(document.querySelector('.tp-prompt').textContent,'Please select how many tyres you need');
 document.querySelector('[data-tyre-position="Front passenger"]').click();assert.equal(form.tyre_quantity,1);assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,/1 tyre: £85/);
 document.querySelector('[data-tyre-position="Front passenger"]').click();assert.equal(form.tyre_quantity,0);assert.deepEqual(calls.at(-1),['205/55R16',1]);
 assert.equal(document.querySelector('[data-tyre-brand="FALKEN"]').getAttribute('aria-pressed'),'true');assert.equal(document.getElementById('tyrePositions').hidden,false);
 document.querySelector('.tyre-option[data-tyre-choice="Premium"]').click();assert.equal(form.tyre_brand,'');assert.equal(document.getElementById('tyrePositions').hidden,false);
 assert.equal(context.selectedTyreGuide(),null,'a new range must not silently choose its first brand');
});
test('commercial or unavailable tyre prices retain an explicit brand-confirmation route',()=>{
 const {context,document,form}=setup();form.tyre_brand='';form.tyre_photo_spec={commercial:true};
 context.refreshTyrePanel();
 const confirm=document.querySelector('[data-tyre-choice="Budget"][data-tyre-brand="Brand to be confirmed"]');assert.ok(confirm);confirm.click();
 assert.equal(form.tyre_brand,'Brand to be confirmed');assert.equal(document.getElementById('tyrePositions').hidden,false);
 document.querySelector('[data-tyre-position="Rear driver"]').click();assert.equal(form.tyre_quantity,1);assert.equal(context.selectedTyreGuide(),null);
});
test('selecting wheels preserves the car element and groups front controls before rear controls',()=>{
 const {context,document,form}=setup();
 document.querySelector('main').innerHTML=context.tyreOptionsHtml();
 const selector=document.getElementById('tyrePositions');assert.deepEqual([...selector.querySelectorAll('.tp-controls button')].map(e=>e.dataset.tyrePosition),['Front driver','Front passenger','Rear driver','Rear passenger']);
 assert.equal(selector.querySelectorAll('.tp-axle-group').length,2);
 context.bindTyreCards();selector.querySelector('[data-tyre-position="Front passenger"]').click();
 assert.equal(document.getElementById('tyrePositions'),selector,'selection must not replace or resize the car container');
 assert.equal(selector.querySelector('[data-tyre-position="Front passenger"] .tp-dot').textContent,'✓');assert.equal(form.tyre_quantity,1);
});
test('last-checked prices remain visible after a refresh failure but never become a fresh booking quote',()=>{
 const {context,document,form}=setup();form.tyre_positions=['Front passenger'];form.tyre_quantity=1;
 const option={category:'budget',available:true,brand:'FALKEN',model:'TEST',unitPence:8500,totalPence:8500},checkedAt=new Date(Date.now()-300001).toISOString();
 form.tyre_guide={...option,size:form.tyre_size,quantity:1,checkedAt};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'stale',result:{size:form.tyre_size,quantity:1,checkedAt,options:[{...option,choices:[option]}]}})+';refreshTyrePanel()',context);
 assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,/£85/);
 assert.match(document.getElementById('tyreGuideStatus').textContent,/Last checked prices/);
 assert.equal(context.selectedTyreGuide(),null);assert.equal(context.savedTyreGuide(),null);assert.doesNotMatch(context.tyreBookingDescription(),/£85/);
});
test('tyres-only notes are optional with the requested placeholder; mixed repair work retains its required description',()=>{
 const {context,root,document,form}=setup();context.state.step=2;form.parts_preference='mid_range';form.work_required='';
 Object.assign(root,{recommendationsHtml:()=>'',workTypeCardsHtml:()=>'',serviceOptionsHtml:()=>'',isNevosEligibleVehicle:()=>false});
 for(const name of ['isMotBooking','motOnlyBooking','serviceOfferEligible','workDescriptionRequired','partsRangeHtml','nevosServiceMenu','otherWorkOptionsHtml','stepHtml']){const start=booking.indexOf('function '+name+'('),end=booking.indexOf('\nfunction ',start+1);vm.runInContext(booking.slice(start,end),context);}
 vm.runInContext(booking.match(/function valid\(\)\{.*\}/)[0],context);
 form.tyre_positions=['Front passenger'];form.tyre_quantity=1;form.tyre_brand='';
 document.querySelector('main').innerHTML=context.stepHtml();
 assert.equal(document.querySelector('[data-field="work_required"]').getAttribute('placeholder'),'If there is a specific tyre you would like, let us know here');
 assert.match(document.querySelector('main').textContent,/Describe what work you would like us to do in as much detail as possible \(optional\)/);assert.equal(document.querySelector('#otherWorkTitle').textContent,'Other work we do');assert.equal(context.workDescriptionRequired(),false);assert.equal(Boolean(context.valid()),true);
 form.job_types=['Tyres','Other'];document.querySelector('main').innerHTML=context.stepHtml();assert.match(document.querySelector('main').textContent,/Describe what work you would like us to do/);assert.equal(context.workDescriptionRequired(),true);assert.equal(Boolean(context.valid()),false);
});
test('requesting four when the selected brand has three shows the exact stock shortage and clears after reducing quantity',()=>{
 const {context,document,form}=setup();form.tyre_brand='FALKEN';form.tyre_positions=['Front driver','Front passenger','Rear driver','Rear passenger'];form.tyre_quantity=4;
 const stockLevels=[{brand:'FALKEN',availableQuantity:3}];
 const result={size:form.tyre_size,quantity:4,checkedAt:new Date().toISOString(),options:[{category:'budget',available:false,choices:[],stockLevels}]};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result})+';refreshTyrePanel()',context);
 const card=document.querySelector('.tyre-guide-card.selected');assert.equal(card.querySelector('.tyre-stock-notice').textContent,'Unfortunately we only have 3 tyres in stock.');
 assert.doesNotMatch(card.textContent,/Confirm brand with us|Price on request/);assert.equal(context.selectedTyreGuide(),null);assert.match(card.querySelector('.tyre-guide-total').textContent,/4 selected · 3 in stock/);
 form.tyre_positions.pop();form.tyre_quantity=3;const offer={category:'budget',available:true,brand:'FALKEN',model:'TEST',unitPence:8500,totalPence:25500};result.quantity=3;result.options=[{...offer,choices:[offer],stockLevels}];
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result})+';refreshTyrePanel()',context);
 assert.equal(document.querySelector('.tyre-stock-notice'),null);assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,/3 tyres: £255/);
});


test('unavailable prices use concise TBC labels in every category',()=>{
 const {context,document,form}=setup();form.tyre_brand='';
 vm.runInContext("tyreGuideState={status:'unavailable',result:null};refreshTyrePanel()",context);
 assert.equal(document.getElementById('tyreGuideStatus').textContent,'Live tyre prices are currently unavailable. Select either Budget, Mid range or Premium and which tyres you need and we will contact you with a price.');
 for(const card of document.querySelectorAll('.tyre-guide-card')){
  assert.doesNotMatch(card.textContent,/Confirm brand with us|Price on request/);
  assert.equal(card.querySelector('.tyre-brand-choice').textContent,'£TBC');
  assert.equal(card.querySelector('.tyre-guide-total').textContent,'£TBC');
 }
});

test('supplier outage keeps all four wheels usable without a brand and never retries on a tap',()=>{
 const {context,document,form,calls}=setup();form.tyre_brand='';form.tyre_choice='';
 vm.runInContext("tyreGuideState={status:'unavailable',result:null};refreshTyrePanel()",context);
 const box=document.querySelector('.tp-controls button');
 assert.equal(document.querySelector('.tp-scene'),null);assert.equal(document.querySelectorAll('.tp-wheel').length,0);assert.equal(document.querySelectorAll('.tp-controls button').length,4);
 const before=calls.length;
 for(const name of ['Front driver','Rear driver','Front passenger','Rear passenger'])document.querySelector('.tp-controls [data-tyre-position="'+name+'"]').click();
 assert.equal(form.tyre_quantity,4);assert.equal(calls.length,before);assert.equal(document.querySelector('.tp-controls button'),box);
 assert.equal(document.querySelectorAll('.tp-controls [aria-pressed="true"]').length,4);
 document.querySelector('.tp-controls [data-tyre-position="Front driver"]').click();assert.equal(form.tyre_quantity,3);
 assert.equal(context.selectedTyreGuide(),null);
});

test('Micra wheel targets match both axles and both UK sides',()=>{
 const {context,document,form}=setup(),api=context.VectaTyrePositions;
 document.querySelector('main').innerHTML=api.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/319004632.svgz'});
 const img=document.querySelector('[data-tyre-car]');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg viewBox="0 0 299 220"/>');img.dataset.vehicleReady='1';
 api.mount(form,()=>api.mount(form,()=>{}));
 for(const [position,x,y] of [['Front driver',68,152],['Rear driver',156,130],['Front passenger',166,165],['Rear passenger',254,136]]){
  const wheel=document.querySelector('.tp-wheel[data-tyre-position="'+position+'"]');
  assert.equal(Math.round(parseFloat(wheel.style.left)*299/100),x);
  assert.equal(Math.round(parseFloat(wheel.style.top)*220/100),y);
  wheel.click();api.mount(form,()=>{});
  assert.deepEqual([...form.tyre_positions],[position]);
  const control=document.querySelector('.tp-controls [data-tyre-position="'+position+'"]');
  assert.equal(control.getAttribute('aria-pressed'),'true');control.click();api.mount(form,()=>{});
 }
});

test('every mapped drawing synchronises each wheel with exactly one position button',()=>{
 const {context,document,form}=setup(),api=context.VectaTyrePositions;
 for(const asset of Object.keys(api.profiles)){
  document.querySelector('main').innerHTML=api.html(form,{imageUrl:'https://www.haynespro-assets.com/workshop/images/'+asset+'.svgz'});
  const img=document.querySelector('[data-tyre-car]');
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg viewBox="0 0 300 220"/>');img.dataset.vehicleReady='1';
  api.mount(form,()=>{});
  const wheels=[...document.querySelectorAll('.tp-wheel')];
  assert.equal(new Set(wheels.map(w=>w.dataset.tyrePosition)).size,4);
  for(const wheel of wheels){
   wheel.click();api.mount(form,()=>{});
   const active=document.querySelectorAll('.tp-controls [aria-pressed="true"]');
   assert.equal(active.length,1);assert.equal(active[0].dataset.tyrePosition,wheel.dataset.tyrePosition);
   active[0].click();api.mount(form,()=>{});assert.equal(form.tyre_quantity,0);
  }
 }
});

test('Audi A4 wheel taps update the selected positions and fitted Pirelli total',()=>{
 const {context,document,form,calls}=setup();
 form.registration='S11PTD';
 form.tyre_choice='Premium';
 form.tyre_brand='PIRELLI';
 context.haynesState.vehicle={imageUrl:'https://www.haynespro-assets.com/workshop/images/319005449.svgz'};
 document.querySelector('main').innerHTML=context.tyreOptionsHtml();
 const img=document.querySelector('[data-tyre-car]');
 img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg viewBox="0 0 299 220"/>');
 img.dataset.vehicleReady='1';
 const option={category:'premium',available:true,brand:'PIRELLI',model:'TEST',unitPence:9500,totalPence:9500};
 const result={size:form.tyre_size,quantity:1,checkedAt:new Date().toISOString(),options:[{...option,choices:[option]}]};
 vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result})+';refreshTyrePanel()',context);
 const targets=[...document.querySelectorAll('.tp-wheel')];
 assert.equal(targets.length,4);
 for(const [index,button] of targets.entries()){
  button.click();
  const quantity=index+1;
  assert.equal(form.tyre_quantity,quantity);
  assert.deepEqual(calls.at(-1),[form.tyre_size,quantity]);
  // Return the stock check requested for the new quantity.
  result.quantity=quantity;
  option.totalPence=quantity*option.unitPence;
  result.options=[{...option,choices:[option]}];
  vm.runInContext('tyreGuideState='+JSON.stringify({status:'matched',result})+';refreshTyrePanel()',context);
  assert.equal(document.querySelector('.tp-controls [data-tyre-position="'+button.dataset.tyrePosition+'"]').getAttribute('aria-pressed'),'true');
  assert.match(document.querySelector('.tyre-guide-card.selected .tyre-guide-total').textContent,new RegExp('£'+quantity*95+'$'));
 }
});

test('an unlisted drawing uses its transformed wheel geometry in both orientations',()=>{
 for(const mirrored of [false,true]){
  const {context,document,form}=setup(),api=context.VectaTyrePositions;
  const vehicle={imageUrl:'https://www.haynespro-assets.com/workshop/images/999999.svgz'};
  document.querySelector('main').innerHTML=api.html(form,vehicle);
  const source='<svg viewBox="0 0 300 200"><g id="wheels_1_"><path/><path/><path/></g></svg>';
  const img=document.querySelector('[data-tyre-car]');
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(source);img.dataset.vehicleReady='1';
  context.VectaVehicleImage={sanitiseSvg(){
   const svg=new DOMParser().parseFromString(source,'image/svg+xml').documentElement;
   svg.getBoundingClientRect=()=>({left:0,top:0,width:300,height:200});
   const centres=[[170,164,18,30],[260,136,9,20],[65,152,18,30]];
   [...svg.querySelectorAll('path')].forEach((node,i)=>{
    const [cx,cy,rx,ry]=centres[i];
    node.getBoundingClientRect=()=>({left:(mirrored?300-cx:cx)-rx,top:cy-ry,width:2*rx,height:2*ry});
   });
   return svg;
  }};
  api.mount(form,()=>{});
  const wheels=[...document.querySelectorAll('.tp-wheel')];
  assert.equal(wheels.length,4);
  assert.equal(wheels[0].dataset.tyrePosition,mirrored?'Front driver':'Front passenger');
  for(const wheel of wheels){wheel.click();api.mount(form,()=>{});}
  assert.equal(form.tyre_quantity,4);
  assert.equal(document.querySelectorAll('.tp-controls [aria-pressed="true"]').length,4);
  assert.equal(document.querySelector('.tp-plan-car'),null);
 }
});
