import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const origin='https://vecta-invoice-mot.test',storeKey='vecta_workshop_pro_v41_data';
const id='98c12951-734d-4091-b513-d9d563389999';
const invoice={id,invoice_number:'VECTA-09999',invoice_date:'2026-12-15',mot_due:'2026-12-19',
 registration:'QA12ABC',vehicle:'Synthetic vehicle',customer_name:'Example',customer_account:'Staff',
 status:'unpaid',lines:[{description:'EV Service + MOT',amount:200,vat_mode:'inc_vat'}],subtotal:166.67,vat:33.33,total:200};

test('owner invoice MOT due date survives save and reopen on desktop and iPhone',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000,
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 for(const device of ['Desktop Chrome','iPhone 13']){
  const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
  try{
   const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
   try{
    await context.addInitScript(({storeKey,invoice})=>{
     if(!localStorage.getItem(storeKey))localStorage.setItem(storeKey,JSON.stringify({settings:{},invoices:[invoice]}));
    },{storeKey,invoice});
    await context.route('**/*',async route=>{
     const url=new URL(route.request().url());
     if(url.origin!==origin)return route.abort();
     if(url.pathname==='/')return route.fulfill({contentType:'text/html',path:path.resolve('index.html')});
     if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
     const file=path.resolve('public','.'+url.pathname);
     return file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()
      ?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date('2026-12-15T10:00:00Z'));
    const open=async()=>{
     await page.goto(origin+'/?view=invoiceArchive',{waitUntil:'load'});
     await page.locator('[data-open-invoice="'+id+'"]').click({timeout:10000});
    };
    await open();
    const field=page.getByLabel('Next MOT due');
    assert.equal(await field.inputValue(),'2026-12-19');
    await field.fill('2027-12-19');
    await page.locator('#saveInvoice').click();
    await page.waitForFunction(({storeKey,id})=>JSON.parse(localStorage.getItem(storeKey)).invoices.find(i=>i.id===id)?.mot_due==='2027-12-19',{storeKey,id});
    await open();assert.equal(await field.inputValue(),'2027-12-19');
    const output=await page.evaluate(invoice=>window.VectaInvoicePrint.render({inv:invoice,motDue:'2027-12-19',senderHtml:'',settings:{}}),invoice);
    assert.match(output,/Next MOT due: 19\/12\/2027/);
    assert.deepEqual(errors,[]);
   }finally{await context.close();}
  }finally{await browser.close();}
 }
});
