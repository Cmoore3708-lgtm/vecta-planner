import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {cleanServiceCosts} from '../../lib/service-pricing.js';
import {servicePriceHandler} from '../../api/service-price.js';
import {bookingServicePrice} from '../../lib/booking-service-price.js';
import {bookingServiceExtra,serviceExtraSnapshot,serviceExtraPrice} from '../../lib/service-extras.js';
import {bookingServiceParts} from '../../lib/booking-service-parts.js';
import {verifyServicePrice} from '../../lib/service-price-token.js';
const now=Date.now(),secret='f'.repeat(64);
const request={registration:'TEST123',service:'Major Service',mileage:null,range:'Mid Range'};
const item=(kind,unitNetPence=1000,quantityMilli=1000)=>({kind,unitNetPence,quantityMilli,sku:'TEST-'+kind,brand:'Fixture',description:'Test '+kind,vatBasis:'EX_VAT',inStock:true});
const policy={version:'fixture',markupBps:5000,oilMarkupBps:3000,vatBps:2000,roundUpPence:500,labourNetPence:{'Oil & Filter Change':3000,'Full Service':6000,'Major Service':8000}};
function costs(fuel='diesel'){
 const items=[item('oil',1000,5000),item('oil_filter'),item('air_filter'),item('cabin_filter'),...(fuel==='diesel'?[item('fuel_filter',2000)]:[])];
 return {request,recipeId:'fixture',vehicle:'Test vehicle',fuelType:fuel,oilSpecification:'Test oil',requiredKinds:items.map(i=>i.kind),items,fitmentVerified:true,scopeVerified:true,oilVerified:true,checkedAt:new Date(now).toISOString()};
}
async function offers(raw=costs(),service='Full Service'){
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await servicePriceHandler({now:()=>now,env:{GSF_SERVICE_PRICING_ENABLED:'true',GSF_SERVICE_QUOTE_SECRET:secret,GSF_SERVICE_PRICING_POLICY:JSON.stringify(policy)},queue:async()=>({status:'MATCHED',result:raw})})({method:'POST',body:{...request,service:'Full Service',allServices:true}},res);
 assert.equal(res.body.status,'MATCHED');return res.body.quotes.find(q=>q.request.service===service);
}
function body(quote,choice='replace',kind='fuel_filter'){
 return {registration:request.registration,service_choice:'Full Service',mileage_unknown:true,parts_range:'Mid Range',service_price_token:quote.token,service_extra_kind:kind,service_extra_choice:choice};
}
test('fuel-filter estimate is the VAT-inclusive GSF cost plus 30 percent plus £25, rounded to a price ending in 5 or 9',async()=>{
 const q=await offers();assert.equal(q.serviceExtra.kind,'fuel_filter');assert.equal(q.serviceExtra.totalPence,5900);
 assert.equal(q.serviceExtra.netPence+q.serviceExtra.vatPence,q.serviceExtra.totalPence);
 assert.equal(verifyServicePrice(q.token,q.request,secret).serviceExtra.totalPence,5900);
 assert.ok(!JSON.stringify(q).includes('unitNetPence'));
});
test('replace includes the extra once; check-first keeps it conditional; none excludes it',async()=>{
 const q=await offers(),base=q.totalPence/100;
 const replace=bookingServicePrice(body(q),['Full Service'],secret);
 assert.equal(replace.approximateCost,base+59);assert.match(replace.snapshot,/Customer requests replacement/);
 assert.equal(replace.quote.items.filter(i=>i.kind==='fuel_filter').length,1);
 const check=bookingServicePrice(body(q,'check'),['Full Service'],secret);
 assert.equal(check.approximateCost,base);assert.match(check.snapshot,/replace if due/);
 assert.ok(!check.quote.items.some(i=>i.kind==='fuel_filter'));
 assert.equal(bookingServicePrice(body(q,'none'),['Full Service'],secret).approximateCost,base);
 assert.equal(bookingServicePrice(body(q,'replace'),['Full Service','MOT'],secret).approximateCost,base+119);
});
test('changed kind, customer supplied prices and missing plug quotes never invent a price',async()=>{
 const q=await offers();const b={...body(q,'replace','spark_plug'),service_extra_price:1};
 const saved=bookingServicePrice(b,['Full Service'],secret);
 assert.equal(saved.approximateCost,q.totalPence/100);assert.match(saved.snapshot,/confirm the price before fitting/);
 const petrol=await offers(costs('petrol'));assert.equal(petrol.serviceExtra,null);
 assert.equal(bookingServicePrice(body(petrol,'replace','spark_plug'),['Full Service'],secret).approximateCost,petrol.totalPence/100);
});
test('only verified, explicitly counted spark-plug sets produce a live extra',async()=>{
 const raw=costs('petrol');raw.optionalParts=[{...item('spark_plug',1000,4000),fitmentVerified:true,quantityVerified:true}];
 const q=await offers(raw);assert.equal(q.serviceExtra.kind,'spark_plug');assert.equal(q.serviceExtra.items[0].quantityMilli,4000);assert.equal(q.serviceExtra.totalPence,8900);
 for(const patch of [{quantityVerified:false},{fitmentVerified:false},{quantityMilli:4500},{quantityMilli:17000},{unitNetPence:0},{inStock:false},{vatBasis:'UNKNOWN'}]){
  const invalid={...raw,optionalParts:[{...raw.optionalParts[0],...patch}]};
  assert.ok(cleanServiceCosts(invalid,request,now));assert.equal((await offers(invalid)).serviceExtra,null);
 }
 const booked=bookingServicePrice(body(q,'replace','spark_plug'),['Full Service'],secret);
 assert.equal(booked.approximateCost,(q.totalPence+8900)/100);assert.match(booked.snapshot,/Estimated additional cost: £89\.00/);
 const conditional=bookingServicePrice(body(q,'check','spark_plug'),['Full Service'],secret);assert.equal(conditional.approximateCost,q.totalPence/100);
 const parts=bookingServiceParts(booked.quote,[{result:raw}],secret);
 const plugs=parts.find(p=>p.id.endsWith('spark_plug'));assert.equal(plugs.cost_price,10);assert.equal(plugs.quantity,4);
});
test('no live quote still retains the decision and asks for approval of the price before fitting',()=>{
 const decision=bookingServiceExtra({service_choice:'Full Service',service_extra_kind:'fuel_filter',service_extra_choice:'check'});
 assert.match(serviceExtraSnapshot(decision,null),/replace if due/);
 assert.match(serviceExtraSnapshot(decision,null),/Obtain price approval before replacement/);
 assert.equal(bookingServiceExtra({service_choice:'EV Servicing',service_extra_choice:'replace'}),null);
 assert.throws(()=>bookingServiceExtra({service_choice:'Full Service',service_extra_choice:'invalid'}));
});
test('approved slim section switches diesel/petrol and ignores a choice from another registration',()=>{
 const html=readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
 const {document}=parseHTML('<div id="root"></div>');
 const state={form:{job_types:['Service'],service_choice:'Full Service',registration:'TEST123',fuel_registration:'TEST123',fuel_type:'Diesel',service_extra_registration:'TEST123',service_extra_choice:'check',service_extra_kind:'fuel_filter'}};
 const root={state,document,liveServiceQuote:()=>null,render(){}};vm.createContext(root);
 const start=html.indexOf('function serviceExtraKind(){'),end=html.indexOf('function serviceOptionsHtml(){',start);
 vm.runInContext(html.slice(start,end),root);
 document.getElementById('root').innerHTML=root.serviceExtraHtml();
 assert.equal(document.querySelector('h4').textContent,'Fuel filter');
 assert.equal(document.querySelectorAll('select').length,1);assert.equal(document.querySelectorAll('input').length,0);
 assert.match(document.querySelector('.service-extra-price').textContent,/confirm the price before fitting/);
 assert.equal(root.serviceExtraSelection(),'check');
 state.form.service_extra_choice='none';assert.equal(root.serviceExtraSelection(),'none');
 state.form.service_extra_choice='replace';assert.equal(root.serviceExtraSelection(),'replace');
 delete state.form.service_extra_choice;assert.equal(root.serviceExtraSelection(),'check');
 root.liveServiceQuote=()=>({serviceExtra:{kind:'fuel_filter',totalPence:6000}});
 assert.match(root.serviceExtraHtml(),/We estimate the cost of fitting your fuel filter will be £60\./);
 document.getElementById('root').innerHTML=root.serviceExtraHtml();
 assert.equal(document.querySelector('.service-extra-title .service-extra-estimate strong').textContent,'£60');
 assert.equal(document.querySelector('.service-extra-price'),null);
 root.liveServiceQuote=()=>null;
 state.form.fuel_type='Petrol';assert.equal(root.serviceExtraSelection(),'check');
 assert.match(root.serviceExtraHtml(),/Spark plugs are changed at various mileage intervals\. What would you like us to do\?/);assert.match(root.serviceExtraHtml(),/value="check" selected>Check first — replace if due/);assert.match(root.serviceExtraHtml(),/Yes please, change them/);
 root.liveServiceQuote=()=>({serviceExtra:{kind:'spark_plug',totalPence:9000}});assert.match(root.serviceExtraHtml(),/We estimate the cost of fitting your spark plugs will be £90\./);root.liveServiceQuote=()=>null;
 state.form.registration='OTHER123';assert.equal(root.serviceExtraHtml(),'');assert.equal(root.serviceExtraSelection(),'none');
 state.form.registration='TEST123';state.form.fuel_type='Electricity';assert.equal(root.serviceExtraHtml(),'');
 state.form.fuel_type='Diesel';state.form.service_choice='Oil & Filter Change';assert.match(root.serviceExtraHtml(),/Fuel filter/);
});
test('CM14 KEL e-POWER offers spark plugs with guide prices while generic hybrids and EVs stay unclassified',()=>{
 const html=readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
 const state={form:{job_types:['Service'],service_choice:'Full Service',registration:'CM14KEL',fuel_registration:'CM14KEL',fuel_type:'Hybrid Electric (Clean)',vehicle_make:'NISSAN',vehicle:'NISSAN QASHQAI TEKNA E-POWER AUTO'}};
 const root={state,liveServiceQuote:()=>null};vm.createContext(root);
 vm.runInContext(html.slice(html.indexOf('function serviceExtraKind(){'),html.indexOf('function bindServiceExtra(){')),root);
 const {document}=parseHTML(root.serviceExtraHtml());
 assert.equal(document.querySelector('h4').textContent,'Spark plugs');
 assert.match(document.querySelector('.service-extra-price').textContent,/confirm the price before fitting/);
 assert.equal(root.serviceExtraAddedPence(),0);
 assert.match(root.serviceExtraSummary(),/Spark plugs: check manufacturer’s guidance; replace if due/);
 assert.match(serviceExtraSnapshot(bookingServiceExtra({service_choice:'Full Service',service_extra_kind:root.serviceExtraKind(),service_extra_choice:root.serviceExtraSelection()}),null),/Obtain price approval/);
 for(const vehicle of ['NISSAN QASHQAI E POWER AUTO','NISSAN QASHQAI E\u2011POWER AUTO']){state.form.vehicle=vehicle;assert.equal(root.serviceExtraKind(),'spark_plug');}
 state.form.vehicle='NISSAN QASHQAI HYBRID';assert.equal(root.serviceExtraKind(),null);
 state.form.vehicle='NISSAN QASHQAI E-POWER';state.form.vehicle_make='OTHER';assert.equal(root.serviceExtraKind(),null);
 state.form.vehicle_make='NISSAN';state.form.fuel_type='Electricity';assert.equal(root.serviceExtraKind(),null);
 state.form.fuel_type='Diesel Hybrid';assert.equal(root.serviceExtraKind(),'fuel_filter');
 state.form.fuel_type='Hybrid Electric (Clean)';state.form.registration='OTHER123';assert.equal(root.serviceExtraKind(),null);
 state.form.registration='CM14KEL';state.form.service_choice='Oil & Filter Change';assert.equal(root.serviceExtraKind(),'spark_plug');
 state.form.service_choice='Full Service';state.form.nevos_vehicle='yes';assert.equal(root.serviceExtraKind(),null);
});
test('the service picker keeps Interim and Full and places the extra outside the clickable Full button',()=>{
 const html=readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
 const start=html.indexOf('function serviceOptionsHtml(){'),end=html.indexOf('\nlet tyreGuideState=',start);
 const root={state:{form:{job_types:['Service'],service_choice:'Full Service'}},serviceGuidePrices:()=>({oil:85,full:155}),serviceEngineSize:()=>1600,serviceGuideFallback:()=>true,servicePriceState:{status:'unavailable'},serviceVehicleHtml:()=>'<img alt="Your car">',serviceExtraHtml:()=>'<section data-extra></section>',brakeFluidHtml:()=>'<section data-brake-fluid></section>',confirmedEvServiceVehicle:()=>false,liveServiceQuote:()=>null,majorServiceFuelFilterNote:()=>'',servicePriceLabel:()=> '£155'};
 vm.createContext(root);vm.runInContext(html.slice(start,end),root);
 const {document}=parseHTML(root.serviceOptionsHtml());
 assert.equal(document.querySelectorAll('[data-service-choice]').length,2);
 assert.match(document.querySelector('[data-service-choice="Oil & Filter Change"]').textContent,/Interim Service/);
 assert.equal(document.querySelectorAll('[data-extra]').length,1);
 assert.ok(document.querySelector('[data-service-choice="Full Service"] + [data-extra]'));
 root.state.form.service_choice='Oil & Filter Change';
 const interim=parseHTML(root.serviceOptionsHtml()).document;
 assert.equal(interim.querySelectorAll('[data-extra]').length,1);
 assert.ok(interim.querySelector('[data-service-choice="Oil & Filter Change"] + [data-extra]'));
 assert.equal(document.querySelector('[data-extra]').closest('button'),null);
 assert.ok(document.querySelector('img[alt="Your car"]'));
});

