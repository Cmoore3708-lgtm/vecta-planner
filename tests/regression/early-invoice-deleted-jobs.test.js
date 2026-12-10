import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

const sql=name=>readFileSync(new URL('../../supabase/migrations/'+name,import.meta.url),'utf8');
test('a recoverable deletion keeps the linked early invoice without permitting implicit completion',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon; create role authenticated;
    create table jobs(id int primary key,status text, archived boolean, completed_at timestamptz,
      booking_date date, technician text,ramp text,customer_note text);
    create table invoices(job_id int references jobs(id),source text);
    insert into jobs values (1,'booked',false,null,'2026-12-10','Chris','Left','note');
    insert into invoices values (1,'workshop_early');`);
  const archive="customer_note=customer_note || E'\\n' || '[[VECTA_SOFT_DELETE:"+encodeURIComponent(JSON.stringify({deleted_at:'2026-12-10T17:30:00.000Z',status:'booked',archived:false,financial_record:true})) + "]]', archived=true";
  await db.exec(sql('20261208140000_keep_early_invoices_separate.sql'));
  await assert.rejects(db.exec('update jobs set '+archive),/An early invoice is not completion/);
  await db.exec(sql('20261210173500_allow_recoverable_delete_of_early_invoiced_jobs.sql'));
  for (const patch of ["archived=true","archived=true, customer_note='[[VECTA_SOFT_DELETE:bad]]'",archive+", status='completed'",archive+",completed_at=now()",archive+",booking_date='2026-12-11'",archive+",technician='Anyone'",archive+",ramp='Right'"])
    await assert.rejects(db.exec('update jobs set '+patch),/An early invoice is not completion/);
  await db.exec('update jobs set '+archive);
  assert.deepEqual((await db.query('select status,archived,completed_at,technician,ramp from jobs')).rows,
    [{status:'booked',archived:true,completed_at:null,technician:'Chris',ramp:'Left'}]);
  assert.deepEqual((await db.query('select * from invoices')).rows,[{job_id:1,source:'workshop_early'}]);
  await db.exec("update jobs set archived=false,customer_note='note'");
  await assert.rejects(db.exec("update jobs set status='completed',completed_at=now(),archived=true"),/An early invoice is not completion/);
  await db.exec("update jobs set status='completed',completed_at=now(),archived=true, customer_note='note [[VECTA_WORK_COMPLETED:verified]]'");
  assert.equal((await db.query('select status from jobs')).rows[0].status,'completed');
 }finally{await db.close();}
});
