import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const origin='https://mot-only-fixture.test',date='2027-01-05';
test('MOT-only booking needs no offer dismissal or unrelated repair decision',{
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
  const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
  for(const device of ['iPhone 13','Desktop Chrome']){
    const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
    try{
      const context=await browser.newContext({...devices[device],serviceWorkers:'block'});
      const payloads=[];
      await context.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin!==origin)return route.abort();
        if(u.pathname==='/booking')return route.fulfill({contentType:'text/html',path:path.resolve('website/booking/index.html')});
        if(u.pathname==='/api/vehicle-lookup')return route.fulfill({json:{make:'FORD',model:'FOCUS',vehicle:'Ford Focus',fuelType:'PETROL',engineSize:1498,motExpiryDate:'2027-05-12',advisories:[]}});
        if(u.pathname==='/api/availability')return route.fulfill({json:{slots:[{date,time:'08:00',technician:'Chris'}]}});
        if(u.pathname==='/api/website-booking'){payloads.push(route.request().postDataJSON());return route.fulfill({json:{ok:true,date,request_id:'SYNTHETIC-BOOKING'}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{}});
        if(route.request().method()!=='GET')return route.abort();
        const file=['website','public'].map(root=>path.resolve(root,'.'+u.pathname)).find(f=>fs.existsSync(f)&&fs.statSync(f).isFile());
        return file?route.fulfill({path:file}):route.fulfill({status:404,body:''});
      });
      const page=await context.newPage();
      page.setDefaultTimeout(12000);
      await page.clock.install({time:new Date('2026-12-16T10:00:00Z')});
      const load=()=>page.goto(origin+'/booking?reg=QA12ABC&types=MOT&transfer=1');
      await load();
      const offer=page.getByRole('button',{name:'Add a service and save £5'});
      await offer.waitFor();
      assert.equal(await page.locator('.parts-choice,.other-work-options,.mot-notice-backdrop').count(),0,device);
      assert.equal(await page.getByText('Add a note (optional)',{exact:true}).isVisible(),true,device);
      // The optional service offer still leads to the service path and its mileage prompt.
      await offer.click();
      await page.locator('#serviceMileageDialog[open]').waitFor();
      assert.equal(await page.locator('[data-type="Service"]').getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.parts-choice').count(),1);
      await load();
      await offer.waitFor();
      await page.locator('#next').click();
      await page.locator('[data-mot-date]').first().click();
      const time=page.getByLabel('Collection time'),note=page.locator('.collection-key-note');
      await time.selectOption('16:00');
      assert.equal(await note.isVisible(),false,device);
      await time.selectOption('16:30');
      assert.equal(await note.isVisible(),true,device);
      assert.match(await note.textContent(),/we will confirm how to collect your keys/);
      assert.doesNotMatch(await time.textContent(),/leave the keys/i);
      await page.locator('#next').click();
      for(const [k,v] of [['customer_name','Synthetic Test'],['phone','07700900001'],['email','fixture@example.invalid']])
        await page.locator('[data-field="'+k+'"]').fill(v);
      await page.locator('#next').click();
      const send=page.getByRole('button',{name:'Request booking'});
      await send.waitFor();
      assert.equal(await page.locator('.repair-choice,.review-parts,.mini-valet-offer[open]').count(),0,device);
      assert.equal(await send.isEnabled(),true,device);
      await page.getByRole('button',{name:'Mini valet · £30 (optional)'}).click();
      await page.locator('.mini-valet-offer[open] [data-mini-valet]').check();
      assert.equal(await page.locator('.booking-total-amount').textContent(),'£99');
      assert.match(await page.locator('[data-booking-bonus] .bonusInstall').textContent(),/up to 5% back.*Tyres earn 2\.5%/);
      assert.equal(await page.locator('[data-booking-bonus] .bonusAmount').textContent(),'£4.95');
      await send.click();
      await page.getByText('Booking request received',{exact:true}).waitFor();
      assert.match(await page.locator('.receipt-install .bonusInstall').textContent(),/up to 5% back.*Tyres earn 2\.5%/);
      assert.equal(await page.locator('.receipt-install .bonusAmount').textContent(),'£4.95');
      assert.equal(payloads.length,1);
      assert.equal(payloads[0].customer_preferences.serious_repairs,'book_later');
      assert.equal(payloads[0].completion_deadline,'16:30');
      assert.deepEqual(payloads[0].job_types,['MOT']);
      assert.equal(payloads[0].mini_valet,true);
    }finally{await browser.close();}
  }
});
