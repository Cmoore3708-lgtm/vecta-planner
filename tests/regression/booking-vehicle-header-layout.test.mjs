import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {parseHTML} from 'linkedom';

const booking=fs.readFileSync('website/booking/index.html','utf8');
const theme=fs.readFileSync('website/assets/workshop-theme.css','utf8');
const document=parseHTML(booking).document;
const styles=[...document.querySelectorAll('style,link[rel="stylesheet"]')].map(node=>
 node.localName==='style'?node.outerHTML:(node.getAttribute('href').startsWith('/assets/workshop-theme.css')?'<style>'+theme+'</style>':'')).join('');
const render=booking.slice(booking.indexOf('function haynesHtml()'),booking.indexOf('function refreshHaynes()'));
const cutout='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 310"><path fill="silver" d="M45 213h390v-91H333l-50-49H148l-63 49H45z"/><circle cx="135" cy="211" r="38"/><circle cx="356" cy="211" r="38"/></svg>');

test('booking plate and wrapped vehicle details stay together beside the cutout on PC and above it on phone',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:45000
},async()=>{
 const {chromium}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox',...(process.env.VECTA_CHROME_BIN?['--disable-dev-shm-usage','--disable-gpu','--no-zygote']:[])]});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>route.abort());
  for(const [width,step,withCar] of [[1280,2,true],[820,1,true],[390,2,true],[320,2,true],[1280,2,false]]){
   await page.setViewportSize({width,height:900});
   await page.setContent('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+
    '<main class="shell"><div id="app" class="card"><div class="step '+(step>1?'later-step':'')+'"><div class="vehicle-photo"></div></div></div></main>');
   await page.evaluate(({step,render,cutout,withCar})=>{
    const state={step,lookup:'success',form:{registration:'AB12CDE',vehicle_colour:'Silver'}};
    const esc=v=>String(v??'').replace(/[<>&"]/g,a=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[a]));
    const vehicleFactsHtml=()=>'<div class="vehicle-summary-meta"><span>Engine<b>2,000cc (2.0L)</b></span></div>';
    const haynesState={status:'matched',vehicle:{vehicle:'VOLKSWAGEN Golf VII (5G, BE, BA, BV, BQ) GTD',make:'Volkswagen',model:'Golf VII',engineCode:'2.0 TDI',modelYears:'2013–2017',imageUrl:withCar?cutout:''}};
    if(step===1)document.querySelector('.step').insertAdjacentHTML('beforeend','<div class="vehicle-top"><div class="registration-column"><div class="reg-wrap"><span class="reg-band">GB</span><input class="reg" value="AB12CDE"></div></div></div>');
    eval(render+'\ndocument.querySelector(".vehicle-photo").innerHTML=haynesHtml();alignVehicleHeader();');
    const img=document.querySelector('.haynes-image img');
    if(img)img.dataset.vehicleReady='1';
   },{step,render,cutout,withCar});
   const position=await page.locator('.haynes-vehicle').evaluate(el=>{
    const details=el.querySelector(':scope > div'), plate=details.querySelector('.reg-wrap').getBoundingClientRect(),
     title=details.querySelector(':scope > b').getBoundingClientRect(),image=el.querySelector('figure'),img=image?.querySelector('img'),photo=image?.getBoundingClientRect(),box=el.getBoundingClientRect();
    return {first:details.firstElementChild.classList.contains('vehicle-top'),below:Math.round(title.top-plate.bottom),
     indent:Math.abs(title.left-plate.left),side:photo?photo.left>=title.right-1:null,
     stacked:photo?photo.top>=details.getBoundingClientRect().bottom-1:null,
     overflow:box.right>innerWidth+1||el.scrollWidth>el.clientWidth+1,
     transparent:img?getComputedStyle(img).backgroundColor==='rgba(0, 0, 0, 0)':null};
   });
   assert.ok(position.first&&position.below>=-1&&position.below<=20&&position.indent<=1&&!position.overflow,JSON.stringify({width,step,position}));
   if(withCar)assert.ok(position.transparent&&(width>480?position.side:position.stacked),JSON.stringify({width,step,position}));
  }
 }finally{await browser.close();}
});