test('rounding keeps exact £5 totals and rounds one penny above upward',()=>{
 for(const [cost,expected] of [[4615,8500],[4616,8900],[4614,8500]]){
  const result=serviceExtraPrice({fuelType:'diesel',items:[item('fuel_filter',cost)]},{vatBps:0});
  assert.equal(result.totalPence,expected);
 }
});

test('interim replacement uses the signed interim price and adds the requested part once',async()=>{
 const service='Oil & Filter Change';
 for(const fuel of ['petrol','diesel']){
  const raw=costs(fuel);
  if(fuel==='petrol')raw.optionalParts=[{...item('spark_plug',1000,4000),fitmentVerified:true,quantityVerified:true}];
  const quote=await offers(raw,service),kind=fuel==='diesel'?'fuel_filter':'spark_plug';
  for(const choice of ['replace','check','none']){
   const saved=bookingServicePrice({...body(quote,choice,kind),service_choice:service},[service],secret);
   assert.equal(saved.approximateCost,(quote.totalPence+(choice==='replace'?quote.serviceExtra.totalPence:0))/100);
   assert.equal(saved.quote.items.filter(i=>i.kind===kind).length,choice==='replace'?1:0);
  }
 }
});

test('new checkout adds £10 labour once, after the parts tier, and keeps the £5 MOT discount',async()=>{
 const q=await offers();
 const booked=version=>bookingServicePrice({...body(q),service_estimate_version:version,customer_preferences:{parts:'mid_range'}},['Full Service','MOT'],secret);
 const tiered=Math.ceil(q.totalPence*115/50000)*5;
 assert.equal(booked(2).approximateCost,tiered+59+60);
 assert.equal(booked(3).approximateCost,tiered+10+59+70);
 const currentTierPence=Math.ceil(q.totalPence*115/100);
 const decade=Math.floor(currentTierPence/1000)*1000;
 const currentTier=(decade+(currentTierPence-decade<=500?500:currentTierPence-decade<=900?900:1500))/100;
 assert.equal(booked(4).approximateCost,tiered+10+59+64);
 assert.equal(booked(5).approximateCost,currentTier+10+59+64);
 assert.ok(booked(3).snapshot.includes('£'+(tiered+10).toFixed(2)+' estimated including VAT.'));
});

