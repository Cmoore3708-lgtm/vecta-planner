import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const origin='https://paid-job-card.test',storeKey='vecta_workshop_pro_v41_data';
const make=(n,extra={})=>({id:'54c12951-734d-4091-b513-d9d56338c8'+String(n).padStart(2,'0'),
  registration:'QA12ABC',vehicle:'Example car',customer_account:'Staff',customer_name:'Example',job_type:'General',
  booking_date:'2026-12-16',drop_time:'08:00',technician:'Alfie',status:'in_progress',card_type:'job',
  estimated_hours:1,work_required:'Synthetic work',amount_quoted:120,...extra});
const jobs=[make(1,{visit_billing:'paid'}),make(2,{visit_billing:'due'}),make(3),make(4)];
const saved={id:'invoice-local',invoice_number:'VECTA-00010',job_id:jobs[2].id,registration:'QA12ABC',status:'saved',
  invoice_date:'2026-12-16',lines:[{description:'Synthetic work',amount:120,vat_mode:'inc_vat'}],total:120};
const voided={...saved,id:'invoice-void',invoice_number:'VECTA-00011',job_id:jobs[3].id,status:'void'};

test('job card shows Open Invoice for an already invoiced visit before the invoice list loads',{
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
      await c.addInitScript(({origin,storeKey,jobs,saved,voided})=>{
        if(location.origin===origin&&!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({jobs,invoices:[saved,voided],settings:{mechanics:['Alfie']}}));
      },{origin,storeKey,jobs,saved,voided});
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
      const open=id=>p.evaluate(id=>{window.VectaJobPricing.install=()=>{};window.initHaynesJobTools=()=>{};window.openJobModal(id)},id);
      await start();
      await open(jobs[0].id);
      const ready=p.locator('#jobModal #markReady'),foot=p.locator('#jobModal.open .modalFoot');
      await foot.waitFor();
      if(isMechanic){
        assert.equal(await ready.count(),0);
        assert.equal(await foot.getByRole('button',{name:'Open Invoice'}).count(),0);
        continue;
      }
      assert.equal(await ready.innerText(),'Open Invoice',device);
      await p.evaluate(()=>{
        window.invoiceReadRequests=[];
        window.VectaInvoiceRules.checkJobInvoiceAction=async(id,completing,deps)=>{
          window.invoiceReadRequests.push([id,completing,deps.openOnly]);return false;
        };
      });
      await ready.click();
      assert.deepEqual(await p.evaluate(()=>window.invoiceReadRequests),[[jobs[0].id,false,true]],device);
      await open(jobs[1].id);assert.equal(await ready.innerText(),'Open Invoice',device);
      await open(jobs[2].id);assert.equal(await ready.innerText(),'Open Invoice',device);
      await ready.click();
      await p.locator('#invoiceModal.open .modalHead h2').waitFor();
      assert.match(await p.locator('#invoiceModal .modalHead h2').textContent(),/VECTA-00010/);
      await p.locator('#invoiceModal [data-close-modal]').click();
      await open(jobs[3].id);assert.equal(await ready.innerText(),'Ready to invoice',device);
      if(device==='iPhone 13'){
        await c.setOffline(true);await start();await open(jobs[0].id);assert.equal(await ready.innerText(),'Open Invoice');
        await c.setOffline(false);await start();await open(jobs[0].id);assert.equal(await ready.innerText(),'Open Invoice');
      }
      assert.deepEqual(errors,[],device);
    }finally{await b.close();}
  }
});
