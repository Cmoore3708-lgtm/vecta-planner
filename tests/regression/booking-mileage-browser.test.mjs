import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const origin='https://mileage-fixture.test';
test('saved mileage survives Service reselection, optional service offer and level changes, but not a new vehicle',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:90000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 try{
  for(const [device,entry] of [['iPhone 13','website/booking/index.html'],['Desktop Chrome','public/booking.html']]){
   const context=await browser.newContext({...devices[device],serviceWorkers:'block'});
   try{
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin!==origin)return route.abort();
     if(u.pathname==='/booking')return route.fulfill({contentType:'text/html',path:path.resolve(entry)});
     if(u.pathname==='/api/vehicle-lookup')return route.fulfill({json:{make:'FORD',model:'FOCUS',vehicle:'Ford Focus',fuelType:'PETROL',engineSize:1498,motExpiryDate:'2027-05-12',advisories:[]}});
     if(u.pathname==='/api/website-booking')return route.abort();
     if(u.pathname.startsWith('/api/'))return route.fulfill({json:{}});
     if(route.request().method()!=='GET')return route.abort();
     const file=['website','public'].map(root=>path.resolve(root,'.'+u.pathname)).find(f=>fs.existsSync(f)&&fs.statSync(f).isFile());
     return file?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    const page=await context.newPage();page.setDefaultTimeout(12000);
    await page.goto(origin+'/booking?reg=QA12ABC&types=MOT&transfer=1');
    const service=page.locator('[data-type="Service"]'),modal=page.locator('#serviceMileageDialog[open]'),mileage=page.locator('[data-field="mileage"]'),save=page.locator('[data-save-service-mileage]'),interim=page.locator('[data-service-choice="Oil & Filter Change"]'),full=page.locator('[data-service-choice="Full Service"]');
    await service.waitFor();
    await service.click();await modal.waitFor();
    await mileage.evaluate(el=>{el.value='35000';el.dispatchEvent(new Event('input',{bubbles:true}));});await save.click();await modal.waitFor({state:'hidden'});
    await interim.click();assert.equal(await modal.count(),0);
    assert.match(await page.locator('.service-mileage-summary').textContent(),/35,000/);
    await full.click();assert.equal(await modal.count(),0);
    await service.click();assert.equal(await service.getAttribute('aria-pressed'),'false');
    await service.click();assert.equal(await service.getAttribute('aria-pressed'),'true');assert.equal(await modal.count(),0);
    await full.click();assert.match(await page.locator('.service-mileage-summary').textContent(),/35,000/);
    await page.locator('[data-edit-service-mileage]').click();await modal.waitFor();assert.equal(await mileage.inputValue(),'35000');
    await page.locator('[data-mileage-unknown]').check();await save.click();await modal.waitFor({state:'hidden'});
    assert.match(await page.locator('.service-mileage-summary').textContent(),/Unknown/);
    await service.click();await page.getByRole('button',{name:'Add a service and save £5'}).click();assert.equal(await modal.count(),0);
    await interim.click();assert.match(await page.locator('.service-mileage-summary').textContent(),/Unknown/);
    await page.locator('#back').click();
    const plate=page.locator('[data-field="registration"]');await plate.evaluate(el=>{el.value='QA13ABC';el.dispatchEvent(new Event('input',{bubbles:true}));});await plate.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})));
    await page.waitForFunction(()=>state.lookup==='success');
    if(await page.locator('[data-field=registration]').isVisible())await page.locator('#next').click();
    await service.waitFor();await modal.waitFor();assert.equal(await mileage.inputValue(),'');
    assert.equal(await page.locator('[data-mileage-unknown]').isChecked(),false);
    assert.equal(await save.isEnabled(),false);
    await mileage.evaluate(el=>{el.value='42000';el.dispatchEvent(new Event('input',{bubbles:true}));});await save.click();await modal.waitFor({state:'hidden'});
    await full.click();assert.match(await page.locator('.service-mileage-summary').textContent(),/42,000/);
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});
