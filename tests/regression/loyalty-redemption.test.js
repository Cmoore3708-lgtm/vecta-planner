import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {loyaltyBookingReceipt,loyaltyJob} from '../../lib/customer-loyalty-redemption.js';

const migration=readFileSync(new URL('../../supabase/migrations/20261207211000_customer_loyalty_redemption.sql',import.meta.url),'utf8');
const mk=()=>randomUUID();
const lines=(amount,paid=false)=>[{type:'Work',description:'Servicing',vat_mode:'inc_vat',amount,...(paid?{invoice_paid_date:'2025-01-02'}:{})}];
const debit=amount=>({type:'Work',description:'Vecta loyalty bonus',vat_mode:'inc_vat',amount:-amount});
test('loyalty retains old earnings, protects holds, applies once at proper VAT, and returns unused and void credit',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec(`
   create role anon; create role authenticated; create role service_role;
   create table customer_garage_accounts(id uuid primary key,email text);
   create table customers(id uuid primary key,email text);
   create table workshop_settings(id text primary key,value jsonb);
   create table jobs(id uuid primary key,source text,customer_account text,status text,registration text,customer_email text,customer_id uuid,customer_note text,job_type text,work_required text);
   create table website_booking_requests(id uuid primary key,job_id uuid,status text,job_types jsonb,work_required text);
   create table invoices(id uuid primary key,job_id uuid unique,registration text,lines jsonb,amount numeric,total numeric,subtotal numeric,vat numeric,
    status text,source text,payment_method text,fleet_customer text,eom_month text);
  `);
  const q=async(sql,params=[])=>pg.query(sql,params);
  const scalar=async(sql,params=[])=>Object.values((await q(sql,params)).rows[0])[0];
  const a=mk(),b=mk(),earned=mk(),future=mk(),next=mk(),cancelled=mk(),fleet=mk(),second=mk(),badDate=mk(),inv=mk(),newInvoice=mk();
  await q("insert into customer_garage_accounts values($1,'a@example.invalid'),($2,'b@example.invalid')",[a,b]);
  await q("insert into workshop_settings values('customer_loyalty_v1','{\"starts_on\":\"2025-01-01\"}')");
  const job=(id,status='booked',email='a@example.invalid',allocation='Staff')=>q("insert into jobs(id,source,status,registration,customer_email,customer_account) values($1,'Staff',$2,'QA00QA',$3,$4)",[id,status,email,allocation]);
  for(const id of [future,next,cancelled,second])await job(id);
  await q("update jobs set source='manual' where id=$1",[second]);
  await job(earned,'completed');await job(badDate,'completed');await job(fleet,'booked','a@example.invalid','NMUK');
  const invoice=(id,job_id,work,total,status='saved',paid='')=>q("insert into invoices(id,job_id,registration,lines,total,subtotal,vat,status,payment_method) values($1,$2,'QA00QA',$3,$4,$5,$6,$7,$8)",[id,job_id,JSON.stringify(work),total,total/1.2,total-total/1.2,status,paid]);
  await invoice(inv,earned,lines(300,true),300,'paid','card');
  await invoice(mk(),badDate,[{...lines(100,true)[0],invoice_paid_date:'2025-02-30'}],100,'paid','card');
  await pg.exec(migration);
  await pg.exec(readFileSync(new URL('../../supabase/migrations/20261207211100_loyalty_manual_and_reclassified_jobs.sql',import.meta.url),'utf8'));
  const wallet=(account=a)=>scalar('select vecta_loyalty_balance($1)',[account]);
  const hold=(job_id,p,account=a)=>scalar('select vecta_loyalty_job($1,$2,$3)',[job_id,account,p]);
  assert.equal((await wallet()).earned_pence,1500);
  assert.equal((await hold(future,1000)).enabled,false);
  await q("update workshop_settings set value=value||'{\"redemption_enabled\":true}' where id='customer_loyalty_v1'");
  assert.equal((await hold(future,1000,b)).eligible,false);
  assert.equal((await hold(fleet,50)).eligible,false);
  assert.equal((await hold(future,1000)).held_pence,1000);
  assert.equal((await hold(future,1000)).held_pence,1000,'same request can only reserve once');
  assert.match((await hold(next,501)).error,/no longer available/);
  assert.equal((await hold(cancelled,500)).held_pence,500);
  await q("update jobs set status='cancelled' where id=$1",[cancelled]);
  assert.equal((await wallet()).remaining_pence,500);
  await assert.rejects(()=>invoice(newInvoice,future,lines(200),200),/include the current loyalty discount/);
  await assert.rejects(()=>invoice(newInvoice,future,[...lines(200),debit(11)],189),/include the current loyalty discount/);
  await invoice(newInvoice,future,[...lines(200),debit(10)],190);
  assert.equal((await wallet()).spent_pence,1000);
  assert.equal((await wallet()).reserved_pence,0);
  await assert.rejects(()=>q('update invoices set total=191 where id=$1',[newInvoice]),/prices are locked/);
  await q("update jobs set status='completed' where id=$1",[future]);
  await q("update invoices set status='paid',payment_method='card',lines=jsonb_set(lines,'{0,invoice_paid_date}','\"2025-01-03\"') where id=$1",[newInvoice]);
  assert.equal((await wallet()).earned_pence,2450);
  await q("update invoices set status='void' where id=$1",[newInvoice]);
  assert.equal((await wallet()).remaining_pence,1500);
  assert.equal(await scalar("select count(*)::integer from vecta_loyalty_audit where action='spend'"),1);
  assert.equal((await hold(next,1500)).held_pence,1500);
  await assert.rejects(()=>q("update invoices set status='saved' where id=$1",[newInvoice]),/no longer available to restore/);
  await q("update jobs set status='cancelled' where id=$1",[next]);
  assert.equal((await hold(second,1500)).held_pence,1500);
  await invoice(mk(),second,[...lines(8),debit(7.99)],0.01);
  assert.equal((await wallet()).spent_pence,799);
  assert.equal((await wallet()).remaining_pence,701);
  assert.equal(await scalar("select vecta_loyalty_discount($1,1500)",[JSON.stringify([{description:'MOT test fee',amount:75,vat_mode:'inc_vat'},{description:'Test fee',amount:30,vat_mode:'no_vat'}])]),0);

 // Old reservations remain removable, but new ones are refused for a known
 // standalone MOT at either price. Different/uncertain work stays eligible.
 const pure=mk(),preexisting=mk(),manual=mk(),mixed=mk(),amended=mk(),valet=mk(),tyres=mk(),unknown=mk(),withParts=mk();
 for (const id of [pure,preexisting,manual,mixed,amended,valet,tyres,unknown,withParts]) await job(id);
 const scope=async(id,jobType,work,requestTypes,requestWork=work)=> {
  await q('update jobs set job_type=$2,work_required=$3 where id=$1',[id,jobType,work]);
  if(requestTypes) await q("insert into website_booking_requests values($1,$2,'confirmed',$3,$4)",[mk(),id,JSON.stringify(requestTypes),requestWork]);
 };
 await scope(pure,'MOT','MOT',['MOT']);
 await scope(preexisting,'MOT','NEVOS vehicle: NO\n\nMOT',['MOT']);
 await scope(manual,'mot','MOT test / MOT preparation.');
 await scope(mixed,'MOT || Full Service','MOT and Full Service',['MOT','Full Service']);
 await scope(amended,'MOT','MOT\nCustomer also requested wiper blades.',['MOT'],'MOT');
 await scope(valet,'MOT','MOT',['MOT','Mini valet']);
 await scope(tyres,'MOT','MOT',['MOT','Tyres']);
 await scope(unknown,'MOT','Check what else is needed',['MOT']);
 await scope(withParts,'MOT','MOT',['MOT']);
 await q("update jobs set customer_note='[[JOB_PARTS_URI:parts]]' where id=$1",[withParts]);
 assert.equal((await hold(preexisting,500)).held_pence,500);
 await pg.exec(readFileSync(new URL('../../supabase/migrations/20261208023300_block_standalone_mot_loyalty_holds.sql',import.meta.url),'utf8'));
 for (const id of [pure,preexisting,manual]) {
  assert.equal((await hold(id,null)).standalone_mot,true);
  assert.match((await hold(id,100)).error,/cannot use it on an MOT-only booking/);
 }
 assert.equal((await wallet()).reserved_pence,500,'the denied holds leave the existing reservation unchanged');
 assert.equal((await hold(preexisting,0)).held_pence,0);
 assert.equal((await wallet()).remaining_pence,701);
 for (const id of [mixed,amended,valet,tyres,unknown,withParts]) {
  assert.equal((await hold(id,100)).standalone_mot,false);
  assert.equal((await hold(id,null)).held_pence,100);
  assert.equal((await hold(id,0)).held_pence,0);
 }
 const motInvoice=mk(),earnedBeforeMot=(await wallet()).earned_pence;
 await q("update jobs set status='completed' where id=$1",[pure]);
 await invoice(motInvoice,pure,[{type:'Work',description:'MOT booking and handling',vat_mode:'inc_vat',amount:75,invoice_paid_date:'2025-01-04'}],75,'paid','card');
 assert.equal((await wallet()).earned_pence,earnedBeforeMot+375,'a paid MOT still earns 5%');
  await pg.exec('set role authenticated');
  await assert.rejects(()=>q('select * from vecta_loyalty_holds'),/permission denied/);
  await assert.rejects(()=>scalar('select vecta_loyalty_job($1,$2,$3)',[next,a,100]),/permission denied/);
 }finally{await pg.close();}
});

test('receipt redemption is bound to verified email and canonical booking job',async()=>{
 const account={id:mk(),email:'a@example.invalid'},r=mk(),j=mk();
 let calls=[];
 const db=async(path,options)=>{calls.push({path,options});if(path.startsWith('website_booking_requests?'))return [{job_id:j,email:account.email,status:'awaiting_review'}];return {eligible:true,held_pence:345};};
 assert.equal((await loyaltyBookingReceipt(db,account,r,345)).held_pence,345);
 assert.deepEqual(JSON.parse(calls[1].options.body),{p_job:j,p_account:account.id,p_pence:345});
 await assert.rejects(()=>loyaltyBookingReceipt(db,{id:mk(),email:'b@example.invalid'},r,345),/your own booking/);
 assert.equal(calls.length,3);
 await assert.rejects(()=>loyaltyJob(db,j,'3',account),/valid amount/);
});
