import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {invoiceBonusPence} from '../../lib/loyalty-earning.js';
import {PGlite} from '@electric-sql/pglite';

const migration=name=>readFileSync(new URL('../../supabase/migrations/'+name+'.sql',import.meta.url),'utf8');
const change='20261217142500_loyalty_tyre_rate';
const old='2026-12-17', newRate='2026-12-18';
const line=(description,amount,vat_mode='inc_vat',extra={})=>({description,amount,vat_mode,...extra});
const mixed=[line('Tyres · 205/55R16 · Supply & fit tyre',100,'ex_vat'),line('Full service',180)];

test('SQL tyre rewards split the amounts actually paid, round once, and preserve pre-change earnings and wallet restrictions',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create role anon; create role authenticated; create role service_role;
   create table customer_garage_accounts(id uuid primary key,email text);
   create table customers(id uuid primary key,email text);
   create table workshop_settings(id text primary key,value jsonb);
   create table jobs(id uuid primary key,source text,customer_account text,status text,registration text,customer_email text,customer_id uuid,customer_note text,job_type text,work_required text);
   create table website_booking_requests(id uuid primary key,job_id uuid,status text,job_types jsonb,work_required text);
   create table invoices(id uuid primary key,job_id uuid unique,registration text,lines jsonb,amount numeric,total numeric,subtotal numeric,vat numeric,status text,source text,payment_method text,fleet_customer text,eom_month text);
  `);
  await pg.exec(migration('20261207211000_customer_loyalty_redemption'));
  await pg.exec(migration('20261207211100_loyalty_manual_and_reclassified_jobs'));
  await pg.exec(migration('20261208023300_block_standalone_mot_loyalty_holds'));
  await pg.exec(migration(change));
  const earn=async(paid,paidOn,lines,jobType='',work='')=>{
   const result=Number((await pg.query('select public.vecta_loyalty_earned_pence($1,$2,$3,$4,$5) as earned',[paid,paidOn,JSON.stringify(lines),jobType,work])).rows[0].earned);
   assert.equal(invoiceBonusPence({lines},{job_type:jobType,work_required:work},Math.round(paid*100),paidOn),result,'portal and SQL must award the same pence');
   return result;
  };
  assert.equal(await earn(300,old,mixed,'Tyres || Full Service'),1500);
  assert.equal(await earn(300,newRate,mixed,'Tyres || Full Service'),1200);
  assert.equal(await earn(270,newRate,[...mixed,line('Vecta loyalty bonus',-30)],'Tyres || Full Service'),1080);
  assert.equal(await earn(100,newRate,[line('215/55 R17 premium',100)]),250);
  assert.equal(await earn(100,newRate,[line('2 × 215/55ZR17 premium',100)]),250);
  assert.equal(await earn(100,newRate,[line('Bridgestone premium',100,'inc_vat',{tyre_invoice:{size:'215/55R17'}})]),250);
  assert.equal(await earn(100,newRate,[line('Bridgestone premium',100,'inc_vat',{work_description:'[[VECTA_BOOKED_TYRE_LINE:front driver]]'})]),250);
  assert.equal(await earn(100,newRate,[line('Supply and fit front right tyre',100)]),250);
  assert.equal(await earn(100,newRate,[line('Parts',100)],'Tyres','Replacement tyre'),250);
  assert.equal(await earn(100,newRate,[line('Parts',100)],'Tyres','Tyres and service'),500);
  assert.equal(await earn(100,newRate,[line('Full service',100)],'Tyres','Replacement tyre'),500);
  assert.equal(await earn(100,newRate,[line('Tyre advisory inspection',100)],'Tyres','Replacement tyre'),500);
  assert.equal(await earn(100,newRate,[line('Tyre pressure sensor',100)],'Tyres'),500);
  assert.equal(await earn(100,newRate,[line('Tyres and full service',100)],'Tyres || Full Service'),500);
  assert.equal(await earn(100,newRate,[line('Puncture repair',100)],'Puncture repair'),500);
  assert.equal(await earn(.20,newRate,[line('Tyres',.20)]),1);
  assert.equal(await earn(.14,newRate,[line('Tyres',.12),line('Other',.02)]),0);
  assert.equal(await earn(.14,newRate,[line('Tyres',.08),line('Other',.06)]),1);
  assert.equal(await earn(100,newRate,[line('Tyres','-20'),line('Tyres','invalid'),line('Service',100)]),500);
  assert.equal(await earn(100,newRate,{},'Tyres',''),250);
  assert.equal(await earn(100,newRate,{},'Tyres || Service',''),500);

  // Run the actual manual invoice form serializer. No invoice or ledger writes.
  const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
  const functions=['lineHtml','gatherInvoice','invoiceEditorLineValue','invoiceTotals'].map(name=>{
   const start=html.indexOf('function '+name+'(');assert.ok(start>=0);
   const end=html.slice(start+1).search(/\n(?:async )?function /);assert.ok(end>=0);
   return html.slice(start,start+1+end);
  }).join('\n');
  const c={app:{invoices:[],settings:{vatRate:20}},invoicePaidDate:()=>null,invoicePaymentDateForChange:()=>newRate,
   invoiceCustomerAccount:()=> 'STAFF',todayIso:()=>newRate,nextInvoiceNumberText:()=> 'TEST-MIX',
   setInvoicePaidDate:(inv,day)=>{inv.lines[0].invoice_paid_date=day;},
   esc:v=>String(v).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')};
  c.window=c;vm.createContext(c);vm.runInContext(functions,c);
  const editorRows=[line('Interim service',95),line('Front-right tyre',64)];
  c.document=parseHTML('<table><tbody id="invoiceLines">'+editorRows.map(c.lineHtml).join('')+'</tbody></table>').document;
  const captured=JSON.parse(JSON.stringify(c.gatherInvoice('manual-invoice')));
  assert.deepEqual(captured.lines.map(x=>[x.description,x.amount]),[['Interim service',95],['Front-right tyre',64]]);
  assert.equal(captured.total,159);
  // The pre-cutover financial behavior must not change. Both implementations
  // agree after the position-only migration, including edge and exclusion cases.
  await pg.exec(migration('20261217145100_loyalty_positioned_tyres'));
  assert.equal(await earn(captured.total,old,captured.lines,'Interim Service || Tyres'),795);
  assert.equal(await earn(captured.total,newRate,captured.lines,'Interim Service || Tyres'),635);
  for(const title of ['2 rear tyres','Offside front tyre','N/S/R tyre','Front‑right tyre','Rear tyre.','Front passenger tyre']){
   assert.equal(await earn(64,newRate,[line(title,64)]),160,title);
  }
  for(const title of ['Front-right puncture repair','Front-right tyre pressure sensor','Alignment and front-right tyre','Full service + front-right tyre','Rear tyre check']){
   assert.equal(await earn(64,newRate,[line(title,64)]),320,title);
  }

  const account='11111111-1111-4111-8111-111111111111',job='22222222-2222-4222-8222-222222222222',invoice='33333333-3333-4333-8333-333333333333';
  await pg.query("insert into customer_garage_accounts values($1,'a@example.invalid')",[account]);
  await pg.query("insert into workshop_settings values('customer_loyalty_v1','{\"starts_on\":\"2025-01-01\",\"redemption_enabled\":true}')");
  await pg.query("insert into jobs(id,source,customer_account,status,registration,customer_email,job_type,work_required) values($1,'Staff','Staff','completed','QA12ABC','a@example.invalid','Tyres','Replacement tyre')",[job]);
  const saved=[line('Tyres',100,'inc_vat',{invoice_paid_date:'2026-01-02'})];
  await pg.query("insert into invoices(id,job_id,registration,lines,total,status,payment_method) values($1,$2,'QA12ABC',$3,100,'paid','card')",[invoice,job,JSON.stringify(saved)]);
  await pg.exec('set role service_role');
  const wallet=async()=> (await pg.query('select public.vecta_loyalty_balance($1) as wallet',[account])).rows[0].wallet;
  assert.equal((await wallet()).earned_pence,500);
  await pg.exec('reset role; set role authenticated');
  await assert.rejects(wallet,/permission denied/);
  await assert.rejects(()=>earn(100,newRate,[line('Tyres',100)]),/permission denied/);
  await pg.exec('reset role');
  assert.deepEqual((await pg.query("select lines,total::int from invoices where id=$1",[invoice])).rows,[{lines:saved,total:100}]);
 }finally{await pg.close();}
});
