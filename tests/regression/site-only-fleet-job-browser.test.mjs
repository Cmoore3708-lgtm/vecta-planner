import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://fleet-booking.test', storeKey='vecta_workshop_pro_v41_data';
const day='2026-12-17', jobId='431279bc-1d10-49c4-bcf4-b00bc15ce641', roadPlate='QA12ABC';
const imageUrl='https://www.haynespro-assets.com/workshop/images/319106279.svgz';
const fleet={id:'INTERNAL|FM1',registration:'FM 1',fleetGroup:'Nissan Internal',roadGoing:false,model:'Qashqai',source:'manual',colour:'Grey',artwork:{make:'Nissan',model:'Qashqai (J12)',imageUrl}};
const road={id:'INTERNAL|'+roadPlate,registration:roadPlate,fleetGroup:'Nissan Internal',roadGoing:true,model:'Ford Focus'};
const stale={registration:'FM1',make:'JAGUAR',model:'E-Pace (X540)',variant:'D180',typeId:1234,vehicle:'Jaguar E-Pace',fetchedAt:day+'T07:00:00Z'};
const staleJob={id:jobId,booking_date:day,drop_time:'09:00',technician:'Alfie',status:'booked',source:'manual',card_type:'job',
 ...stale,customer_account:'Staff',fuel_type:'Diesel',engine_size:2000,mileage:29510,mot_due:'2027-04-29',mot_advisories:['Incorrect road MOT advisory']};

test('saved site-only fleet booking wins over a conflicting plate lookup',{skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const html=fs.readFileSync('index.html','utf8');
 try{
  for(const [device,mechanic] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
   const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
   const page=await context.newPage(),lookups=[],errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await context.addInitScript(({storeKey,staleJob,stale,fleet,road})=>{
    localStorage.setItem(storeKey,JSON.stringify({settings:{mechanics:['Alfie','Chris']},jobs:[staleJob]}));
    localStorage.setItem('vecta:fleet:vehicles:v1',JSON.stringify([fleet,road]));
    localStorage.setItem('vecta_haynes_vehicle_identity_v1',JSON.stringify([stale]));
    localStorage.setItem('vecta_haynes_vehicle_snapshots_v1',JSON.stringify([stale]));
   },{storeKey,staleJob,stale,fleet,road});
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:mechanic?mechanicVariant(html):html});
    if(u.pathname.startsWith('/api/')){
     if(/\/(haynes-vehicle|vehicle-lookup|vehicle-artwork)$/.test(u.pathname)){
      lookups.push([u.pathname,u.searchParams.get('reg')]);
      if(u.pathname==='/api/vehicle-lookup')return route.fulfill({json:{registration:roadPlate,vehicle:'Ford Focus',make:'Ford',model:'Focus',motExpiryDate:'2027-06-17',motTests:[],advisories:[]}});
     }
     return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
    }
    const f=path.resolve('public','.'+u.pathname);
    if(f.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({path:f});
    return route.fulfill({status:404,body:''});
   });
   await page.clock.setFixedTime(new Date(day+'T09:17:00Z'));
   await page.goto(origin);
   await page.waitForFunction(()=>typeof window.openJobModal==='function');
   // Run the road-going positive control on a fresh editor before the site-only
   // cases; those cases can leave asynchronous form work from the old card.
   if(!mechanic){
    await page.evaluate(reg=>window.openJobModal(null,{registration:reg}),roadPlate);
    await page.waitForFunction(()=>document.getElementById('job_mot_due')?.value==='2027-06-17',null,{timeout:12000});
    assert.equal(await page.locator('#job_vehicle').inputValue(),'Ford Focus');
    assert.ok(lookups.some(([route,reg])=>route==='/api/vehicle-lookup'&&reg===roadPlate));
    await page.locator('#cancelJob').click();
   }
   const check=async()=>{
    assert.equal(await page.locator('#job_vehicle').inputValue(),'Nissan Qashqai');
    assert.match(await page.locator('.jobCardHeaderVehicle img').getAttribute('alt'),/Nissan Qashqai/i);
    assert.equal(await page.locator('#job_make').inputValue(),'Nissan');
    assert.equal(await page.locator('#job_model').inputValue(),'Qashqai');
    assert.equal(await page.locator('#job_engine_size').inputValue(),'');
    assert.equal(await page.locator('#job_mot_due').inputValue(),'');
    assert.equal(await page.locator('.jobMotAdvisories').isVisible(),false);
    assert.equal(await page.getByRole('link',{name:'Open this vehicle in HaynesPro'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Haynes Pro',exact:true}).count(),0);
    if(!mechanic){
     assert.equal(await page.locator('#job_customer_account').inputValue(),'NMUK');
     assert.match(await page.locator('#job_nmuk_vehicle_type').inputValue(),/^internal$/i);
    }
   };
   await page.evaluate(id=>window.openJobModal(id),jobId);
   await check();
   if(!mechanic){
    await page.locator('#cancelJob').click();
    const plateLookup=page.locator('#haynesDashboardRegistration');
    await plateLookup.fill('FM1');await plateLookup.press('Enter');
    await check();
    await page.locator('#cancelJob').click();
    await page.evaluate(()=>window.openJobModal(null));
    await page.locator('#job_registration').fill('FM 1');
    await page.locator('#job_registration').blur();
    await check();

   }
   assert.ok(!lookups.some(([,reg])=>reg?.replace(/\s/g,'')==='FM1'),JSON.stringify(lookups));
   assert.deepEqual(errors,[]);
   await context.close();
  }
 }finally{await browser.close();}
});
