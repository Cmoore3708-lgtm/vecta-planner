import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import {bookingIsTyreOnly,estimatedBookingBonus,bookingBonusPence,portalSnapshot} from '../../lib/customer-portal.js';

const quote=(pence,types=['Full Service'],extras={})=>({request:{approximate_cost:pence/100,job_types:types,work_required:'Service price agreed: £200 including VAT.',...extras}});
test('bonus estimate uses verified credit against the amount expected to be paid',()=>{
 assert.deepEqual(estimatedBookingBonus(quote(20000),{heldPence:1500}),{bonus_pence:925,basis:'after_credit',credit_pence:1500});
 assert.equal(estimatedBookingBonus(quote(20000),{heldPence:1500,usablePence:500}).bonus_pence,975);
 assert.equal(estimatedBookingBonus(quote(20000)).bonus_pence,1000);
 assert.deepEqual(estimatedBookingBonus(quote(20000),{invoice:{total:185}}),{bonus_pence:925,basis:'invoice',credit_pence:0});
 const revised={...quote(20000),job:{amount_quoted:240,vat_mode:'inc_vat',status:'booked',job_type:'Full Service'}};
 assert.equal(estimatedBookingBonus(revised,{heldPence:1500}).bonus_pence,1125);
});
test('a bonus estimate never deducts MOT fees or assumes a pending price',()=>{
 assert.deepEqual(estimatedBookingBonus(quote(7500,['MOT'],{customer_preferences:{mot_package_pence:7500}}),{heldPence:1500}),{bonus_pence:375,basis:'before_credit',credit_pence:0});
 assert.equal(estimatedBookingBonus(quote(20000,['Full Service','MOT'],{customer_preferences:{mot_package_pence:7000}}),{heldPence:15000}).credit_pence,12999);
 assert.equal(estimatedBookingBonus(quote(20000,['Full Service','MOT']),{heldPence:1500}).basis,'before_credit');
 assert.equal(estimatedBookingBonus(quote(15000,['Other']),{heldPence:1500}).basis,'before_credit');
});
test('public homepage offers optional installation and a separate browser portal',()=>{
 const {document}=parseHTML(readFileSync('website/index.html','utf8'));
 const promo=document.querySelector('.vectaGarageTile--public');
 assert.equal(promo.querySelector('h2').textContent,'Your Garage');
 const install=new URL(promo.querySelector('.garageTileInstall').getAttribute('href'),'https://www.vectamotors.co.uk');
 assert.equal(install.searchParams.get('setup'),'1');
 const browser=promo.querySelector('.garageTileBrowser');
 assert.match(browser.textContent,/Prefer not to install/);
 const url=new URL(browser.getAttribute('href'),'https://www.vectamotors.co.uk');
 assert.equal(url.searchParams.get('browser'),'1');
 assert.equal(url.searchParams.has('setup'),false);
 assert.equal(promo.querySelector('.garageTileBonus small').textContent,'Example balance');
 assert.match(promo.querySelector('.garageTileBonus strong').textContent,/£15.50/);
 assert.match(readFileSync('public/js/vecta-install-guide.js','utf8'),/Add to Home Screen\. If you see Open as Web App/);
});
test('homepage drop-off card uses the approved short wording and heading',()=>{
 const {document}=parseHTML(readFileSync('website/index.html','utf8'));
 const step=document.querySelectorAll('#how .step')[1];
 assert.equal(step.querySelector('h3').textContent,'Leave your car');
 assert.equal(step.querySelector('p').textContent,'Drop your car off before you start your shift');
});

test('mixed booking uses the fitted-tyre quote and calculates its share after a credit',()=>{
 const mixed=quote(10000,['Full Service','Tyres'],{work_required:'Service price agreed: £100 including VAT.\nFully fitted price: £100 per tyre; £100 total including VAT.'});
 assert.deepEqual(estimatedBookingBonus(mixed),{bonus_pence:750,basis:'before_credit',credit_pence:0});
 assert.deepEqual(estimatedBookingBonus(mixed,{heldPence:2000}),{bonus_pence:675,basis:'after_credit',credit_pence:2000});
 assert.equal(estimatedBookingBonus(quote(10000,['Full Service','Tyres'])).bonus_pence,null,'do not promise a rate on unpriced mixed work');
 assert.equal(estimatedBookingBonus({job:{job_type:'Tyres',work_required:'Fit two new tyres',amount_quoted:100}}).bonus_pence,250);
 assert.equal(estimatedBookingBonus({job:{job_type:'Tyres',amount_quoted:100}},{invoice:{total:100,lines:[{description:'1 × 205/55 R16',amount:100}]}}).bonus_pence,250);
});

test('an accepted website tyre booking with a missing quote shows its rate but no cash estimate',async()=>{
 const job={id:'12345678-1234-4234-8234-123456789012',registration:'QA12ABC',booking_date:'2027-01-07',status:'booked',job_type:'Tyres',amount_quoted:0,vat_mode:'inc_vat',work_required:'Tyre quantity: 2\nPrice to be confirmed.\n\nQuoted as £205 a corner.'};
 const request={job_types:['Tyres'],approximate_cost:null,work_required:job.work_required};
 assert.equal(bookingIsTyreOnly({job,request}),true);
 assert.equal(bookingBonusPence({job,request}),null);
 const portal=await portalSnapshot(async()=>[],{job,request});
 assert.equal(portal.booking.bonus_rate_percent,2.5);
 assert.equal(portal.booking.bonus_pence,null);
 assert.equal(portal.booking.estimate,'To be confirmed');
 assert.equal(bookingBonusPence({job:{...job,amount_quoted:410},request}),1025);
 assert.equal(bookingIsTyreOnly({job:{...job,job_type:'Tyres || Full Service'},request}),false);
});
