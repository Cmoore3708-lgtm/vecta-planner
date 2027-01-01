import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const html=fs.readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
function browser(form={}) {
 const c=vm.createContext({state:{form:{job_types:['Service'],service_choice:'Oil & Filter Change',mini_valet:false,...form}},
  serviceEngineSize:()=>1600,serviceGuidePrices:()=>({oil:130,full:180,major:220}),
  liveServiceQuote:()=>null,serviceExtraAddedPence:()=>0,selectedTyreGuide:()=>null,savedTyreGuide:()=>null,
  window:{},servicePriceState:{status:'unavailable'},serviceExtraSelection:()=>'',serviceExtraOffer:()=>null,
  serviceVehicleHtml:()=>'',confirmedEvServiceVehicle:()=>false,esc:s=>s});
 vm.runInContext(fs.readFileSync('public/js/vecta-retail-rates.js','utf8'),c);c.VectaRetailRates=c.window.VectaRetailRates;
 vm.runInContext(fs.readFileSync('public/js/vecta-loyalty-rates.js','utf8'),c);
 vm.runInContext(fs.readFileSync('public/js/vecta-booking-bonus.js','utf8'),c);
 for(const name of ['brakeFluidEligible','brakeFluidChoice','brakeFluidAddedPence','brakeFluidSummary','brakeFluidReviewHtml','nevosServiceMenu','serviceEstimatePence','guideServicePence','fullServiceSelected','motOnlyBooking','miniValetReviewHtml','bookingTotal','bookingBonusContent','bookingTotalContent','updatePriceNode','updatePriceContent','refreshBookingTotal','bindMiniValetReview','estimateCost','bookingServicePence','bookingMotPence','recommendationsHtml','tyreMoney','serviceChoicePrice','serviceGuideFallback','pricingHtml']){
  const start=html.indexOf('function '+name+'('),end=html.indexOf('\nfunction ',start+1);
  vm.runInContext(html.slice(start,end),c);
 }
 return c;
}
function amount(c){const {document}=parseHTML(c.bookingTotalContent());return document.querySelector('.booking-total-amount').textContent;}
function serviceReview(form={}){
 const c=browser({service_choice:'Full Service',registration:'FX69XWU',fuel_registration:'FX69XWU',fuel_type:'Diesel',service_extra_registration:'FX69XWU',service_extra_kind:'fuel_filter',service_extra_choice:'replace',...form});
 c.state.step=5;
 c.liveServiceQuote=()=>({totalPence:22000,serviceExtra:{kind:c.state.form.service_extra_kind,totalPence:11000}});
 Object.assign(c,{tyreReviewHtml:()=>'',customerPartsSummaryHtml:()=>'',seriousRepairChoiceHtml:()=>''});
 for(const name of ['serviceExtraKind','serviceExtraOffer','serviceExtraSelection','serviceExtraAddedPence','serviceExtraSummary','serviceExtraReviewHtml','stepHtml']){
  const start=html.indexOf('function '+name+'('),end=html.indexOf('\nfunction ',start+1);
  vm.runInContext(html.slice(start,end),c);
 }
 return c;
}

test('replacement price is included once and shown at the bottom of the service card',()=>{
 for(const [fuel,kind,label] of [['Diesel','fuel_filter','Fuel filter replacement'],['Petrol','spark_plug','Spark plug replacement']]){
  const c=serviceReview({fuel_type:fuel,service_extra_kind:kind});
  const {document}=parseHTML(c.stepHtml()),service=document.querySelector('.review-price'),extra=service.lastElementChild;
  assert.equal(extra.className,'review-service-extra');
  assert.match(extra.textContent,new RegExp(label));
  assert.equal(extra.querySelector('.review-service-extra-included').textContent,'Included');
  assert.match(extra.textContent,/£110 of your £340 estimated service total, including fitting and VAT/);
  assert.doesNotMatch(extra.textContent,/Extra £/);
  assert.equal(service.querySelector('.guide-price-card strong').textContent,'£340');
  assert.equal(amount(c),'£340');
  assert.equal(c.estimateCost(),340);
  assert.equal(document.querySelectorAll('.review-service-extra').length,1);
 }
});

