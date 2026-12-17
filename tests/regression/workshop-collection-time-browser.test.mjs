import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://collection-planner-fixture.test', storeKey='vecta_workshop_pro_v41_data';
const date='2026-12-16', manual='98c12951-734d-4091-b513-d9d563389410', website='98c12951-734d-4091-b513-d9d563389411';
function job(id,registration,source,time,note=''){
 return {id,registration,booking_source:source,source,technician:'Alfie',booking_date:date,drop_time:time,
 vehicle:'Example vehicle',status:'booked',card_type:'job',estimated_hours:1,job_type:'Brakes',customer_account:'Staff',
 customer_name:'Example Customer',amount_quoted:10,work_required:'Check the rear brakes',customer_note:note};
}
const fixture=[job(manual,'QA12ABC','Telephone','09:00','[[VECTA_BOOKING_TIME:fixed]]'),job(website,'QT34DEF','Website booking','11:00','Completion deadline: 16:15')];

test('staff collection time saves beside the source and displays on desktop, phone and mechanics', {
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const b=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const html=fs.readFileSync('index.html','utf8'), mechanicHtml=mechanicVariant(html);
 try{
  for(const [device,mechanics] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
   const c=await b.newContext({...devices[device],acceptDownloads:false,serviceWorkers:'block',timezoneId:'Europe/London'});
   const p=await c.newPage(), errors=[], alerts=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.on('dialog',async d=>{alerts.push(d.message());await d.accept()});
   await c.addInitScript(({storeKey,fixture,mechanics})=>{
    if(!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({settings:{mechanics:['Alfie','Chris']},
      jobs:fixture.map((j,i)=>mechanics&&i===0?{...j,customer_note:j.customer_note+'\n[[VECTA_COLLECTION_TIME:15:45]]'}:j)}));
   },{storeKey,fixture,mechanics});
   await c.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.origin!==origin||r.request().method()!=='GET')return r.abort();
    if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:mechanics?mechanicHtml:html});
    if(u.pathname.startsWith('/api/'))return r.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
    const f=path.resolve('public','.'+u.pathname);
    if(f.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});
    return r.fulfill({status:404,body:''});
   });
   await p.clock.setFixedTime(new Date(date+'T08:30:00Z'));
   await p.goto(origin);
   await p.waitForFunction(()=>typeof window.openJobModal==='function');
   const plannerCard=p.locator('[data-job-id="'+manual+'"], [data-open-job="'+manual+'"]').filter({visible:true}).first();
   const label=plannerCard.locator('.dashboardPickupBadge');
   if(mechanics){
    assert.equal(await label.textContent(),'Collection 15:45');
    await p.evaluate(id=>window.openJobModal(id),manual);
    assert.equal(await p.locator('#job_collection_time').isVisible(),false);
   }else{
    await p.evaluate(id=>window.openJobModal(id),manual);
    await p.getByRole('button',{name:'Booking details',exact:true}).click();
    const input=p.getByLabel('Collection time',{exact:true});
    assert.equal(await input.inputValue(),'');
    assert.ok(await input.evaluate(el=>el.closest('.field').previousElementSibling?.querySelector('#job_booking_source')));
    await input.fill('15:45');
    await p.locator('#saveJob').click();
    await p.waitForFunction(()=>!document.getElementById('jobModal').classList.contains('open'));
    const stored=()=>p.evaluate(({storeKey,manual})=>JSON.parse(localStorage.getItem(storeKey)).jobs.find(j=>j.id===manual),{storeKey,manual});
    const first=await stored();
    assert.match(first.customer_note,/\[\[VECTA_COLLECTION_TIME:15:45\]\]/);
    assert.equal(first.booking_source,'Telephone');assert.equal(first.drop_time,'09:00');
    await label.waitFor();
    assert.equal(await label.textContent(),'Collection 15:45');
    assert.ok(await label.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('[data-job-id],[data-open-job]').getBoundingClientRect();return a.left>=b.left&&a.right<=b.right&&a.top>=b.top&&a.bottom<=b.bottom}));
    const webCard=p.locator('[data-job-id="'+website+'"], [data-open-job="'+website+'"]').filter({visible:true}).first();
    assert.equal(await webCard.locator('.dashboardPickupBadge').textContent(),'Collection 16:15');
    await p.reload();
    await p.evaluate(id=>window.openJobModal(id),manual);
    await p.getByRole('button',{name:'Booking details',exact:true}).click();
    assert.equal(await input.inputValue(),'15:45');
    await input.fill('');
    await p.locator('#saveJob').click();
    await p.waitForFunction(()=>!document.getElementById('jobModal').classList.contains('open'));
    assert.doesNotMatch((await stored()).customer_note,/VECTA_COLLECTION_TIME/);
    assert.equal(await label.count(),0);
    await p.evaluate(id=>window.openJobModal(id),website);
    assert.equal(await p.locator('#job_collection_time').count(),0);
   }
   assert.deepEqual(alerts,mechanics?[]:Array(2).fill('Saved on this device only. The workshop server has not confirmed this change yet; it is queued for sync.'));assert.deepEqual(errors,[]);
   await c.close();
  }
 }finally{await b.close();}
});
