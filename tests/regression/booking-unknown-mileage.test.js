import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

for (const path of ['public/booking.html','website/booking/index.html']) {
 const html=fs.readFileSync(path,'utf8');
 const valid=html.match(/function valid\(\)\{.*\}/)[0];
 test(`${path}: service bookings require mileage or the explicit unknown choice`,()=>{
  const form={parts_preference:'mid_range',vehicle:'Test vehicle',vehicle_make:'Test',mot_advisories:[],job_types:['Service'],service_choice:'Full Service',mileage:'',mileage_unknown:false};
  const context=vm.createContext({state:{step:2,form},isNevosEligibleVehicle:()=>false,workDescriptionRequired:()=>false});
  vm.runInContext(valid,context);
  assert.equal(Boolean(context.valid()),false);
  form.mileage_unknown=true;assert.equal(Boolean(context.valid()),true);
  form.mileage_unknown=false;
  for(const mileage of ['120000','0']) {form.mileage=mileage;assert.equal(Boolean(context.valid()),true);}
  for(const mileage of ['','-1','1.5','Infinity','unknown']) {form.mileage=mileage;assert.equal(Boolean(context.valid()),false);}
  form.mileage_unknown=true;form.service_choice='';assert.equal(Boolean(context.valid()),false);
  form.job_types=['MOT'];assert.equal(Boolean(context.valid()),true);
 });
 test(`${path}: selecting unknown clears stale mileage and unselecting restores the requirement`,()=>{
  const toggle=html.slice(html.indexOf('const unknown=document.querySelector'),html.indexOf(';bindHaynes();',html.indexOf('const unknown=document.querySelector')));
  const checkbox={checked:true},input={value:'120000',disabled:false};let renders=0,validityUpdates=0;
  const context=vm.createContext({document:{querySelector:selector=>selector==='[data-mileage-unknown]'?checkbox:input},state:{form:{mileage:'120000',mileage_unknown:false}},render:()=>renders++,updateMileageDialogValidity:()=>validityUpdates++,renderActions(){}});
  vm.runInContext(toggle,context);checkbox.onchange();
  assert.equal(context.state.form.mileage,'');assert.equal(context.state.form.mileage_unknown,true);
  checkbox.checked=false;checkbox.onchange();assert.equal(context.state.form.mileage_unknown,false);assert.equal(renders,0);assert.equal(validityUpdates,2);assert.equal(input.disabled,false);assert.equal(input.value,'');
 });
 test(`${path}: servicing shows last MOT mileage beside current mileage and an accessible checkbox`,()=>{
  const form={parts_preference:'mid_range',job_types:['Service'],last_mot_mileage:'110000',mileage:'',mileage_unknown:true,work_required:''};
  const context=vm.createContext({state:{step:2,form},esc:String,prettyMiles:value=>`${value} miles`,recommendationsHtml:()=>'',partsRangeHtml:()=>'',workTypeCardsHtml:()=>'',tyreOptionsHtml:()=>'',serviceOptionsHtml:()=>'',haynesState:{},workDescriptionRequired:()=>false,prettyDate:value=>value});
  vm.runInContext(html.slice(html.indexOf('function lastMotMileageLabel(){'),html.indexOf('function lookupHtml(){')),context);
  vm.runInContext(html.slice(html.indexOf('function otherWorkOptionsHtml(){'),html.indexOf('function workTypeCardsHtml(')),context);
  for(const name of ['isMotBooking','motOnlyBooking','serviceOfferEligible'])vm.runInContext(html.match(new RegExp('function '+name+'\\(\\)\\{.*\\}'))[0],context);
  vm.runInContext(html.slice(html.indexOf('function stepHtml(){'),html.indexOf('function render(){')),context);
  const {document}=parseHTML(context.stepHtml());
  assert.equal(document.querySelector('[aria-label="Mileage at last MOT"]').value,'110000 miles');
  assert.equal(document.querySelector('[data-field="mileage"]').hasAttribute('disabled'),true);
  assert.equal(document.querySelector('[data-mileage-unknown]').hasAttribute('checked'),true);
  assert.match(document.querySelector('.mileage-unknown').textContent,/Unsure of your mileage/);
  form.last_mot_date='2026-04-09T12:00:00';assert.match(context.stepHtml(),/Mileage at last MOT on 2026-04-09/);
  assert.doesNotMatch(context.stepHtml(),/We’ll use this to confirm which service items are due for replacement|enter the mileage showing on your car now|Tick this box and we will price/);
  form.last_mot_mileage='';assert.doesNotMatch(context.stepHtml(),/Not available|aria-label="Mileage at last MOT"/);assert.match(context.stepHtml(),/Current mileage/);
 });
 test(`${path}: scripts compile and booking notes preserve the workshop instruction`,()=>{
  for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi))new vm.Script(match[1]);
  assert.match(html,/type="checkbox" data-mileage-unknown/);
  assert.match(html,/work_required:\(f\.job_types\.includes\('Service'\)&&f\.mileage_unknown\?'Current mileage unknown\.\\n\\n/);
 });
}

