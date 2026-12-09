import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

test('confirmed BEV changes Workshop Pro service description and never starts GSF pricing; late petrol still prices',()=>{
 const {window,document}=parseHTML('<html><body><div class="jobModalCard"><div class="templateBtns"></div><input id="job_registration" value="EV12ABC"><input id="job_fuel_type" value="Electric"><input id="job_job_type" value="Full Service"><textarea id="job_work_required"></textarea><div id="jobPartsEditor"></div><div id="privatePricingRows"></div></div></body></html>');
 const reg=document.querySelector('#job_registration');reg.defaultValue='EV12ABC';
 const fuel=document.querySelector('#job_fuel_type');
 let calls=0,signal;
 const context=vm.createContext({window,document,AbortController,AbortSignal,setTimeout,clearTimeout,queueMicrotask,fetch:(_url,opts)=>{calls++;signal=opts.signal;return new Promise(()=>{});}});
 for(const f of ['vecta-ev-service','vecta-booking-rules','vecta-job-pricing']){
  vm.runInContext(readFileSync('public/js/'+f+'.js','utf8'),context);
  if(f==='vecta-ev-service')Object.assign(window,{jobEditorFuel:context.jobEditorFuel,isBatteryElectricFuel:context.isBatteryElectricFuel});
 }
 const rules=window.VectaBookingRules;
 const preset='Full Service - annual comprehensive service including Engine oil, oil filter, cabin filter. Full health check and detailed report. Service book stamped';
 assert.equal(rules.serviceCardDescription(preset,'MOT || Full Service',false,'Electric'),'EV Full Service\nCabin Filter');
 assert.equal(rules.serviceCardDescription('MOT test\nFull Service\nEngine oil\nOil Filter\nCabin Filter\nCheck wheel noise','MOT || Full Service',false,'Electric'),'MOT test\nEV Full Service\nCabin Filter\nCheck wheel noise');
 assert.match(rules.serviceCardDescription(preset,'Full Service',false,'Petrol Hybrid'),/Engine oil/);
 assert.equal(context.isBatteryElectricFuel('Battery electric vehicle'),true);
 assert.equal(context.isBatteryElectricFuel('Plug-in Hybrid'),false);
 const api={jobTypeValues:v=>v.split(' || '),jobPartsRangeDisplay:()=>'',gatherJobPartsEditor:()=>[],gatherPrivatePricingItems:()=>[]};
 window.VectaJobPricing.install({},api,true);
 const refresh=document.querySelector('[data-service]');
 window.VectaJobPricing.selected('Full Service',true);
 refresh.click();
 assert.equal(calls,0);
 assert.equal(refresh.closest('.job-live-pricing').hidden,true);
 reg.value='AB12XYZ';
 window.VectaJobPricing.selected('Full Service',true);
 assert.equal(calls,0,'new plate has no confirmed fuel type yet');
 fuel.dataset.registration=reg.value;
 fuel.value='Petrol Hybrid';
 fuel.dispatchEvent(new window.Event('change',{bubbles:true}));
 assert.equal(calls,1,'hybrid retains engine oil and filter pricing');
 const work=document.querySelector('#job_work_required');
 work.value='MOT test\nFull Service\nEngine oil\nOil Filter\nAir Filter\nCabin Filter\nKeep this customer note';
 fuel.value='Electric';
 const privateTemplateBlock=(name,fuel)=>rules.serviceCardDescription(preset,name,false,fuel);
 assert.equal(window.jobTemplateWorkBlock,undefined,'the planner template helper stays private');
 fuel.dispatchEvent(new window.CustomEvent('change',{bubbles:true,detail:privateTemplateBlock}));
 assert.equal(work.value,'MOT test\nEV Full Service\nCabin Filter\nKeep this customer note');
 assert.equal(signal.aborted,true,'late confirmed electric identity cancels a pending supplier quote');
 assert.equal(refresh.closest('.job-live-pricing').hidden,true);
 assert.equal(calls,1);
});
