import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {confirmationContent} from '../../lib/portal-email.js';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://new-website-card.test',storeKey='vecta_workshop_pro_v41_data';
const base={id:'54c12951-734d-4091-b513-d9d56338c8a1',registration:'QA12ABC',vehicle:'NISSAN LEAF',
  customer_name:'Test customer',customer_account:'Staff',status:'provisional',booking_date:'2027-01-15',
  drop_time:'08:00',technician:'Alfie',card_type:'job',job_type:'Tyres',work_required:'Synthetic work',estimated_hours:1};
const provisional={...base,website_request_id:'test-request',source:'website booking',
  customer_note:'Website request ID: test-request || Website requested date: 2027-01-12 || Completion deadline: 14:00'};
const manual={...base,id:'54c12951-734d-4091-b513-d9d56338c8a2'};
const walkIn={...base,id:'54c12951-734d-4091-b513-d9d56338c8a3',status:'booked',source:'Walk-in',customer_email:'fixture@example.invalid',amount_quoted:95,vat_mode:'inc_vat'};
const noEmail={...walkIn,id:'54c12951-734d-4091-b513-d9d56338c8a4',customer_email:''};
const jobs=[provisional,manual,walkIn,noEmail];
const message=confirmationContent(walkIn,'https://www.vectamotors.co.uk/track#synthetic.'+'a'.repeat(43));
const websiteRequests=[
  {id:'different-request',job_id:'different-job',registration:'QA12ABC',preferred_date_1:'2027-01-14',completion_deadline:'17:00'},
  {id:'test-request',job_id:provisional.id,status:'awaiting_review',preferred_date_1:'2027-01-13',completion_deadline:'15:30'}
];
test('a saved walk-in booking reuses the existing review and sends only on explicit action',{
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
  const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
  const built=process.env.VECTA_TEST_BUILT==='1',assets=built?'dist':'public';
  const main=fs.readFileSync(built?'dist/index.html':'index.html','utf8');
  const mechanic=built?fs.readFileSync('dist/mechanic.html','utf8'):mechanicVariant(main);
  for(const [device,isMechanic] of [['Desktop Chrome',false],['iPhone 13',false],['iPad (gen 7)',true]]){
    const b=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
    try{
      const c=await b.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
      await c.addInitScript(({origin,storeKey,jobs,websiteRequests})=>{
        if(location.origin===origin&&!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({jobs,websiteRequests,invoices:[],settings:{mechanics:['Alfie']}}));
      },{origin,storeKey,jobs,websiteRequests});
      const requests=[];
      await c.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin!==origin)return route.abort();
        if(u.pathname==='/api/job-progress'&&route.request().method()==='POST'){
          const payload=route.request().postDataJSON();
          if(payload.action.startsWith('confirmation-'))requests.push(payload);
          if(payload.action==='confirmation-preview')return route.fulfill({json:{...message,confirmation_id:'fixture',email:walkIn.customer_email,editable:true,status:'unsent'}});
          if(payload.action==='confirmation-send')return route.fulfill({json:{accepted:true}});
          return route.fulfill({json:{}});
        }
        if(route.request().method()!=='GET')return route.abort();
        if(u.pathname==='/'||u.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:isMechanic?mechanic:main});
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
        const p=path.resolve(assets,'.'+u.pathname);
        return p.startsWith(path.resolve(assets)+path.sep)&&fs.existsSync(p)&&fs.statSync(p).isFile()?route.fulfill({path:p}):route.fulfill({status:404,body:''});
      });
      const p=await c.newPage(),errors=[];p.setDefaultTimeout(9000);p.on('pageerror',error=>errors.push(error.message));
      await p.clock.install({time:new Date('2026-12-16T10:00:00Z')});
      const start=async()=>{
        await p.goto(origin+(isMechanic?'/mechanic.html':'/'),{waitUntil:'load'});
        await p.waitForFunction(()=>typeof window.openJobModal==='function');
      };
      const open=id=>p.evaluate(id=>{window.VectaJobPricing.install=()=>{};window.openJobModal(id)},id);
      await start();
      await open(walkIn.id);
      const modal=p.locator('#jobModal.open');
      await modal.waitFor();

      const confirmation=modal.getByRole('button',{name:'Email confirmation',exact:true});
      if(isMechanic){assert.equal(await confirmation.count(),0);assert.deepEqual(requests,[]);continue;}
      await confirmation.click();
      const dialog=p.getByRole('dialog').filter({has:p.getByRole('heading',{name:'Booking confirmation'})});
      await dialog.getByText(/To: fixture@example.invalid/).waitFor();
      const email=dialog.frameLocator('iframe');
      await email.getByText('Estimated cost: £95.00 including VAT',{exact:true}).waitFor();
      assert.match(await email.locator('[data-confirmation-field=portal_button]').getAttribute('href'),/browser=1#synthetic/);
      await email.getByText('Synthetic work',{exact:true}).waitFor();
      assert.deepEqual(requests,[{action:'confirmation-preview',job_id:walkIn.id}]);
      await start();
      await dialog.getByText(/To: fixture@example.invalid/).waitFor();
      await email.getByText('Estimated cost: £95.00 including VAT',{exact:true}).waitFor();
      assert.deepEqual(requests[1],requests[0]);
      await dialog.getByRole('button',{name:'Send confirmation email'}).click();
      await dialog.waitFor({state:'detached'});
      assert.deepEqual(requests[2],{action:'confirmation-send',job_id:walkIn.id,edits:{},email_only:true});
      await open(noEmail.id);
      let missingEmail='';p.once('dialog',async d=>{missingEmail=d.message();await d.accept();});
      await confirmation.click();
      assert.match(missingEmail,/Save a customer email address/);
      await open(provisional.id);
      assert.equal(await confirmation.count(),0);
      await open(manual.id);
      assert.equal(await confirmation.count(),0);
      await p.evaluate(()=>window.openJobModal(null,{booking_date:'2027-01-15'}));
      assert.equal(await confirmation.count(),0);
      assert.equal(requests.length,3);
      assert.deepEqual(errors,[],device);
    }finally{await b.close();}
  }
});
