import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

test('portal artwork persists above booking details and only reflects a car on the verified account',async()=>{
 const html=fs.readFileSync('public/app/home.html','utf8');
 const {document,window:dom}=parseHTML(html),$=id=>document.getElementById(id);
 const hero=$('portalHero'), art=$('portalHeroArt'), frame=$('currentBookingFrame'), suffix='x'.repeat(43);
 const first={id:'first',registration:'DEMO01',image_url:'https://www.haynespro-assets.com/workshop/images/111.svg',colour:'RED'};
 const second={id:'second',registration:'DEMO02',image_url:'https://www.haynespro-assets.com/workshop/images/222.svgz',colour:'BLUE'};
 const booking={id:'booking',registration:second.registration,date:'2035-12-08',portal_url:'/app/booking#test.'+suffix};
 let resolveStatus;
 const status=new Promise(resolve=>{resolveStatus=resolve;});
 const grid=$('vehicleGrid');
 grid.scrollTo=({left})=>{grid.scrollLeft=left;grid.dispatchEvent(new dom.Event('scroll'));};
 Object.defineProperty(grid,'clientWidth',{value:300});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const click=async selector=>{document.querySelector(selector).dispatchEvent(new dom.Event('click',{bubbles:true}));await flush();};
 $('modal').close=()=>{};
 vm.runInNewContext(fs.readFileSync('public/app/garage.js','utf8'),{
  document,window:{location:new URL('https://www.vectamotors.co.uk/app/home'),addEventListener(){},history:{replaceState(){}},VectaVehicleImage:{mount:async()=>{}}},
  navigator:{onLine:true,userAgent:'test'},matchMedia:()=>({matches:false}),localStorage:{getItem:()=> 'session',removeItem(){}},requestAnimationFrame:fn=>fn(),
  URL,URLSearchParams,AbortSignal,fetch:async(url,options)=>({ok:true,json:async()=>JSON.parse(options.body).action==='garage-status'?await status:{active:true}}),
 });
 assert.equal(hero.nextElementSibling.id,'view-current');
 assert.equal(hero.closest('#signin'),null);
 assert.equal(art.firstElementChild,null,'no customer artwork before authorization');
 const installArt=$('garageInstallCar');
 assert.match($('install').textContent,/^Install the Vecta App/);
 assert.equal($('garageInstallPreview').hidden,true);
 assert.equal(installArt.firstElementChild,null);
 assert.doesNotMatch($('garageInstallTile').textContent,/£15.50|Example balance/);
 assert.doesNotMatch(hero.textContent,/Always with you/);
 resolveStatus({vehicles:[first,second],current:[booking]});await flush();
 assert.equal($('signin').hidden,true);
 assert.equal(hero.closest('[hidden]'),null);
 assert.equal(frame.getAttribute('src'),'/app/booking#test.'+suffix);
 assert.equal(art.firstElementChild.dataset.vehicleSource,second.image_url);
 assert.equal(installArt.firstElementChild.dataset.vehicleSource,second.image_url);
 assert.equal(art.firstElementChild.dataset.registration,undefined);
 assert.equal(art.firstElementChild.hasAttribute('src'),false,'svg does not fetch its original URL');
 grid.children.forEach((node,i)=>Object.defineProperty(node,'offsetLeft',{value:318*i}));
 await click('[data-tab="garage"]');
 assert.equal(art.firstElementChild.dataset.vehicleSource,first.image_url);
 assert.equal(installArt.firstElementChild.dataset.vehicleSource,first.image_url);
 await click('#nextCar');
 assert.equal(art.firstElementChild.dataset.vehicleSource,second.image_url);
 await click('#signout');
 assert.equal(hero.closest('[hidden]'),null);
 assert.equal(art.firstElementChild,null,'sign-out clears private artwork');
 assert.equal(installArt.firstElementChild,null);
 assert.equal($('garageInstallPreview').hidden,true);
 assert.equal($('loyaltyAmount').textContent,'Up to 5%');
});

test('new portal script works with an older cached HTML shell lacking the artwork slot',async()=>{
 const html=fs.readFileSync('public/app/home.html','utf8').replace('<div id="portalHeroArt" aria-hidden="true"></div>','');
 const {document}=parseHTML(html),$=id=>document.getElementById(id);
 $('modal').close=()=>{};
 const vehicle={id:'first',registration:'DEMO01',image_url:'https://www.haynespro-assets.com/workshop/images/111.svg',colour:'RED'};
 vm.runInNewContext(fs.readFileSync('public/app/garage.js','utf8'),{
  document,window:{addEventListener(){}},navigator:{onLine:true,userAgent:'test'},
  matchMedia:()=>({matches:false}),localStorage:{getItem:()=> 'session'},requestAnimationFrame:fn=>fn(),
  URL,URLSearchParams,AbortSignal,fetch:async(url,options)=>({ok:true,json:async()=>JSON.parse(options.body).action==='garage-status'?{email:'owner@example.invalid',vehicles:[vehicle]}:{account_email:'owner@example.invalid',active:true,redemption_enabled:false,earned_bonus_pence:1250,paid_spend_pence:25000,pending_bookings:[],payments:[],terms:'5%'}}),
 });
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal($('status').textContent,'');
 assert.equal($('signedin').hidden,false);
 assert.equal($('loyaltyAmount').textContent,'£12.50');
 assert.equal($('garageInstallBalance').textContent,'£12.50');
});
