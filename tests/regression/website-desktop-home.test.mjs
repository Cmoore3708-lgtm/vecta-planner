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
   if(url.origin==='https://jywufozycuwuoshlulwl.supabase.co'&&url.pathname==='/functions/v1/website-content-public'){
    return route.fulfill({json:{content:{heroTitle:page.viewportSize()?.width<=768?'Finally, a garage service you’ve been waiting for':'Finally, the garage service you’ve been waiting for',heroSubtitle:'Trusted with the NMUK fleet for over 30 years.'}}});
   }
   if(url.origin!==origin || /admin-website|analytics|beacon|telemetry/i.test(url.pathname) || route.request().method()!=='GET')return route.abort();
   if(url.pathname==='/booking')return route.fulfill({body:'Booking destination'});
   const file=path.join(web,url.pathname==='/'?'index.html':url.pathname);
   if(file.startsWith(web+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
   return route.fulfill({status:404});
  });
  for(const [width,desktop] of [[1440,true],[1024,true],[1023,false],[820,false],[768,false],[390,false],[320,false]]){
   await page.setViewportSize({width,height:900});
   const contentResponse=page.waitForResponse(response=>new URL(response.url()).pathname==='/functions/v1/website-content-public');
   await page.goto(origin,{waitUntil:'load'});
   await contentResponse;
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   const tagline=page.getByRole('heading',{level:1,name:'Finally, the Garage Service you’ve been waiting for',exact:true});
   assert.equal(await tagline.isVisible(),true);
   const titleStyle=await tagline.evaluate(el=>{
    const box=el.getBoundingClientRect(),photo=document.querySelector('.heroPhoto').getBoundingClientRect(),style=getComputedStyle(el);
    return {align:style.textAlign,font:parseFloat(style.fontSize),offset:Math.abs((box.left+box.right-photo.left-photo.right)/2),
      fits:el.scrollWidth<=el.clientWidth+1};
   });
   assert.equal(titleStyle.align,'center');
   assert.ok(titleStyle.font>Math.min(50,Math.max(24,width*.056))&&titleStyle.offset<=1&&titleStyle.fits,JSON.stringify({width,titleStyle}));
   const promise=page.getByText('We fix your car while you’re at work.',{exact:true});
   assert.equal(await promise.isVisible(),true);
   assert.equal(await promise.count(),1);
   assert.equal(await page.getByText('ON-SITE AT NMUK',{exact:true}).count(),0);
   assert.equal(await page.getByText('Convenient on-site workshop',{exact:true}).count(),0);
   assert.equal(await page.getByText('We’re On site here at NMUK.',{exact:true}).isVisible(),true);
   assert.equal(await page.locator('[data-home-type="MOT"] p').textContent(),'Carried out at another garage');
   assert.equal(await page.locator('[data-home-type="Other"] p').textContent(),'Repairs and fault-finding.');
   assert.equal(await page.locator('#how .step p').first().textContent(),'Enter your reg. Tell us what you need');
   assert.equal(await page.locator('#how .step p').last().textContent(),'Collect your car when you finish your shift');
   assert.equal(await page.getByText('Earn up to 5% back on eligible paid work',{exact:true}).isVisible(),true);
   assert.equal(await page.getByText('We’ve been trusted with the NMUK fleet for over 30 years.',{exact:true}).isVisible(),true);
   const img=page.locator('.heroPhoto');
   const geometry=await img.evaluate(el=>{
    const photo=el.getBoundingClientRect(),copy=el.parentElement.querySelector('.heroLead').getBoundingClientRect();
    const title=document.querySelector('#adminHeroTitle').getBoundingClientRect();
    const lead=el.parentElement.querySelector('.heroLead'),style=getComputedStyle(lead);
    return {height:photo.height,photoTop:photo.top,photoBottom:photo.bottom,copyTop:copy.top,titleBottom:title.bottom,
      copyWidth:copy.width,photoWidth:photo.width,copyFont:parseFloat(style.fontSize),
      lines:Math.round((copy.height-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom))/parseFloat(style.lineHeight)),
      noOverflow:lead.scrollWidth<=lead.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth,
      visible:el.complete&&el.naturalWidth>0,tint:getComputedStyle(el.parentElement,'::after').content,
      hasBookingRow:getComputedStyle(document.querySelector('#top')).gridTemplateAreas.includes('booking')};
   });
   assert.ok(geometry.visible);
   assert.ok(geometry.titleBottom<=geometry.photoTop&&geometry.photoBottom<=geometry.copyTop,JSON.stringify({width,geometry}));
   assert.ok(geometry.copyWidth>=geometry.photoWidth-1&&geometry.copyFont>=(desktop?46:27)&&geometry.noOverflow,JSON.stringify({width,geometry}));
   // Keep the larger copy readable even when the device has a wider fallback font.
   assert.ok(geometry.lines<=(width<=390?3:2),JSON.stringify({width,geometry}));
   assert.equal(geometry.tint,'none');
   assert.equal(await page.locator('.bookingRegInput:visible').count(),desktop?1:2);
   assert.equal(await page.locator('#heroRegistration').isVisible(),true);
   assert.equal(await page.locator('#top .final').isVisible(),!desktop);
   assert.equal(await page.locator('#location').isVisible(),true);
   if(desktop){
    assert.ok(geometry.height>=420,JSON.stringify({width,geometry}));
    assert.equal(geometry.hasBookingRow,false);
   }else if(width===390){
    assert.ok(geometry.height/390>.55,JSON.stringify({width,geometry}));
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
