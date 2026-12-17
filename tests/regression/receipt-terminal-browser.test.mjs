import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const src=fs.readFileSync('website/booking/index.html','utf8');
const root=path.resolve('.');
const origin='https://receipt-race.test', day='2027-01-05';
test('late vehicle results cannot replace an accepted website or embedded booking receipt',{skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000},async()=>{
const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
const b=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox','--disable-background-networking']});
try{
 for(const test of [{embedded:false,match:true},{embedded:true,match:false,retry:true}]){
  const c=await b.newContext({...devices['iPhone 13'],timezoneId:'Europe/London',serviceWorkers:'block'});
  let release,posts=0,lookupStarted=false;const pending=new Promise(r=>release=r),identities=[];
  const u='/booking?reg=QA12ABC&types=MOT&transfer=1';
  await c.route('**/*',async r=>{
   const req=r.request(),p=new URL(req.url());
   if(p.origin!==origin)return r.abort();
   if(p.pathname==='/portal-fixture')return r.fulfill({contentType:'text/html',body:'<iframe title="Book" src="'+u+'&app=1" style="width:100%;height:800px"></iframe><script>window.confirmations=[];addEventListener("message",e=>{if(e.origin===location.origin&&e.data?.type==="vecta-booking-confirmed")window.confirmations.push(e.data.request_id)});</script>'});
   if(p.pathname==='/booking')return r.fulfill({contentType:'text/html',body:src});
   if(p.pathname==='/api/website-booking'&&req.method()==='POST'){
    posts++;const data=req.postDataJSON();identities.push(data.client_request_id??data.request_id??req.headers()['idempotency-key']);
    assert.equal(data.registration,'QA12ABC');assert.equal(data.appointment_date,day);
    if(test.retry&&posts===1)return r.fulfill({status:400,json:{error:'Synthetic retryable test'}});
    return r.fulfill({json:{ok:true,date:day,request_id:'SYNTHETICONLY',tracking_url:'/track#request.fixture.'+'A'.repeat(43)}});
   }
   if(p.pathname==='/api/availability')return r.fulfill({json:{slots:[{date:day,time:'08:00',technician:'Chris'}]}});
   if(req.method()!=='GET'||/analytics|beacon|collect\b/i.test(p.pathname))return r.abort();
   if(p.pathname==='/api/vehicle-lookup')return r.fulfill({json:{make:'FORD',model:'FOCUS',vehicle:'Ford Focus',fuelType:'PETROL',engineSize:1498,motExpiryDate:'2027-05-12',advisories:[]}});
   if(p.pathname==='/api/haynes-vehicle'){
    lookupStarted=true;await pending;
    return r.fulfill({json:test.match?{status:'MATCHED',vehicle:{registration:'QA12ABC',make:'FORD',model:'FOCUS',vehicle:'Ford Focus',variant:'1.5'}}:{status:'OFFLINE'}}).catch(()=>{});
   }
   if(p.pathname.startsWith('/api/'))return r.fulfill({json:{}});
   const f=['website','public'].map(dir=>path.resolve(root,dir,'.'+p.pathname)).find(f=>fs.existsSync(f)&&fs.statSync(f).isFile());
   return f?r.fulfill({path:f}):r.fulfill({status:404,body:''});
  });
  const page=await c.newPage(),alerts=[];
  page.on('dialog',async d=>{alerts.push(d.message());await d.accept();});
  await page.clock.setFixedTime(new Date('2026-12-17T02:00:00Z'));
  await page.goto(origin+(test.embedded?'/portal-fixture':u));
  const p=test.embedded?page.frameLocator('iframe'):page;
  await p.getByRole('heading',{name:'Work required',exact:true}).waitFor();
  await p.locator('#next').click();await p.locator('[data-mot-date]').first().click();await p.getByLabel('Collection time').selectOption('15:30');
  await p.locator('#next').click();
  for(const [key,val] of [['customer_name','Synthetic Test'],['phone','07700900001'],['email','fixture@example.invalid']])await p.locator('[data-field="'+key+'"]').fill(val);
  await p.locator('#next').click();
  const submit=p.getByRole('button',{name:'Request booking'});
  await submit.click();
  if(test.retry){await submit.waitFor({state:'visible'});assert.equal(posts,1);assert.match(alerts[0],/Synthetic retryable test/);await submit.click();}
  const receipt=p.getByRole('heading',{name:'Booking request received'});
  await receipt.waitFor();
  assert.equal(lookupStarted,true);
  assert.equal(posts,test.retry?2:1);
  const response=page.waitForResponse(r=>r.url().includes('/api/haynes-vehicle'));
  release();await response;
  {
   await page.waitForTimeout(300);
   if(test.retry)assert.equal(identities[0],identities[1]);
   assert.equal(await receipt.isVisible(),true);assert.equal(await submit.count(),0);
   assert.equal(await p.getByRole('link',{name:'Add to Calendar'}).isVisible(),true);
   assert.equal(await p.getByRole('link',{name:test.embedded?'Return to Customer Portal':'View in your Customer Portal'}).isVisible(),true);
   if(test.embedded)assert.deepEqual(await page.evaluate(()=>window.confirmations),['SYNTHETICONLY']);
   await page.goto(origin+(test.embedded?'/portal-fixture':u));
   const fresh=test.embedded?page.frameLocator('iframe'):page;
   await fresh.getByRole('heading',{name:'Work required',exact:true}).waitFor();
   assert.equal(await fresh.getByRole('heading',{name:'Booking request received'}).count(),0);
  }
  await c.close();
 }
} finally{await b.close()}
});
