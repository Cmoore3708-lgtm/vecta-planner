import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://new-website-card.test',storeKey='vecta_workshop_pro_v41_data';
const base={id:'54c12951-734d-4091-b513-d9d56338c8a1',registration:'QA12ABC',vehicle:'NISSAN LEAF',
  customer_name:'Test customer',customer_account:'Staff',status:'provisional',booking_date:'2027-01-15',
  drop_time:'08:00',technician:'Alfie',card_type:'job',job_type:'Tyres',work_required:'Synthetic work',estimated_hours:1};
const provisional={...base,website_request_id:'test-request',source:'website booking',
  customer_note:'Website request ID: test-request || Website requested date: 2027-01-12 || Completion deadline: 14:00'};
const manual={...base,id:'54c12951-734d-4091-b513-d9d56338c8a2'};
const jobs=[provisional,manual];
const websiteRequests=[
  {id:'different-request',job_id:'different-job',registration:'QA12ABC',preferred_date_1:'2027-01-14',completion_deadline:'17:00'},
  {id:'test-request',job_id:provisional.id,status:'awaiting_review',preferred_date_1:'2027-01-13',completion_deadline:'15:30'}
];
test('website booking puts the actual requested date and deadline at the top without expanding job types',{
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
      await c.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
        if(u.pathname==='/'||u.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:isMechanic?mechanic:main});
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
        const p=path.resolve(assets,'.'+u.pathname);
        return p.startsWith(path.resolve(assets)+path.sep)&&fs.existsSync(p)&&fs.statSync(p).isFile()?route.fulfill({path:p}):route.fulfill({status:404,body:''});
      });
      const p=await c.newPage(),errors=[];p.on('pageerror',error=>errors.push(error.message));
      await p.clock.install({time:new Date('2026-12-16T10:00:00Z')});
      const start=async()=>{
        await p.goto(origin+(isMechanic?'/mechanic.html':'/'),{waitUntil:'load'});
        await p.waitForFunction(()=>typeof window.openJobModal==='function');
      };
      const open=id=>p.evaluate(id=>{window.VectaJobPricing.install=()=>{};window.openJobModal(id)},id);
      await start();
      await open(provisional.id);
      const modal=p.locator('#jobModal.open');
      await modal.waitFor();
      const summary=modal.locator('.jobModalHead .jobRequestedBooking');
      if(isMechanic){
        assert.equal(await summary.count(),0);
        assert.equal(await modal.locator('#job_detail_button_types').count(),0);
        continue;
      }
      assert.equal(await summary.locator('time').getAttribute('datetime'),'2027-01-13',device);
      assert.equal(await summary.locator('[data-requested-needed-by]').innerText(),'15:30');
      assert.equal(await modal.locator('[data-job-pickup-by]').count(),0);
      const geometry=await summary.evaluate(e=>({top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom,width:e.getBoundingClientRect().width,
        heading:e.closest('.jobModalHead').querySelector('.jobCardHeaderHeading')?.getBoundingClientRect().top, viewport:innerWidth}));
      assert.ok(geometry.width>0&&geometry.width<=geometry.viewport&&geometry.top<geometry.heading,JSON.stringify(geometry));
      const toggle=modal.getByRole('button',{name:'Job types',exact:true});
      assert.equal(await toggle.getAttribute('aria-expanded'),'false');
      const tyre=modal.locator('.jobTypesDisclosure [data-template="Tyres"]');
      assert.equal(await tyre.isVisible(),false);
      await toggle.click();
      assert.equal(await tyre.isVisible(),true);
      assert.equal(await tyre.evaluate(e=>e.classList.contains('selected')),true);
      await toggle.click();
      assert.equal(await tyre.isVisible(),false);
      await p.evaluate(storeKey=>{
        const data=JSON.parse(localStorage.getItem(storeKey));data.websiteRequests=[];
        localStorage.setItem(storeKey,JSON.stringify(data));
      },storeKey);
      await start();
      await open(provisional.id);
      assert.equal(await summary.locator('time').getAttribute('datetime'),'2027-01-12');
      assert.equal(await summary.locator('[data-requested-needed-by]').innerText(),'14:00');
      await p.evaluate(()=>{window.openJobModal(null,{source:'website booking',booking_date:'2027-01-15',drop_time:'08:00',work_required:'Test only'});});
      assert.equal(await summary.locator('time').count(),0);
      assert.equal(await summary.locator('[data-requested-needed-by]').innerText(),'Not specified');
      assert.doesNotMatch(await summary.innerText(),/15 Jan|08:00/);
      await open(manual.id);
      assert.equal(await summary.count(),0);
      assert.equal(await modal.locator('.jobTypesDisclosure').evaluate(e=>e.open),true);
      assert.deepEqual(errors,[],device);
    }finally{await b.close();}
  }
});
