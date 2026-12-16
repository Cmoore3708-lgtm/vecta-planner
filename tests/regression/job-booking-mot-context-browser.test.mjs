import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://vecta-job-context.test',storeKey='vecta_workshop_pro_v41_data';
// This booking fixture must not open the weekday Workshop routine reminder.
const browserTime=new Date('2026-12-16T08:30:00Z');
const date=new Date(browserTime.getTime()+86400000).toISOString().slice(0,10);
const next=new Date(browserTime.getTime()+172800000).toISOString().slice(0,10);
const later=new Date(browserTime.getTime()+259200000).toISOString().slice(0,10);
const job=(number,registration,fields={})=>({id:'98c12951-734d-4091-b513-d9d563389'+String(number).padStart(3,'0'),registration,vehicle:'Example car',
 booking_date:date,drop_time:'08:00',technician:'Alfie',status:'booked',card_type:'job',estimated_hours:1,job_type:'MOT',customer_account:'Staff',...fields});
const current=job(1,'AB12CDE',{make:'Ford',model:'Focus',fuel_type:'DIESEL',engine_size:'1560',mot_time:'12:30'});
const jobs=[current,job(2,'AA10AAA',{job_type:'Full Service || MOT',customer_note:'[[MOT_TIME:14:00]]'}),
 job(3,'AB10AAA',{mot_time:'09:30',status:'provisional'}),job(4,'AC10AAA',{drop_time:'08:00'}),
 job(5,'AD10AAA',{status:'cancelled',mot_time:'16:00'}),job(6,'AE10AAA',{status:'quote',mot_time:'10:00'}),
 job(7,'AF10AAA',{status:'deleted',mot_time:'10:30'}),job(8,'AG10AAA',{job_type:'Pre MOT check',mot_time:'10:30'}),
 job(9,'AH10AAA',{booking_date:next,mot_time:'11:00'}),job(10,'AJ10AAA',{archived:true,mot_time:'11:30'}),
 job(11,'AK10AAA',{mot_time:'Tomorrow'}),job(12,'AL10AAA',{mot_time:'Vic Young'})];

test('job card shows same-day MOTs and real vehicle specs without changing the booking',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const main=fs.readFileSync('index.html','utf8'),mechanics=mechanicVariant(main);
 try{
  for(const profile of [{device:'Desktop Chrome',width:1280},{device:'iPhone 13',width:390},{device:'iPad (gen 7)',width:820,mechanic:true}]){
   const {device,width,mechanic}=profile,context=await browser.newContext({...devices[device],viewport:{width,height:850},serviceWorkers:'block',timezoneId:'Europe/London'});
   try{
    await context.addInitScript(({storeKey,jobs})=>{localStorage.setItem(storeKey,JSON.stringify({settings:{mechanics:['Alfie','Chris']},jobs}));},{storeKey,jobs});
    await context.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin)return route.abort();
     if(url.pathname==='/'||url.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:mechanic?mechanics:main});
     if(url.pathname.startsWith('/api/')){
      if(url.pathname==='/api/vehicle-lookup'&&url.searchParams.get('reg')?.replace(/\s/g,'')==='EF34GHI')
       return route.fulfill({json:{registration:'EF34GHI',fuelType:'PETROL',engineSize:998,motTests:[]}});
      return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
     }
     const file=path.resolve('public','.'+url.pathname);
     if(file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
     return route.fulfill({status:404,body:''});
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',err=>errors.push(err.message));
    await page.clock.setFixedTime(browserTime);
    await page.goto(origin+(mechanic?'/mechanic.html':'/'),{waitUntil:'load'});
    await page.waitForFunction(()=>typeof window.initHaynesJobTools==='function'&&typeof window.openJobModal==='function');
    await page.evaluate(id=>window.openJobModal(id),current.id);
    const spec=page.locator('.jobCardHeaderVehicleSpec');
    await spec.waitFor();
    assert.equal(await spec.textContent(),'Diesel · 1.6 L');
    assert.equal(await spec.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.previousElementSibling.getBoundingClientRect();return a.top>=b.bottom-2&&a.right<=innerWidth+1&&a.left>=-1}),true);
    const booking=page.getByRole('button',{name:'Booking details',exact:true}),summary=page.locator('#jobMotDayBookings');
    if(mechanic){
     assert.equal(await booking.count(),0);
     assert.equal(await summary.isVisible(),false);
    }else{
     await booking.click();
     assert.deepEqual(await summary.locator('li').allTextContents(),['09:30 · AB10AAA (Provisional)','14:00 · AA10AAA','Time not set · AC10AAA','Time not set (Tomorrow) · AK10AAA','Vic Young · AL10AAA']);
     const geometry=await page.locator('#motAppointmentGroup').evaluate(el=>{const a=el.firstElementChild.getBoundingClientRect(),b=el.lastElementChild.getBoundingClientRect();return {side:b.left>=a.right,below:b.top>=a.bottom,within:b.right<=innerWidth+1};});
     assert.ok(geometry.within&&(width>680?geometry.side:geometry.below),JSON.stringify(geometry));
     assert.equal(await page.locator('#job_mot_time').inputValue(),'12:30');
     await page.locator('#job_booking_date').click();
     if(next.slice(0,7)!==date.slice(0,7))await page.locator('.bookingAvailabilityWorkspace [data-v243-next-month]').click();
     await page.locator('.bookingAvailabilityWorkspace [data-v243-calendar-day="'+next+'"]').click();
     assert.equal(await summary.textContent(),'11:00 · AH10AAA');
     assert.equal(await page.locator('#job_mot_time').inputValue(),'12:30');
     await page.evaluate(booking_date=>window.openJobModal(null,{booking_date,job_type:'General'}),later);
     assert.equal(await summary.isVisible(),false);
     await page.locator('#jobModal [data-template="MOT"]:visible').click();
     assert.equal(await summary.textContent(),'No other MOTs booked for this date.');
     assert.equal(await summary.isVisible(),true);
     const reg=page.locator('#job_registration');
     await reg.fill('EF34GHI');await reg.dispatchEvent('change');
     await page.waitForFunction(()=>document.querySelector('.jobCardHeaderVehicleSpec')?.textContent==='Petrol · 1.0 L');
     await reg.fill('AB12CDE');
     assert.equal(await spec.textContent(),'Diesel · 1.6 L');
     await reg.fill('ZZ99ZZZ');
     assert.equal(await spec.isVisible(),false);
    }
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});
