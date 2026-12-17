import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://saved-workshop-image.test';
const storeKey='vecta_workshop_pro_v41_data', registration='QA23CDE';
const job={id:'9bd440d2-14a7-40a9-8afb-489300000017',registration,vehicle:'Mercedes Citan',make:'Mercedes-Benz',model:'Citan',
 booking_date:'2026-12-17',drop_time:'08:00',technician:'Alfie',status:'booked',card_type:'job',estimated_hours:1,job_type:'Brakes',customer_account:'Staff',work_required:'Check brakes'};
const image={registration,make:'Mercedes-Benz',model:'Citan (W415)',imageUrl:'https://www.haynespro-assets.com/workshop/images/7654321.svgz',assigned:true};
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 65"><path fill="#9ba4af" d="M 5,45 L 16,18 L 105,18 L 115,45 L 115,55 L 5,55 Z"/><circle fill="#222" cx="30" cy="53" r="9"/><circle fill="#222" cx="90" cy="53" r="9"/></svg>';
test('mechanics use registration artwork once, then reopen the saved drawing without any image lookup or generic flash',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const source=mechanicVariant(fs.readFileSync('index.html','utf8'));
 try{
  const c=await browser.newContext({...devices['iPad (gen 7)'],timezoneId:'Europe/London',serviceWorkers:'block'});
  let release, reads=0, bytes=0, raw=0, vendor=0;
  const waiting=new Promise(r=>release=r);
  await c.addInitScript(({storeKey,job})=>{
    if(!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({settings:{mechanics:['Alfie','Chris']},jobs:[job]}));
  },{storeKey,job});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin)return r.abort();
   if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:source});
   if(u.pathname==='/api/supabase-config')return r.fulfill({json:{auditPreview:true}});
   if(u.pathname==='/api/vehicle-artwork'){
    reads++;assert.equal(u.searchParams.get('saved'),'1');assert.equal(u.searchParams.get('reg'),registration);
    await waiting;return r.fulfill({json:{status:'ARTWORK',vehicle:image}});
   }
   if(u.pathname==='/api/haynes-image'){
    if(u.searchParams.has('format')){raw++;return r.fulfill({contentType:'image/svg+xml',body:svg});}
    bytes++;return r.fulfill({json:{svg}});
   }
   if(u.pathname==='/api/haynes-vehicle'){vendor++;return r.fulfill({json:{status:'OFFLINE'}});}
   if(u.pathname.startsWith('/api/'))return r.fulfill({json:{}});
   const f=path.resolve('public','.'+u.pathname);
   return f.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f}):r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(10000);
  await p.clock.setFixedTime(new Date('2026-12-17T08:30:00Z'));
  await p.goto(origin);
  await p.waitForFunction(()=>typeof window.openJobModal==="function");
  await p.evaluate(({id,registration})=>{
   window.VECTA_AUDIT_PREVIEW=false;
   // The planner’s abbreviated label and the editor’s fuller model both
   // resolve the single saved registration record.
   window.VectaHaynesJobTools.readBookingDrawing({registration,make:'Mercedes',model:'Citan Van'});
   window.openJobModal(id);
  },{id:job.id,registration});
  const picture=p.locator('.jobCardHeaderVehicle');
  await picture.waitFor();
  assert.equal(await picture.locator('svg').count(),0,'no generic placeholder while saved registration is loading');
  release();
  await picture.locator('img[data-vehicle-ready="1"]').waitFor();
  assert.equal(await picture.locator('img').getAttribute('data-vehicle-source'),image.imageUrl);
  assert.equal(reads,1,'planner and editor share the saved-record read');assert.equal(bytes,1,'the image bytes are fetched once');assert.equal(raw,0,'no raw image request before the cache check');assert.equal(vendor,0,'no supplier lookup for an assigned image');
  await p.reload();
  await p.evaluate(id=>{window.VECTA_AUDIT_PREVIEW=false;window.openJobModal(id);},job.id);
  await picture.locator('img[data-vehicle-ready="1"]').waitFor();
  assert.equal(await picture.locator('svg').count(),0);
  assert.equal(await picture.locator('img').getAttribute('data-vehicle-source'),image.imageUrl);
  assert.equal(reads,1,'planner and editor share the saved-record read');assert.equal(bytes,1,'the image bytes are fetched once');assert.equal(raw,0,'no raw image request before the cache check');assert.equal(vendor,0,'no supplier lookup for an assigned image');
  await c.setOffline(true);
  await p.evaluate(id=>window.openJobModal(id),job.id);
  await picture.locator('img[data-vehicle-ready="1"]').waitFor();
  assert.equal(await picture.locator('img').getAttribute('data-vehicle-source'),image.imageUrl);
  assert.equal(reads,1,'planner and editor share the saved-record read');assert.equal(bytes,1,'the image bytes are fetched once');assert.equal(raw,0,'no raw image request before the cache check');assert.equal(vendor,0,'no supplier lookup for an assigned image');
  await c.close();
 }finally{await browser.close();}
});