test('check-first and unavailable extras are never described as already included',()=>{
 const c=serviceReview({service_extra_choice:'check'});
 assert.doesNotMatch(c.serviceExtraReviewHtml(),/Included|of your/);
 assert.match(c.serviceExtraReviewHtml(),/check manufacturer’s guidance/);
 assert.equal(amount(c),'£230');
 c.state.form.service_extra_choice='replace';
 c.liveServiceQuote=()=>({totalPence:22000});
 assert.doesNotMatch(c.serviceExtraReviewHtml(),/Included|of your/);
 assert.match(c.serviceExtraReviewHtml(),/confirm the price before fitting/);
 assert.equal(amount(c),'£230');
 c.liveServiceQuote=()=>null;
 assert.doesNotMatch(c.serviceExtraReviewHtml(),/Included|of your/);
 c.state.form.service_extra_choice='none';
 assert.equal(c.serviceExtraReviewHtml(),'');
});

test('review combines £140 service and £30 valet without double-charging the submitted base estimate',()=>{
 const c=browser({mini_valet:true});
 assert.equal(amount(c),'£170');
 assert.equal(c.estimateCost(),140,'API adds the valet once to this base estimate');
 assert.match(c.bookingTotalContent(),/Booking total/);
 assert.match(c.bookingTotalContent(),/Including VAT/);
 c.state.form.mini_valet=false;assert.equal(amount(c),'£140');
});

test('renaming Oil & Filter Change to Interim Service never selects the Major guide price',()=>{
 const c=browser({mini_valet:true});
 const {document}=parseHTML(c.pricingHtml());
 assert.match(document.querySelector('small').textContent,/INTERIM SERVICE/);
 assert.equal(document.querySelector('strong').textContent,'£140');
 assert.equal(amount(c),'£170');
 assert.doesNotMatch(c.pricingHtml(),/£220/);
});

test('a newly returned tyre price refreshes the review total without reopening the page',()=>{
 const c=browser({job_types:['Service','Tyres']});
 c.document=parseHTML('<div data-booking-total></div>').document;
 c.refreshBookingTotal();
 assert.match(c.document.body.innerHTML||c.document.toString(),/Total so far/);
 c.selectedTyreGuide=()=>({totalPence:16000});
 c.refreshBookingTotal();
 assert.equal(c.document.querySelector('.booking-total-amount').textContent,'£300');
 assert.match(html,/refreshTyrePanel\(\);refreshBookingTotal\(\);renderActions\(\)/);
});

test('valet checkbox immediately updates the visible total on adding and removing',()=>{
 const c=browser();
 const {document}=parseHTML(c.miniValetReviewHtml()+'<div data-booking-total></div>');
 c.document=document;
 for(const el of document.querySelectorAll('*'))el.focus=()=>{};
 c.bindMiniValetReview();
 const check=document.querySelector('[data-mini-valet]');
 assert.equal(document.querySelector('.booking-total-amount').textContent,'£140');
 check.checked=true;check.onchange();
 assert.equal(document.querySelector('.booking-total-amount').textContent,'£170');
 check.checked=false;check.onchange();
 assert.equal(document.querySelector('.booking-total-amount').textContent,'£140');
});

test('review preserves combined MOT discount, service extras, tyre quantity and penny precision',()=>{
 const c=browser({job_types:['Service','MOT','Tyres'],mini_valet:true});
 c.liveServiceQuote=()=>({totalPence:13099});
 c.serviceExtraAddedPence=()=>3500;
 c.selectedTyreGuide=()=>({totalPence:16000});
 assert.equal(amount(c),'£429.99');
});

test('review and the MOT suggestion keep the £64 offer even before the service is priced',()=>{
 const c=browser({job_types:['Service','MOT'],service_choice:'Interim Service'});
 c.serviceGuidePrices=()=>({individual:true});
 assert.equal(c.estimateCost(),64);
 assert.equal(amount(c),'£64');
 assert.match(c.bookingTotalContent(),/Service price to be confirmed/);
 c.state.form.mini_valet=true;
 assert.equal(amount(c),'£94');
 c.daysTo=()=>10;c.prettyDate=()=> '20 December';c.isMotBooking=()=>false;
 c.state.form.job_types=['Service'];
 assert.match(c.recommendationsHtml(),/Add MOT · £64/);
 c.state.form.job_types=['Brakes'];
 assert.match(c.recommendationsHtml(),/Add MOT · £69/);
});

test('Full Service never adds a paid valet and MOT-only includes its selected valet',()=>{
 assert.equal(amount(browser({service_choice:'Full Service',mini_valet:true})),'£190');
 assert.equal(amount(browser({job_types:['MOT'],mini_valet:true})),'£99');
});

