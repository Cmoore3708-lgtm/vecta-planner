import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const source=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const funcs=['lineHtml','fleetInvoiceFormatRegistration','fleetInvoiceLineParts','fleetInvoiceLineHtml','invoiceEditorLineValue','bindInvoiceFields','invoiceTotals','calcInvoice','gatherInvoice'];
const code=funcs.map(n=>{let i=source.indexOf('function '+n+'('),j=source.indexOf('\nfunction ',i+1);if(j<0||source.slice(i,j).includes('\nasync function '))j=source.indexOf('\nasync function ',i+1);return source.slice(i,j)}).join('\n');
const css=[...source.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/gi)].map(m=>m[1]).join('\n');
const fixture=`let app={settings:{vatRate:20},invoices:[{id:'test',invoice_number:'TEST',source:'fleet_eom',fleet_customer:'NMUK',fleet_job_ids:['job1','job2','job3'],lines:[{description:'Tue, 1 Dec 2026 · AB12 CDE · Supply tyres',amount:160,vat_mode:'ex_vat'},{description:'Wed, 9 Dec 2026 · ',amount:0,vat_mode:'ex_vat'},{description:'Wed, 9 Dec 2026 · Puncture repair',amount:20,vat_mode:'ex_vat',nmuk_monthly_extra:true,section:'other',nmuk_monthly_extras:[{section:'other',amount:20}]}],invoice_date:'2026-12-31',payment_method:''}]};function esc(s){return String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')};function money(v){return Number(v).toFixed(2)};function invoicePaidDate(){return ''};function invoicePaymentDateForChange(){return ''};function setInvoicePaidDate(){};function todayIso(){return '2026-12-22'};function nextInvoiceNumberText(){return 'TEST'};function invoiceCustomerAccount(){return 'NMUK'};
${code}
function renderFixture(){document.getElementById('invoiceLines').innerHTML=app.invoices[0].lines.map((l,i)=>fleetInvoiceLineHtml(l).replace(/^<tr\\b/,'<tr data-invoice-source-index="'+i+'"')).join('');bindInvoiceFields();calcInvoice();};renderFixture();
`;
test('month-end invoice row deletion stays visible and removes only the intended line without moving metadata', {skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:60000}, async()=>{
const {chromium}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
const b=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
try{for(const width of [320,390,768,1363]){
 let p=await b.newPage({viewport:{width,height:900}});await p.route('**/*',r=>r.abort());const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.setContent('<!DOCTYPE html><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+css+'</style><div id="invoiceModal" class="modal open"><div class="modalCard invoiceModalCard"><div class="modalBody"><div class="invoiceBox professionalInvoice"><table class="lineTable invoiceWorkTable fleetEomWorkTable"><thead><tr><th>Work</th><th>Amount</th><th>VAT</th></tr></thead><tbody id="invoiceLines"></tbody></table><div id="invoiceSummary"></div></div></div></div></div><script>'+fixture+'</script>');
 assert.equal(errors.length,0,errors.join(';'));assert.equal(await p.locator('#invoiceLines tr').count(),3);
 const row=p.locator('#invoiceLines tr').nth(1),button=row.getByRole('button',{name:'Delete row'});assert.ok(await button.isVisible());await button.scrollIntoViewIfNeeded();const bounds=await button.evaluate(e=>{const r=e.getBoundingClientRect(),cell=e.closest('td').getBoundingClientRect();return r.left>=cell.left-1&&r.right<=cell.right+1&&r.right<=innerWidth+1&&r.left>=0});
 assert.equal(bounds,true,'button overflow '+width);await button.click();
 const saved=await p.evaluate(()=>gatherInvoice('test'));
 assert.equal(saved.lines.length,2);assert.ok(saved.lines[1].description.includes('Puncture repair'));assert.equal(saved.lines[1].nmuk_monthly_extra,true);assert.equal(saved.lines[1].nmuk_monthly_extras[0].amount,20);assert.equal(saved.total,216);assert.equal(saved.fleet_job_ids.length,3);assert.equal(await p.evaluate(()=>app.invoices[0].lines.length),3);
 await p.locator('#invoiceLines tr').first().getByRole('button',{name:'Delete row'}).click();const last=await p.evaluate(()=>gatherInvoice('test'));assert.equal(last.total,24);assert.equal(await p.locator('#invoiceLines [data-remove-line]').isDisabled(),true);
 await p.emulateMedia({media:'print'});assert.equal(await p.locator('#invoiceLines [data-remove-line]').isVisible(),false);
 await p.close();
}}finally{await b.close()}});