for(const path of ['public/booking.html','website/booking/index.html']){
 test(path+': later steps use Haynes identification and retain NEVOS choice',()=>{
  const html=fs.readFileSync(path,'utf8');
  const photo='<div class="haynes-vehicle">Matched car</div>';
  const context=vm.createContext({state:{step:2,lookup:'success',form:{}},haynesHtml:()=>photo});
  vm.runInContext(html.slice(html.indexOf('function bookingVehicleHtml(){'),html.indexOf('function monthKey(')),context);
  assert.equal(context.bookingVehicleHtml(),photo);
  context.state.step=3;assert.equal(context.bookingVehicleHtml(),photo);
  assert.ok(html.includes("${state.step===2?nevosHtml():''}${stepHtml()}"));
 });
}

for(const path of ['public/booking.html','website/booking/index.html']){
 test(path+': mileage dialog restores entered values, validates input and saves unknown or known mileage',()=>{
  const html=fs.readFileSync(path,'utf8');
  const form={parts_preference:'mid_range',job_types:['Service'],service_choice:'Full Service',last_mot_mileage:'110000',mileage:'',mileage_unknown:false,work_required:''};
  const context=vm.createContext({state:{step:2,mileage_dialog_open:true,form},esc:String,prettyMiles:v=>`${v} miles`,recommendationsHtml:()=>'',partsRangeHtml:()=>'',workTypeCardsHtml:()=>'',tyreOptionsHtml:()=>'',serviceOptionsHtml:()=>'',pricingHtml:()=>'',haynesState:{},workDescriptionRequired:()=>false,prettyDate:v=>v});
  vm.runInContext(html.slice(html.indexOf('function lastMotMileageLabel(){'),html.indexOf('function lookupHtml(){')),context);
  vm.runInContext(html.slice(html.indexOf('function otherWorkOptionsHtml(){'),html.indexOf('function workTypeCardsHtml(')),context);
  for(const name of ['isMotBooking','motOnlyBooking','serviceOfferEligible'])vm.runInContext(html.match(new RegExp('function '+name+'\\(\\)\\{.*\\}'))[0],context);
  vm.runInContext(html.slice(html.indexOf('function stepHtml(){'),html.indexOf('function serviceMileageValid(){')),context);
  const {document}=parseHTML(context.stepHtml());let opened=0,closed=0,renders=0;
  const dialog=document.querySelector('dialog');dialog.showModal=()=>opened++;dialog.close=()=>closed++;
  context.document=document;context.render=()=>renders++;
  vm.runInContext(html.slice(html.indexOf('function serviceMileageValid(){'),html.indexOf('function render(){')),context);
  context.bindMileageDialog();assert.equal(opened,1);assert.equal(document.querySelector('[data-save-service-mileage]').disabled,true);
  assert.equal(dialog.querySelector('[aria-label="Mileage at last MOT"]').value,'110000 miles');
  form.mileage='123456';context.updateMileageDialogValidity();assert.equal(document.querySelector('[data-save-service-mileage]').disabled,false);
  document.querySelector('[data-save-service-mileage]').onclick();assert.equal(closed,1);assert.equal(context.state.mileage_dialog_open,false);assert.equal(form.mileage,'123456');assert.equal(renders,1);
  context.state.mileage_dialog_open=true;form.mileage_unknown=true;form.mileage='';context.bindMileageDialog();assert.equal(opened,2);assert.equal(document.querySelector('[data-save-service-mileage]').disabled,false);
  let prevented=false;dialog.oncancel({preventDefault(){prevented=true;}});assert.equal(prevented,true);assert.equal(context.state.mileage_dialog_open,false);assert.equal(form.mileage_unknown,true);
 });
}
