import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://vecta-service-switch.test',storeKey='vecta_workshop_pro_v41_data';
const job={id:'98c12951-734d-4091-b513-d9d563389007',registration:'QA12ABC',vehicle:'Nissan Qashqai',
  booking_date:'2026-12-15',drop_time:'08:00',technician:'Alfie',status:'booked',card_type:'job',
  estimated_hours:1,job_type:'Full Service || MOT',customer_account:'Staff',fuel_type:'HYBRID ELECTRIC',mileage:24307};
test('switching service sheet type recalculates health, retains findings and restarts the draft', {
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
  const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
  const built=process.env.VECTA_TEST_BUILT==='1',assets=built?'dist':'public';
  const main=fs.readFileSync(built?'dist/index.html':'index.html','utf8');
  const mechanic=built?fs.readFileSync('dist/mechanic.html','utf8'):mechanicVariant(main);
    for(const [device,isMechanic] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
  const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
      try{
      const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
      try{
        await context.addInitScript(({storeKey,job,origin})=>{
          if(location.origin===origin&&!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({settings:{mechanics:['Alfie']},jobs:[job]}));
        },{storeKey,job,origin});
        await context.route('**/*',async route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
          if(url.pathname==='/'||url.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:isMechanic?mechanic:main});
          if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
          const file=path.resolve(assets,'.'+url.pathname);
          return file.startsWith(path.resolve(assets)+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()
            ?route.fulfill({path:file}):route.fulfill({status:404,body:''});
        });
        const page=await context.newPage(),errors=[];
        page.on('pageerror',error=>errors.push(error.message));
        await page.clock.install({time:new Date(job.booking_date+"T10:00:00Z")});
        await page.goto(origin+(isMechanic?'/mechanic.html':'/'),{waitUntil:'load'});
        await page.waitForFunction(()=>typeof window.openJobModal==='function');
        // Record reinitialisation without making any Haynes requests.
        await page.evaluate(id=>{
          window.testHaynesMounts=[];
          // The separate job pricing and vehicle tools are not needed to test paperwork.
          window.VectaJobPricing.install=()=>{};window.initHaynesJobTools=()=>{};
          window.initHaynesServiceSheet=(sheet,reg,kind)=>window.testHaynesMounts.push([sheet.dataset.jobId,reg,kind]);
          window.openJobModal(id);
        },job.id);
        await page.locator('#openServiceSheet').click();
        const type=page.getByRole('combobox',{name:'Service sheet type'});
        await type.waitFor();
        const sheet=page.locator('#printSheet .servicePrint'),notes=sheet.locator('.ssNotesArea');
        const score=sheet.locator('#serviceHealthPercent');
        assert.equal(await sheet.locator('.ssDocumentTitle').textContent(),'Service Sheet',device);
        await sheet.locator('.ssRagDot.green[data-group="health0"]').click();
        await sheet.locator('.ssRagDot.red[data-group="health4"]').click();
        assert.equal(await score.textContent(),'50%',device);
        await notes.fill('Synthetic gearbox note');
        await type.selectOption('ev');
        assert.equal(await sheet.locator('.ssDocumentTitle').textContent(),'EV Service Sheet',device);
        assert.equal(await score.textContent(),'100%',device);
        assert.equal(await notes.textContent(),'Synthetic gearbox note',device);
        await type.selectOption('standard');
        assert.equal(await sheet.locator('.ssDocumentTitle').textContent(),'Service Sheet',device);
        assert.equal(await score.textContent(),'50%',device);
        assert.deepEqual(await page.evaluate(()=>window.testHaynesMounts),Array.from({length:3},()=>[job.id,job.registration,'service']));
        await notes.fill('Synthetic draft after switching');
        await page.locator('#servicePreviewControls .closePreview').click();
        await type.waitFor({state:'detached'});
        await page.evaluate(id=>window.openJobModal(id),job.id);
        await page.locator('#openServiceSheet').click();
        await type.waitFor();
        assert.equal(await notes.textContent(),'Synthetic draft after switching',device);
        assert.equal(await score.textContent(),'50%',device);
        assert.deepEqual(errors,[],device);
      }finally{await context.close();}
      }finally{await browser.close();}
    }
});
