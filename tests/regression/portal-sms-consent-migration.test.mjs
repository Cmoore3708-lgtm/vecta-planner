import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('SMS opt-in receipts stay service-only and append-only',async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  await db.exec(readFileSync(new URL('../../supabase/migrations/20261211144621_portal_sms_consent.sql',import.meta.url),'utf8'));
  const insert="insert into public.portal_sms_consents(job_id,recipient_phone,notice_version,consented_at,mode) values ('00000000-0000-0000-0000-000000000001','+447700900123','booking-sms-v1',now(),'pilot') returning id";
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(db.query(insert),/permission denied/);
   await assert.rejects(db.query('select * from public.portal_sms_consents'),/permission denied/);
   await db.exec('reset role');
  }
  await db.exec('set role service_role');
  assert.ok((await db.query(insert)).rows[0].id);
  assert.equal((await db.query('select count(*)::int count from public.portal_sms_consents')).rows[0].count,1);
  await assert.rejects(db.query('delete from public.portal_sms_consents'),/permission denied/);
 }finally{await db.close();}
});
