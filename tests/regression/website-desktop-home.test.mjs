import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const web=path.resolve('website');
const origin='https://vecta-home-layout.test';

test('desktop homepage has a tall unobstructed workshop photo and only one working registration form',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:60000
},async()=>{
 const {chromium}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox',...(process.env.VECTA_CHROME_BIN?['--disable-dev-shm-usage','--disable-gpu','--no-zygote']:[])]});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!==origin)return route.fulfill({json:{}});
   if(url.pathname==='/booking')return route.fulfill({body:'Booking destination'});
   const file=path.join(web,url.pathname==='/'?'index.html':url.pathname);
   if(file.startsWith(web+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
   return route.fulfill({status:404});
  });
  for(const [width,desktop] of [[1440,true],[1024,true],[1023,false],[390,false]]){
   await page.setViewportSize({width,height:900});
   await page.goto(origin,{waitUntil:'load'});
   const img=page.locator('.heroPhoto');
   const geometry=await img.evaluate(el=>{
    const photo=el.getBoundingClientRect(),copy=el.parentElement.querySelector('.eyebrow').getBoundingClientRect();
    const title=document.querySelector('#adminHeroTitle').getBoundingClientRect();
    return {height:photo.height,bottom:photo.bottom,copy:copy.top,title:title.top,
      visible:el.complete&&el.naturalWidth>0,tint:getComputedStyle(el.parentElement,'::after').content,
      hasBookingRow:getComputedStyle(document.querySelector('#top')).gridTemplateAreas.includes('booking')};
   });
   assert.ok(geometry.visible);
   assert.equal(await page.locator('.bookingRegInput:visible').count(),desktop?1:2);
   assert.equal(await page.locator('#heroRegistration').isVisible(),true);
   assert.equal(await page.locator('#top .final').isVisible(),!desktop);
   assert.equal(await page.locator('#location').isVisible(),true);
   if(desktop){
    assert.ok(geometry.height>=420&&geometry.copy>=geometry.bottom&&geometry.title>=geometry.copy,JSON.stringify({width,geometry}));
    assert.equal(geometry.tint,'none');
    assert.equal(geometry.hasBookingRow,false);
   }else if(width===390){
    assert.ok(geometry.copy>=geometry.bottom&&geometry.height/390>.55,JSON.stringify({width,geometry}));
   }
  }
  await page.setViewportSize({width:1440,height:900});
  await page.goto(origin,{waitUntil:'load'});
  await page.locator('[data-home-type="MOT"]').click();
  await page.locator('#heroRegistration').fill('AB12 CDE');
  await Promise.all([page.waitForURL(url=>url.pathname==='/booking'),page.locator('#heroRegistration').press('Enter')]);
  const destination=new URL(page.url());
  assert.equal(destination.searchParams.get('reg'),'AB12CDE');
  assert.equal(destination.searchParams.get('types'),'MOT');
  assert.equal(destination.searchParams.get('transfer'),'1');
 }finally{await browser.close();}
});
