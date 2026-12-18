import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

for(const path of ['public/booking.html','website/booking/index.html'])test(path+' preserves service controls, combined total and bonus artwork across delayed prices',async()=>{
 const source=fs.readFileSync(path,'utf8');
 let price='Pending', actionRefreshes=0;
 const picker=()=>'<div class="service-picker"><div class="service-options"><button data-service-choice="Full Service"><span class="service-compact-price">'+price+'</span></button></div><section class="service-extra-strip"><div class="service-extra-title">Spark plugs</div><select><option selected>Check first</option></select></section><p class="service-live-price-status">'+price+'</p></div>';
 const {document}=parseHTML('<main>'+picker()+'<div data-booking-total></div><div data-booking-bonus><img src="phone"><strong>Pending</strong></div><button id="send" disabled>Request booking</button></main>');
 const ctx={document,valid:()=>price!=='Pending',renderActions(){actionRefreshes++;document.getElementById('send').disabled=false;},state:{step:5,form:{job_types:['MOT','Service'],service_choice:'Full Service',registration:'TEST'}},bookingSubmitting:false,brakeFluidAddedPence:()=>0,brakeFluidReviewHtml:()=>'',window:{},serviceOptionsHtml:picker,liveServiceQuote:()=>price==='Pending'?null:{totalPence:18500},serviceGuidePrices:()=>null,serviceEngineSize:()=>null,servicePriceState:{status:'loading'},serviceExtraAddedPence:()=>0,tyreMoney:pence=>'£'+pence/100,esc:String,vectaBookingBonusContent:pence=>'<img src="phone"><strong>£'+(pence/100).toFixed(2)+'</strong>'};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync('public/js/vecta-retail-rates.js','utf8'),ctx);ctx.VectaRetailRates=ctx.window.VectaRetailRates;
 vm.runInContext(fs.readFileSync('public/js/vecta-loyalty-rates.js','utf8'),ctx);
 vm.runInContext(source.slice(source.indexOf('function serviceEstimatePence'),source.indexOf('function guideServicePence')),ctx);
 vm.runInNewContext(source.slice(source.indexOf('function updatePriceNode'),source.indexOf('function liveServiceQuote'))+source.slice(source.indexOf('function refreshBookingTotal'),source.indexOf('function pricingHtml')),ctx);
 vm.runInNewContext(source.slice(source.indexOf('function estimateCost()'),source.indexOf('function recommendationsHtml()'))+source.slice(source.indexOf('function bookingTotal()'),source.indexOf('\n}',source.indexOf('function bookingTotalContent()'))+2),ctx);
 const selectors=['select','.service-live-price-status','[data-booking-bonus] img','#send','.service-compact-price'];
 const before=selectors.map(selector=>document.querySelector(selector));
 ctx.refreshServicePrices();await Promise.resolve();price='£185';ctx.refreshServicePrices();ctx.refreshServicePrices();
 assert.equal(actionRefreshes,1);assert.equal(document.querySelector('#send').disabled,false);
 assert.deepEqual(selectors.map(selector=>document.querySelector(selector)),before);
 assert.equal(document.querySelector('.booking-total-amount').textContent,'£259');
 assert.equal(document.querySelector('[data-booking-bonus] strong').textContent,'£12.95');
 assert.equal(document.querySelector('.service-compact-price').textContent,'£185');
});
