import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {motAppointment} from '../../public/js/vecta-mot-reminders.js';

const origin='https://vecta-paid-fixture.test';
const marker='window.vectaCalendarPopupState=function()';
const id='11111111-1111-4111-8111-111111111111';
const invoiceId='22222222-2222-4222-8222-222222222222';
const date='2026-12-16';
const baseJob={id,booking_date:date,drop_time:'08:00',job_type:'MOT',work_required:'MOT',registration:'QA12ABC',status:'booked',technician:'Alfie',customer_account:'Staff',estimated_hours:1,amount_quoted:65,created_at:'2026-12-15T10:00:00Z',updated_at:'2026-12-16T08:00:00Z',customer_note:'[[MOT_TIME:09:00]]'};
const invoice={id:invoiceId,job_id:id,registration:baseJob.registration,invoice_number:'QA-12345',status:'saved',amount:65,total:65,subtotal:65,vat:0,invoice_date:date,payment_method:'',updated_at:baseJob.updated_at,lines:[{description:'MOT',amount:65,vat_mode:'no_vat'}]};
// Mock the database at the browser boundary: no live requests, writes, or notifications.
// Invoice archive uses the real conditional payment writer. Editor and job cloud
// persistence are already covered by finance-integrity; this test drives their UI wiring.
const fixture=`window.qaPayment=function(job,invoice,failWrite){
 const actions=[],drafts=[];let saved={...invoice};
 remoteClient={from(table){let many=false,patch;return {
  select(){return this},eq(){return this},single(){return this},maybeSingle(){return this},
  limit(){many=true;return this},update(row){patch=row;return this;},
  abortSignal(){if(table==='jobs')return Promise.resolve({data:job});
   if(table!=='invoices')throw Error('Unexpected read: '+table);
   if(patch){if(failWrite)return Promise.resolve({error:Error('Synthetic payment rejection')});saved={...saved,...patch};actions.push('invoice-confirmed');}
   return Promise.resolve({data:many?[saved]:saved});}
 };}};
 vectaSaveInvoiceRowConfirmed=async(inv)=>{if(failWrite)throw Error('Synthetic invoice rejection');saved={...inv,updated_at:'2026-12-16T10:00:00Z'};Object.assign(inv,saved);actions.push('invoice-confirmed');return saved;};
 syncSavedJobBundleInBackground=async(next,_,previous,options)=>{
  if(previous.id!==job.id||!options?.requireCloud||!options.strict)throw Error('Unsafe job completion');
  actions.push('job-confirmed');vectaAdoptRemoteJob(next,'synthetic');return true;
 };
 if(job.job_type==='Full Service')fetchLatestServiceRecordRemote=async(reg,kind,id)=>{
  if(reg!==job.registration||kind!=='service'||id!==job.id)throw Error('Wrong service visit requested');
  const completed=job.work_required!=='Incomplete Full Service'?'<span class="selected"></span>':'';
  return {job_id:job.id,html:'<div class="servicePrint" data-sheet-type="service"><span class="ssMileageEntry">24111</span><table class="ssOps"><tr data-booked-required="true"><td>Oil and filter</td><td class="ssDone">'+completed+'</td></tr></table></div>'};
 };
 reserveInvoiceMessageWindow=()=>null;promptInvoiceCustomerNotification=async(inv)=>{drafts.push(invoiceCustomerNotification(inv,'https://example.invalid/invoice').body);actions.push('notice-prepared');};
 persistInvoicePaymentMethod=async()=>true;persistMainSettings=async()=>true;
 syncFleetMaintenanceFromJob=()=>{};
 return {
  actions,drafts,open:openInvoice,job:()=>app.jobs.find(x=>x.id===job.id),
  payment:()=>app.invoices.find(x=>x.id===invoice.id)?.payment_method,
  exists:()=>app.invoices.some(x=>x.id===invoice.id),
  active:()=>plannerLaneActiveJobs(job.booking_date,job.technician).length
 };
};`;
test('recording full payment leaves only eligible jobs off the active planner on PC and iPhone',
 {skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const html=fs.readFileSync('index.html','utf8');
 assert.ok(html.includes(marker));
 const pageHtml=html.replace(marker,fixture+marker);
 try{
  for(const [device,mode,outcome,status='booked',slot='09:00'] of [
   ['Desktop Chrome','list','accept'],['iPhone 13','editor','accept'],
   ['Desktop Chrome','list','early','booked','11:30'],
   ['iPhone 13','editor','early','arrived','10:01'],
   ['Desktop Chrome','list','early','in_progress','10:01'],
   ['Desktop Chrome','list','decline','booked','10:00'],
   ['iPhone 13','editor','decline','arrived','10:00'],
   ['Desktop Chrome','list','decline','in_progress','10:00'],
   ['Desktop Chrome','list','rejected'],
   ['Desktop Chrome','create','created','in_progress'],
   ['iPhone 13','create-message','created','in_progress'],
   ['iPhone 13','create','create-rejected','in_progress'],
   ['Desktop Chrome','create-message','create-early','arrived','10:01'],
   ['iPhone 13','create-message','decline','arrived','10:00'],
   ['iPhone 13','create-service','created','in_progress'],
   ['Desktop Chrome','create-service','missing-check','in_progress'],
   ['Desktop Chrome','list-service','paid-missing-check','in_progress'],
   ['iPhone 13','editor-service','paid-missing-check','in_progress']
  ]){
   const creating=mode.startsWith('create');
   const service=mode.endsWith('-service');
   const job={...baseJob,...(service?{job_type:'Full Service',work_required:outcome.endsWith('missing-check')?'Incomplete Full Service':'Full Service'}:outcome==='created'||outcome==='create-rejected'?{job_type:'Brakes',work_required:'Brakes'}:{}),status,customer_note:'[[MOT_TIME:'+slot+']]'};
   const rejected=outcome.endsWith('rejected'),blocked=outcome.endsWith('early')||outcome==='decline'||outcome==='missing-check';
   const dialogText=rejected?(creating?'invoice save could not be confirmed':'Payment save could not be confirmed'):outcome.endsWith('early')?'booking is still due':outcome==='missing-check'?'Save the required paperwork':'Has the MOT and all booked work';
   const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
   try{
    await context.addInitScript(({job,invoice,reminderKey,creating})=>{
     // The synthetic MOT reminder was already seen; test the invoice action.
     if(reminderKey)localStorage.setItem(reminderKey,'1');
     const key='vecta_workshop_pro_v41_data';
     if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({jobs:[job],invoices:creating?[]:[invoice],settings:{mechanics:['Alfie']}}));
    },{job,invoice,creating,reminderKey:motAppointment(job)?.key});
    await context.route('**/*',async route=>{
     const u=new URL(route.request().url());
     if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
     if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:pageHtml});
     if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
     const f=path.resolve('public','.'+u.pathname);
     if(f.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({path:f});
     return route.fulfill({status:404,body:''});
    });
    const page=await context.newPage(),errors=[],messages=[];
    page.on('pageerror',err=>errors.push(err.message));
    page.on('dialog',async dialog=>{
     messages.push(dialog.message());
     if(outcome==='accept'&&dialog.type()==='confirm')await dialog.accept();else await dialog.dismiss();
    });
    await page.clock.setFixedTime(new Date(date+'T10:00:00Z'));
    await page.goto(origin+'/',{waitUntil:'load'});
    await page.waitForFunction(()=>typeof window.qaPayment==='function');
    await page.evaluate(({job,invoice,rejected})=>window.qa=window.qaPayment(job,invoice,rejected),{job,invoice,rejected});
    assert.equal(await page.evaluate(()=>qa.active()),1);
    const resultDialog=outcome==='created'||outcome==='paid-missing-check'?null:page.waitForEvent('dialog',{predicate:d=>d.message().includes(dialogText),timeout:10000});
    if(creating){
     const draft={...invoice,customer_phone:'07700900123',status:'draft',lines:[{description:job.job_type,amount:65,vat_mode:'no_vat',type:'Work'}]};
     await page.evaluate(inv=>qa.open(null,inv),draft);
     await page.locator(mode==='create-message'?'#notifyInvoiceCustomer':'#saveInvoice').click();
     if(resultDialog)await resultDialog;
     if(rejected){
      assert.equal(await page.evaluate(()=>qa.exists()),false);
      assert.equal(await page.evaluate(()=>qa.active()),1);
      assert.deepEqual(await page.evaluate(()=>qa.actions),[]);
     }else {
      if(!blocked)await page.waitForFunction(()=>qa.job().status==='completed');
      if(mode==='create-message')await page.waitForFunction(()=>qa.actions.includes('notice-prepared'));
      assert.equal(await page.evaluate(()=>qa.payment()),'');
      assert.equal(await page.evaluate(()=>qa.active()),blocked?1:0);
      assert.deepEqual(await page.evaluate(()=>qa.actions),['invoice-confirmed',...(blocked?[]:['job-confirmed']),...(mode==='create-message'?['notice-prepared']:[])]);
      if(mode==='create-message'){
       const [draft]=await page.evaluate(()=>qa.drafts);
       assert.match(draft,/Please make payment before collecting your vehicle\. Thank you for your custom\.$/);
       if(blocked){assert.match(draft,/Your invoice is ready/);assert.doesNotMatch(draft,/ready to collect/);}
       else assert.match(draft,/Your car is ready to collect/);
      }
     }
     if(outcome==='created')assert.deepEqual(messages,[]);
     assert.deepEqual(errors,[]);
     continue;
    }
    if(mode.startsWith('list')){
     await page.locator('[data-view="invoiceArchive"]').click();
     await page.locator('[data-payment-method="'+invoiceId+'"]').selectOption('card');
    }else{
     await page.evaluate(id=>qa.open(id),invoiceId);
     await page.locator('#inv_payment_method').selectOption('card');
     await page.locator('#saveInvoice').click();
    }
    if(rejected){
     await resultDialog;
     assert.equal(await page.evaluate(()=>qa.payment()),'');
     assert.equal(await page.evaluate(()=>qa.active()),1);
     assert.equal(await page.evaluate(()=>qa.job().status),'booked');
     assert.deepEqual(await page.evaluate(()=>qa.actions),[]);
     assert.match(messages[0],/Payment save could not be confirmed/);
     continue;
    }
    await page.waitForFunction(()=>qa.payment()==='card');
    await resultDialog;
    if(!blocked)await page.waitForFunction(()=>qa.job().status==='completed');
    const state=await page.evaluate(()=>({actions:qa.actions,job:qa.job(),active:qa.active()}));
    assert.deepEqual(state.actions,blocked?['invoice-confirmed']:['invoice-confirmed','job-confirmed']);
    assert.equal(state.job.status,blocked?status:'completed');
    assert.equal(state.job.booking_date,date);
    assert.equal(state.job.work_required,job.work_required);
    assert.equal(state.active,blocked?1:0);
    if(outcome==='early'){assert.match(messages[0],/Payment is saved.*Do not record it again.*still due/);}
    else if(outcome==='decline'){assert.match(messages[0],/Payment saved.*leave the job on the planner/);}
    else if(outcome==='paid-missing-check'){
     assert.equal(state.job.archived,true);assert.match(state.job.completed_at,/^2026-12-16T10:00:/);
     assert.equal(messages.length,0);
     assert.match(decodeURIComponent(state.job.customer_note),/Closed on payment before required paperwork was verified/);
    }else{assert.equal(state.job.archived,true);assert.match(state.job.completed_at,/^2026-12-16T10:00:/);assert.equal(messages.length,1);assert.match(messages[0],/Has the MOT and all booked work/);}
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});