test('unknown repairs, missing service prices and unknown tyres cannot look like a complete or free booking',()=>{
 const c=browser({job_types:['Service','Tyres','Other'],tyre_size_unknown:true,mini_valet:true});
 c.serviceGuidePrices=()=>({individual:true});
 assert.equal(amount(c),'£30');
 assert.match(c.bookingTotalContent(),/Total so far/);
 assert.match(c.bookingTotalContent(),/Service and Tyres and Additional work price to be confirmed/);
 c.state.form.mini_valet=false;
 assert.equal(amount(c),'Price to be confirmed');
 assert.doesNotMatch(c.bookingTotalContent(),/£0/);
});

test('both booking entry points contain the same accessible total after the valet selection',()=>{
 assert.equal(fs.readFileSync(new URL('../../public/booking.html',import.meta.url),'utf8'),html);
 assert.match(html,/\$\{miniValetReviewHtml\(\)\}<div class="review-total" data-booking-total aria-live="polite" aria-atomic="true">\$\{bookingTotalContent\(\)\}/);
});


test('booking bonus uses 2.5% on tyres and 5% on other inclusive work, rounded once',()=>{
 const c=browser({job_types:['Service','MOT','Tyres'],mini_valet:true});
 c.liveServiceQuote=()=>({totalPence:13099});c.serviceExtraAddedPence=()=>3500;c.selectedTyreGuide=()=>({totalPence:16000});
 assert.equal(amount(c),'£429.99');
 assert.match(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusCopy').textContent,/Estimated loyalty bonus\s+£17.50/);
 assert.doesNotMatch(c.bookingBonusContent(),/Based on|remain estimates/);
 const card=parseHTML(c.bookingBonusContent()).document;
 assert.equal(card.querySelector('.bonusInstall').textContent,'Earn up to 5% back on eligible paid work. Tyres earn 2.5%.');
 assert.doesNotMatch(card.toString(),/Before any loyalty credit is used|No app needed/);
 assert.ok(card.toString().indexOf('Earn <strong>up to 5% back</strong>')<card.toString().indexOf('Estimated loyalty bonus'));
 assert.equal(card.querySelector('.bonusDestination').textContent,'Added to your balance after payment');
 const guide=card.querySelector('.bonusInstructions a');
 assert.match(guide.textContent,/How to install the VECTA app/);
 assert.equal(guide.getAttribute('href'),'/app/home?setup=1&register=1');
 assert.equal(guide.getAttribute('target'),'_blank');
 assert.equal(guide.getAttribute('rel'),'noopener');
 c.state.form.mini_valet=false;
 assert.match(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusCopy').textContent,/Estimated loyalty bonus\s+£16.00/);
 assert.match(parseHTML(browser({job_types:['MOT']}).bookingBonusContent()).document.querySelector('.bonusCopy').textContent,/Estimated loyalty bonus\s+£3.45/);
 assert.match(parseHTML(browser({mini_valet:true}).bookingBonusContent()).document.querySelector('.bonusCopy').textContent,/Estimated loyalty bonus\s+£8.50/);
});

test('incomplete prices show an estimate, never a guaranteed full bonus or a zero reward',()=>{
 const c=browser({job_types:['MOT','Tyres'],tyre_size_unknown:true});
 assert.match(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusCopy').textContent,/Estimated loyalty bonus\s+£3.45/);
 assert.doesNotMatch(c.bookingBonusContent(),/You will earn/);
 c.state.form.job_types=['Other'];
 assert.match(c.bookingBonusContent(),/Added to your balance after payment/);
 assert.equal(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusAmount').textContent,'Awaiting price');
 assert.doesNotMatch(c.bookingBonusContent(),/£0/);
});

test('price updates refresh the visible bonus and publish the same overall total to My Garage',()=>{
 const c=browser({mini_valet:true}),sent=[];
 c.state.form.registration='AB12CDE';
 c.window={VectaGarageBooking:{updateTotal:total=>sent.push(total)}};
 c.document=parseHTML('<div data-booking-total></div><section data-booking-bonus></section>').document;
 c.refreshBookingTotal();
 assert.match(c.document.querySelector('[data-booking-bonus]').textContent,/Estimated loyalty bonus\s+£8.50/);
 assert.equal(sent.at(-1).pence,17000);
 c.selectedTyreGuide=()=>({totalPence:16000});c.state.form.job_types.push('Tyres');c.refreshBookingTotal();
 assert.match(c.document.querySelector('[data-booking-bonus]').textContent,/Estimated loyalty bonus\s+£12.50/);
 assert.equal(sent.at(-1).tyre_pence,16000);c.state.form.job_types.pop();
 c.state.form.mini_valet=false;c.refreshBookingTotal();
 assert.match(c.document.querySelector('[data-booking-bonus]').textContent,/Estimated loyalty bonus\s+£7.00/);
 assert.equal(sent.at(-1).pence,14000);
 assert.equal(sent.at(-1).registration,'AB12CDE');
});

test('a delayed service quote cannot show an engine estimate or a partial MOT and valet total',()=>{
 const c=browser({job_types:['Service','MOT'],mini_valet:true});
 for(const status of ['loading','guide_pending']){
  c.servicePriceState.status=status;
  assert.equal(amount(c),'Price to be confirmed');
  assert.doesNotMatch(c.pricingHtml(),/£[0-9]/);
  assert.doesNotMatch(c.bookingBonusContent(),/£[0-9]/);
 }
 c.liveServiceQuote=()=>({totalPence:17200});
 assert.equal(amount(c),'£276');
});

test('receipt shows the booking reward before the install link and handles outstanding prices',()=>{
 const c=browser({job_types:['Other']});
 assert.match(c.bookingBonusContent(590),/£5.90/);
 assert.match(html,/receiptBonus=bookingBonusContent\(d.bonus_pence\?\?submittedBonus,receiptForm\)/);
 assert.match(html,/receiptSummary=bookingConfirmationSummaryHtml\(\);let d=await sendBookingRequest/);
 assert.match(html,/receiptSummary\}\$\{bookingReceiptDateHtml[^\n]*?bookingReceiptActionsHtml[^\n]*?receiptLoyaltyHtml/);
 assert.doesNotMatch(html,/Booking reference:/);
 assert.match(html,/Install the app \(optional\)/);
 assert.doesNotMatch(html,/showReceiptCalendarPrompt/);
});

test('fixed-price NEVOS selections earn their bonus and tyre guide minimums are excluded',()=>{
 const c=browser({job_types:['Other'],nevos_vehicle:'yes',mini_valet:true,work_required:'Mini valet £30\nTyre rotation £24\nTyre rotation £24\nNew tyres from £120'});
 assert.equal(amount(c),'£54');
 assert.equal(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusAmount').textContent,'£2.70');
});

test('the live install guide is also offered before pricing without nesting a link in the portal bonus',()=>{
 const c=browser({job_types:['Other']});
 assert.ok(parseHTML(c.bookingBonusContent()).document.querySelector('.bonusInstructions a'));
 assert.match(c.vectaBookingBonusContent(350,{inPortal:true}),/Click here to see your bonus/);
 assert.match(c.vectaBookingBonusContent(350,{inPortal:true}),/Towards your next booking/);
 assert.equal(parseHTML(c.vectaBookingBonusContent(350,{inPortal:true})).document.querySelector('a'),null);
});

test('a selected brake-fluid change adds £60 to review and bonus without sending a doubled base',()=>{
 const c=serviceReview({brake_fluid_registration:'FX69XWU',brake_fluid_choice:'replace'});
 assert.equal(amount(c),'£400');
 assert.equal(c.estimateCost(),340);
 assert.equal(c.bookingTotal().pence,40000);
 assert.match(c.brakeFluidReviewHtml(),/Estimated £60 including VAT added/);
 c.state.form.brake_fluid_choice='check';
 assert.equal(amount(c),'£340');
 assert.match(c.brakeFluidReviewHtml(),/above 2\.5%.*only if replaced/);
 c.state.form.brake_fluid_choice='none';
 assert.equal(amount(c),'£340');
});

test('Interim review lists its own scope for matched and guide prices without losing the MOT discount',()=>{
 const c=browser({job_types:['Service','MOT']});
 c.state.step=5;
 for(const live of [false,true]){
  c.liveServiceQuote=()=>live?{totalPence:8900}:null;
  const {document}=parseHTML(c.pricingHtml());
  assert.match(document.querySelector('small').textContent,/INTERIM SERVICE/);
  assert.equal(document.querySelector('p').textContent,'Engine oil and filter change. Fluids checked and topped up. Service book stamped.');
  assert.equal(c.bookingMotPence(),6400);
  assert.equal(c.bookingTotal().pence,(live?9900:14000)+6400);
 }
 c.state.form.service_choice='Full Service';
 assert.match(c.pricingHtml(),/Full inspection and safety report/);
});
