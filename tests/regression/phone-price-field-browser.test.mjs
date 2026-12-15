import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://vecta-planner-audit-system-simplification.test';
const storeKey='vecta_workshop_pro_v41_data';
const id='54c12951-734d-4091-b513-d9d56338c705';

test('phone price box is larger without moving below the invoice description',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const main=fs.readFileSync('index.html','utf8'),mechanic=mechanicVariant(main);
 const job={id,customer_account:'Staff',customer_name:'Example Customer',registration:'',
  technician:'Alfie',booking_date:'2026-12-16',drop_time:'09:00',status:'booked',estimated_hours:1,
  job_type:'Tyres',card_type:'job',work_required:'Supply & fit new Hankook tyre',amount_quoted:150,vat_mode:'inc_vat'};
 const seed={settings:{mechanics:['Alfie','Chris']},jobs:[job]};
 try{
  for(const profile of [{device:'iPhone 13',width:320},{device:'iPhone 13',width:390},{device:'iPhone 13',width:430},
    {device:'Desktop Chrome',width:1280},{device:'iPad (gen 7)',width:820,mechanics:true}]){
   const {device,width,mechanics}=profile;
   const context=await browser.newContext({...devices[device],viewport:{width,height:850},serviceWorkers:'block',timezoneId:'Europe/London'});
   try{
    await context.addInitScript(({storeKey,seed})=>{localStorage.setItem(storeKey,JSON.stringify(seed));},{storeKey,seed});
    await context.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin)return route.abort();
     if(url.pathname==='/'||url.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:mechanics?mechanic:main});
     if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
     const file=path.resolve('public','.'+url.pathname);
     if(file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
     return route.fulfill({status:404,body:''});
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.clock.setFixedTime(new Date(job.booking_date+'T10:00:00Z')); // Keep unrelated workshop reminders out of this layout test.
    await page.goto(origin+(mechanics?'/mechanic.html':'/'),{waitUntil:'load'});
    await page.locator('[data-job-id="'+id+'"]:visible,[data-open-job="'+id+'"]:visible').first().waitFor();
    await page.evaluate(id=>window.openJobModal(id),id);
    const amount=page.getByRole('spinbutton',{name:'Price (£)',exact:true}).first();
    if(mechanics){assert.equal(await page.evaluate(()=>window.VECTA_MECHANIC_DEPLOYMENT),true);assert.equal(await amount.isVisible(),false);continue;}
    await amount.waitFor();
    const layout=await amount.evaluate(input=>{
     const row=input.closest('.privatePricingRow');
     const r=row.getBoundingClientRect(),d=row.querySelector('.privatePriceDescription').getBoundingClientRect();
     const p=input.getBoundingClientRect(),b=row.querySelector('.privatePricingRemove').getBoundingClientRect();
     return {width:p.width,height:p.height,fontSize:parseFloat(getComputedStyle(input).fontSize),
      onRight:d.right<=p.left&&p.right<=b.left,overlapsVertically:p.top<d.bottom&&p.bottom>d.top,
      fits:r.left>=-1&&b.right<=r.right+1&&r.right<=innerWidth+1};
    });
    assert.ok(layout.onRight&&layout.overlapsVertically&&layout.fits,JSON.stringify({width,layout}));
    if(width<=700){
     assert.ok(layout.width>=95&&layout.height>=48&&layout.fontSize>=18,JSON.stringify({width,layout}));
     await amount.tap();
     assert.equal(await amount.evaluate(input=>document.activeElement===input),true);
    }else assert.ok(layout.height<48,'desktop size stays compact');
    await amount.fill('175');
    await page.waitForFunction(()=>document.querySelector('#privatePricingTotal')?.textContent.includes('175.00'));
    assert.equal(await amount.inputValue(),'175');
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});
