import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://fleet-paperwork.test',key='vecta_workshop_pro_v41_data';
const day='2026-12-17', internal='431279bc-1d10-49c4-bcf4-b00bc15ce641', road='431279bc-1d10-49c4-bcf4-b00bc15ce642', saved='431279bc-1d10-49c4-bcf4-b00bc15ce643';
const fleet={id:'INTERNAL|FM1',registration:'FM 1',fleetGroup:'Nissan Internal',roadGoing:false,make:'Nissan',model:'Qashqai'};
const roadFleet={id:'INTERNAL|QA12ABC',registration:'QA12ABC',fleetGroup:'Nissan Internal',roadGoing:true,make:'Ford',model:'Focus'};
const plans=[{id:'plan-site-service',vehicleId:fleet.id,type:'Internal Service',manualDueDate:true,currentDueDate:'2027-02-08'}];
const stale={registration:'FM1',make:'JAGUAR',model:'E-Pace',vehicle:'JAGUAR E-Pace',fuel_type:'Diesel',mot_due:'2027-05-19',tax_due:'2027-06-14',mot_advisories:['Unrelated road report']};
const response={registration:'FM1',make:'JAGUAR',model:'E-Pace',vehicle:'JAGUAR E-Pace',fuelType:'Diesel',motExpiryDate:'2027-05-19',taxStatus:'Taxed',taxDueDate:'2027-06-14',advisories:['Unrelated road report'],motTests:[]};
const base={booking_date:day,drop_time:'09:00',technician:'Alfie',status:'booked',source:'manual',card_type:'job',work_required:'On-Site Service',job_type:'On-Site Service',customer_account:'NMUK',nmuk_vehicle_type:'Internal'};
const jobs=[{...base,...stale,id:internal},{...base,id:road,registration:'QA12ABC',make:'Ford',model:'Focus',vehicle:'Ford Focus'},{...base,...stale,id:saved}];
const savedHtml='<div class="servicePrint safetyCheckPrint" data-sheet-type="internal" data-job-id="'+saved+'"><div class="ssHeader"><div class="ssPlateReg">FM 1</div></div><div class="ssDocumentTitle">On-Site Service</div><div class="ssDueSummary"><div><b>MOT due</b><input class="ssDueDateInput" data-due-field="mot" type="date" value="2026-01-03"></div></div><div class="ssInfo"><div class="ssInfoRow"><b>Vehicle:</b><span>Historical snapshot</span></div></div></div>';
const savedRow={id:'internal:FM1:'+saved,registration:'FM 1',job_id:saved,sheet_type:'internal',html:savedHtml};
test('site-only paperwork ignores road lookup and stale MOT/tax; road-going and saved paperwork still work',{skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const html=fs.readFileSync('index.html','utf8');
 try{
 for(const [device,mechanic] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
   const ctx=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
   const page=await ctx.newPage(),lookups=[],errors=[],writes=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('dialog',d=>d.accept());
   await ctx.addInitScript(({key,jobs,stale,fleet,roadFleet,plans,savedRow})=>{
    localStorage.setItem(key,JSON.stringify({settings:{mechanics:['Alfie','Chris']},jobs,vehicles:[stale],serviceRecords:[savedRow]}));
    localStorage.setItem('vecta:fleet:vehicles:v1',JSON.stringify([fleet,roadFleet]));
    localStorage.setItem('vecta:fleet:plans:v1',JSON.stringify(plans));
   },{key,jobs,stale,fleet,roadFleet,plans,savedRow});
   await ctx.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin!==origin)return route.abort();
    if(req.method()!=='GET'){writes.push(u.pathname);return route.abort();}
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:mechanic?mechanicVariant(html):html});
    if(u.pathname==='/api/vehicle-lookup'){
     const reg=u.searchParams.get('reg');lookups.push(reg);
     const data=reg==='QA12ABC'?{...response,registration:reg,make:'Ford',model:'Focus',vehicle:'Ford Focus',motExpiryDate:'2027-09-10',advisories:['Road-going control advisory']}:response;
     return route.fulfill({json:data});
    }
    if(/\/api\/(haynes-vehicle|vehicle-artwork)$/.test(u.pathname))lookups.push(u.searchParams.get('reg'));
    if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
    const f=path.resolve('public','.'+u.pathname);
    if(f.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({path:f});
    return route.fulfill({status:404,body:''});
   });
   await page.clock.setFixedTime(new Date(day+'T09:17:00Z'));
   const sheet=page.locator('#printSheet .servicePrint');
   const open=async id=>{
    await page.goto(origin);
    await page.waitForFunction(()=>typeof window.openJobModal==='function');
    await page.evaluate(id=>window.openJobModal(id),id);
    await page.locator('#openServiceSheet').click();
    await sheet.waitFor();
   };
   await open(internal);
   assert.equal(await sheet.locator('.ssInfoRow').filter({hasText:'Vehicle:'}).locator('span').textContent(),'Nissan Qashqai');
   assert.doesNotMatch(await sheet.textContent(),/Unrelated road report|Jaguar/i);
   assert.equal(await sheet.locator('[data-due-field=mot]').inputValue(),'');
   assert.equal(await sheet.locator('[data-due-field=tax]').inputValue(),'');
   assert.equal(await sheet.locator('[data-due-field=service]').inputValue(),'2027-02-08');
   await open(saved);
   assert.match(await sheet.textContent(),/Historical snapshot/);
   assert.equal(await sheet.locator('[data-due-field=mot]').inputValue(),'2026-01-03');
   await open(road);
   assert.equal(await sheet.locator('[data-due-field=mot]').inputValue(),'2027-09-10');
   assert.match(await sheet.textContent(),/Road-going control advisory/);
   assert.ok(lookups.includes('QA12ABC'));
   assert.ok(!lookups.includes('FM1'),JSON.stringify(lookups));
   assert.deepEqual(errors,[]);assert.ok(writes.every(route=>route==='/api/job-progress'),JSON.stringify(writes));
   await ctx.close();
  }
 }finally{await browser.close();}
});