test('the brake-fluid selector is optional, keeps the three requested choices, and binds to one registration',()=>{
 const html=readFileSync(new URL('../../website/booking/index.html',import.meta.url),'utf8');
 const {document}=parseHTML('<div id="root"></div>');
 const state={form:{job_types:['Service'],service_choice:'Full Service',registration:'AB12 CDE'}};
 let refreshes=0;const root={state,document,VectaRetailRates:globalThis.VectaRetailRates,esc:String,confirmedEvServiceVehicle:()=>false,refreshServicePrices:()=>refreshes++,renderActions(){}};
 vm.createContext(root);
 vm.runInContext(html.slice(html.indexOf('function brakeFluidEligible(){'),html.indexOf('function serviceOptionsHtml(){')),root);
 document.querySelector('#root').innerHTML=root.brakeFluidHtml();
 assert.doesNotMatch(document.querySelector('#root').textContent,/Estimate includes VAT/i);
 assert.equal(root.brakeFluidChoice(),'');
 const select=document.querySelector('[data-brake-fluid]');
 assert.deepEqual([...select.querySelectorAll('option')].map(x=>x.textContent),['Choose an option','Yes, please replace','No, thank you','Replace if moisture content is above 2.5%']);
 root.bindBrakeFluid();
 for(const [choice,amount] of [['replace',6000],['check',0],['none',0]]){
  select.querySelector('[value="'+choice+'"]').selected=true;
  select.onchange();
  assert.equal(root.brakeFluidChoice(),choice);
  assert.equal(root.brakeFluidAddedPence(),amount);
 }
 assert.equal(refreshes,3);
 state.form.registration='XY12 XYZ';assert.equal(root.brakeFluidChoice(),'');
 state.form.job_types=['MOT'];assert.equal(root.brakeFluidHtml(),'');
});
