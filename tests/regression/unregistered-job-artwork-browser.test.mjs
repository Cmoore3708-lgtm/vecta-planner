import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://vecta-planner-audit-system-simplification.test';
const storeKey='vecta_workshop_pro_v41_data';
const asset='https://www.haynespro-assets.com/workshop/images/319106279.svgz';
const jobId='54c12951-734d-4091-b513-d9d56338c701';
const otherId='54c12951-734d-4091-b513-d9d56338c702';
const legacyId='54c12951-734d-4091-b513-d9d56338c703';
const legacyArtwork={registration:'AB12CDE',make:'POLESTAR',model:'2',colour:'Blue',imageUrl:'https://www.haynespro-assets.com/workshop/images/319069984.svgz'};
const sampleSvg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 210 130"><rect width="210" height="100"/></svg>';

test('a saved unregistered Qashqai appears on the job card and only its own planner card',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const main=fs.readFileSync('index.html','utf8'),mechanic=mechanicVariant(main);
 const today='2026-12-15';
 const job={id:jobId,customer_account:'Staff',customer_name:'Synthetic Customer',registration:'',technician:'Alfie',booking_date:today,drop_time:'09:00',
  status:'booked',estimated_hours:1,job_type:'General',card_type:'job',work_required:'Inspect trim',customer_note:'Keep this note'};
 const seed={settings:{mechanics:['Alfie','Chris']},jobs:[job,{...job,id:otherId,drop_time:'10:00'},
  {...job,id:legacyId,registration:legacyArtwork.registration,drop_time:'11:00',vehicle:'POLESTAR POLESTAR 2 PLUS EV FWD'}]};
 try{
  for(const [device,mechanics] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
   const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
   try{
    await context.addInitScript(({storeKey,seed,legacyArtwork})=>{
     if(!localStorage.getItem('seed-unregistered-artwork')){localStorage.setItem(storeKey,JSON.stringify(seed));localStorage.setItem('vecta_haynes_artwork_v1',JSON.stringify([legacyArtwork]));localStorage.setItem('seed-unregistered-artwork','1');}
    },{storeKey,legacyArtwork,seed:mechanics?{...seed,jobs:[{...job,customer_note:'Keep this note\n[[VECTA_JOB_ARTWORK:'+encodeURIComponent(JSON.stringify({make:'Nissan',model:'Qashqai (J12)',imageUrl:asset,colour:'Blue'}))+']]'},...seed.jobs.slice(1)]}:seed});
    const lookups=[];
    await context.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin)return route.abort();
     if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:mechanics?mechanic:main});
     if(url.pathname==='/api/haynes-image')return url.searchParams.has('format')?route.fulfill({contentType:'image/svg+xml',body:sampleSvg}):route.fulfill({json:{svg:sampleSvg}});
     if(url.pathname.startsWith('/api/')){
      if(/haynes-vehicle|vehicle-artwork/.test(url.pathname))lookups.push(url.pathname);
      return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
     }
     const file=path.resolve('public','.'+url.pathname);
     if(file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
     return route.fulfill({status:404,body:''});
    });
    const page=await context.newPage(),errors=[];
    await page.clock.setFixedTime(new Date(today+'T10:00:00Z')); // Outside the workshop reminder windows.
    page.on('pageerror',error=>errors.push(error.message));
    const plannerCard=id=>page.locator('[data-job-id="'+id+'"]:visible,[data-open-job="'+id+'"]:visible').first();
    const open=async id=>{
     const card=plannerCard(id);
     await card.waitFor({timeout:10000});
     await page.evaluate(id=>window.openJobModal(id),id);
    };
    const picker=page.locator('#fleetColourPicker'),picture=page.locator('.jobCardHeaderVehicle');
    await page.goto(origin,{waitUntil:'load'});
    const polestar=()=>plannerCard(legacyId).locator('img[data-haynes-source$="319069984.svgz"]');
    await polestar().waitFor();assert.match(await plannerCard(legacyId).innerText(),/POLESTAR/);
    if(mechanics){
     await plannerCard(jobId).locator('img[data-haynes-source$="319106279.svgz"][data-colour="Blue"]').waitFor();
     assert.equal(await plannerCard(otherId).locator('img[data-haynes-source]').count(),0);
     await open(jobId);await picture.locator('img[data-vehicle-source$="319106279.svgz"]').waitFor();
     assert.deepEqual(lookups,[],device);assert.deepEqual(errors,[],device);continue;
    }
    await open(jobId);
    assert.equal(await picture.getAttribute('aria-label'),'Choose a vehicle image',device);
    assert.equal(await picture.locator('svg').count(),1);
    if(device==='Desktop Chrome'){await picture.focus();await page.keyboard.press('Enter');}else await picture.locator('svg').tap();
    await picker.getByRole('searchbox').fill('Qashqai (J12)');
    await picker.getByRole('button',{name:'Nissan Qashqai (J12)',exact:true}).click();
    await picker.getByRole('button',{name:'Blue',exact:true}).click();
    assert.equal(await picker.getByRole('button',{name:'Use this image'}).isEnabled(),true);
    const box=await picker.boundingBox();assert.ok(box.x>=0&&box.x+box.width<=(await page.evaluate(()=>innerWidth))+1,device);
    await picker.getByRole('button',{name:'Use this image'}).click();
    await picture.locator('img[data-vehicle-source$="319106279.svgz"]').waitFor();
    assert.equal(await page.locator('#job_registration').inputValue(),'');
    assert.equal(await page.locator('#job_make').inputValue(),'');
    const draft=await page.evaluate(()=>{const job={registration:'',customer_note:'Keep this note'};window.VectaHaynesJobTools.captureJobArtwork(document.querySelector('#jobModal'),job);return job;});
    assert.match(draft.customer_note,/Keep this note/);
    assert.match(decodeURIComponent(draft.customer_note),new RegExp(asset.replaceAll('.','\\.')));
    assert.notEqual(await page.locator('.jobCardHeaderModel').textContent(),'Qashqai (J12)');
    assert.deepEqual(lookups,[],device);
    if(!mechanics){
     await page.locator('#saveJob:visible').first().click();
     await page.waitForFunction(({storeKey,jobId})=>JSON.parse(localStorage.getItem(storeKey))?.jobs?.find(j=>j.id===jobId)?.customer_note?.includes('[[VECTA_JOB_ARTWORK:'),{storeKey,jobId});
     await plannerCard(jobId).locator('img[data-haynes-source$="319106279.svgz"][data-colour="Blue"]').waitFor();
     assert.match(await plannerCard(jobId).innerText(),/NO REG/i);
     assert.equal(await plannerCard(otherId).locator('img[data-haynes-source]').count(),0);
     if(device==='iPhone 13')await context.setOffline(true);
     await page.reload({waitUntil:'load'});await polestar().waitFor();await plannerCard(jobId).locator('img[data-haynes-source$="319106279.svgz"]').waitFor();await open(jobId);
     await picture.locator('img[data-vehicle-source$="319106279.svgz"]').waitFor();
     if(device==='iPhone 13'){
      await context.setOffline(false);await page.reload({waitUntil:'load'});await polestar().waitFor();await plannerCard(jobId).locator('img[data-haynes-source$="319106279.svgz"]').waitFor();await open(jobId);
      await picture.locator('img[data-vehicle-source$="319106279.svgz"]').waitFor();
     }
     await open(otherId);
     assert.equal(await picture.locator('svg').count(),1);
     assert.doesNotMatch(await page.locator('#job_customer_note').inputValue(),/VECTA_JOB_ARTWORK/);
     assert.deepEqual(lookups,[],device+' after reopen');
    }
    assert.deepEqual(errors,[],device);
   }finally{await context.close()}
  }
 }finally{await browser.close()}
});
