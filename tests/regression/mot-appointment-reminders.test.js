import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {parseHTML} from 'linkedom';
import {dispatchMotAppointmentReminders} from '../../lib/mot-appointment-reminders.js';
import {dueMotAppointments,motAppointment,startMotAppointmentReminders} from '../../public/js/vecta-mot-reminders.js';

test('claims only explicit open MOTs within 15 minutes once per manager device, with retries and moved times',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create table jobs(id uuid primary key,booking_date date,customer_note text,mot_time text,drop_time time,job_type text,status text,archived boolean,card_type text);
    create table workshop_push_subscriptions(endpoint text primary key,subscription jsonb,audience text);
    insert into workshop_push_subscriptions values ('phone','{}','manager'),('pc','{}','manager'),('ipad','{}','mechanic');`);
  await db.exec(fs.readFileSync('supabase/migrations/20261208081600_mot_appointment_reminders.sql','utf8'));
  await db.exec(`with samples(delta,job_type,status,archived,card_type,marker,legacy) as (values
      (10,'Service || MOT','booked',false,'job','actual',null),
      (9,'MOT test','in_progress',false,'job','legacy','actual'),
      (5,'MOT','archived',true,'job','actual',null),
      (5,'MOT','booked',false,'quote','actual',null),
      (5,'MOT','booked',false,'job','deleted',null),
      (5,'MOT','booked',false,'job','Tomorrow','actual'),
      (5,'MOT','booked',false,'job','none',null),
      (5,'MOT','cancelled',false,'job','actual',null),
      (5,'MOT','provisional',false,'job','actual',null),
      (5,'Tyres','booked',false,'job','actual',null),
      (18,'MOT','booked',false,'job','actual',null),
      (-5,'MOT','booked',false,'job','actual',null))
    insert into jobs
    select gen_random_uuid(),uk::date,
      case marker when 'actual' then '[[mot_time:'||to_char(uk,'HH24:MI')||']]' when 'Tomorrow' then '[[MOT_TIME:Tomorrow]]'
      when 'deleted' then '[[VECTA_SOFT_DELETE:yes]][[MOT_TIME:'||to_char(uk,'HH24:MI')||']]' else null end,
      case when legacy='actual' then to_char(uk,'HH24:MI') end,
      uk::time,job_type,status,archived,card_type
    from samples cross join lateral (select (now()+delta*interval '1 minute') at time zone 'Europe/London' uk) local_clock;`);
  const claim=async()=>(await db.query('select * from claim_mot_appointment_reminders()')).rows;
  const rows=await claim();
  assert.equal(rows.length,4);
  assert.deepEqual(new Set(rows.map(row=>row.endpoint)),new Set(['phone','pc']));
  assert.equal(new Set(rows.map(row=>row.job_id)).size,2);
  assert.ok(rows.every(row=>/^\d\d:\d\d$/.test(row.appointment_time)));
  assert.deepEqual(await claim(),[]);
  await db.exec("update mot_appointment_reminder_deliveries set retry_at=now()-interval '1 second',sent=(endpoint='phone')");
  assert.deepEqual((await claim()).map(row=>row.endpoint),['pc','pc']);
  await db.exec(`update jobs set customer_note='[[MOT_TIME:'||to_char((now()+interval '12 minutes') at time zone 'Europe/London','HH24:MI')||']]'
    where job_type='Service || MOT'`);
  const moved=await claim();assert.equal(moved.length,2);
  assert.notEqual(String(moved[0].appointment_at),String(rows.find(row=>row.job_id===moved[0].job_id).appointment_at));
  const rights=(await db.query(`select has_function_privilege('authenticated','public.claim_mot_appointment_reminders()','execute') auth,
      has_function_privilege('service_role','public.claim_mot_appointment_reminders()','execute') service`)).rows[0];
  assert.deepEqual(rights,{auth:false,service:true});
 }finally{await db.close();}
});

test('background push expires at the appointment, retries independently and never changes booking badges',async()=>{
 const now=Date.parse('2026-12-08T11:15:00Z'),calls=[],payloads=[];
 const rows=['phone','pc','expired-subscription','retry','after-test'].map(endpoint=>({
  job_id:'123',appointment_time:'11:30',appointment_at:endpoint==='after-test'?'2026-12-08T11:14:00Z':'2026-12-08T11:30:00Z',endpoint,subscription:{endpoint}
 }));
 const result=await dispatchMotAppointmentReminders(async (path,options)=>{
  calls.push([path,options]);if(path.startsWith('rpc/'))return rows;
 },async(sub,payload,opts)=>{
  if(sub.endpoint==='expired-subscription'||sub.endpoint==='retry')throw Object.assign(Error(),{statusCode:sub.endpoint==='retry'?503:410});
  payloads.push([sub.endpoint,payload,opts]);
 },()=>now);
 assert.deepEqual(result,{claimed:5,failed:1});
 assert.deepEqual(payloads.map(([name])=>name),['phone','pc']);
 for(const [,p,o] of payloads){
  assert.match(p.body,/11:30/);
  assert.equal(p.web_push,8030);assert.equal(p.taskReminder,true);
  assert.equal(p.notification.navigate,'https://vecta-planner.vercel.app/?view=planner');
  assert.equal(p.notification.silent,false);assert.equal(p.app_badge,undefined);assert.equal(p.notification.app_badge,undefined);
  assert.deepEqual(o,{urgency:'high',TTL:900});
 }
 assert.deepEqual(calls.map(([,options])=>options.method),['POST','PATCH','PATCH','DELETE']);
 assert.match(calls[3][0],/expired-subscription/);
});

const sample={id:'test',booking_date:'2026-12-08',job_type:'Full Service || MOT',status:'booked',drop_time:'09:00',customer_note:'[[MOT_TIME:11:30]]',registration:'SAMPLE'};
test('appointments use UK test time, not workshop arrival, certificate expiry, cancellation or supplier labels',()=>{
 assert.equal(motAppointment(sample).at,Date.parse('2026-12-08T11:30:00Z'));
 assert.equal(motAppointment({...sample,booking_date:'2026-07-08'}).at,Date.parse('2026-07-08T10:30:00Z'));
 assert.equal(motAppointment({...sample,booking_date:'2026-10-25',customer_note:'[[MOT_TIME:01:30]]'}).at,Date.parse('2026-10-25T01:30:00Z'));
 for(const patch of [{status:'cancelled'},{status:'provisional'},{status:'ready_to_invoice'},{archived:true},{job_type:'Tyres'},
  {booking_date:'2026-03-29',customer_note:'[[MOT_TIME:01:30]]'},{customer_note:'[[MOT_TIME:Wash Autos]]'},
  {customer_note:'[[MOT_TIME:Tomorrow]]',mot_time:'11:30'},{customer_note:'[[VECTA_DELETED:abc]] [[MOT_TIME:11:30]]'},
  {customer_note:'',mot_due:'2026-12-08'}])assert.equal(motAppointment({...sample,...patch}),null);
 assert.equal(dueMotAppointments([sample],Date.parse('2026-12-08T11:14:59Z')).length,0);
 assert.equal(dueMotAppointments([sample],Date.parse('2026-12-08T11:15:00Z')).length,1);
 assert.equal(dueMotAppointments([sample],Date.parse('2026-12-08T11:30:00Z')).length,0);
});

test('foreground PC shows an accessible reminder once; closed or ready background notification suppresses a duplicate',()=>{
 const uk=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London',dateStyle:'short',timeStyle:'short'});
 const [day,time]=uk.format(Date.now()+5*60000).split(' ');
 const {document}=parseHTML('<html><body></body></html>');
 const create=document.createElement.bind(document);
 document.createElement=name=>{const node=create(name);node.showModal=()=>node.setAttribute('open','');return node;};
 const seen=new Map();let check,alerts='off';
 const win={document,navigator:{userAgent:'Desktop'},addEventListener(){},setInterval:run=>{check=run;},
  localStorage:{getItem:key=>seen.get(key),setItem:(key,value)=>seen.set(key,value)},
  vectaMotBookingState:()=>({jobs:[{...sample,booking_date:day,customer_note:'[[MOT_TIME:'+time+']]'}]}),
  vectaPortalAlertsState:()=>({status:alerts})};
 alerts='enabled';startMotAppointmentReminders(win);assert.equal(document.querySelector('dialog'),null);
 alerts='off';check();assert.match(document.querySelector('dialog p').textContent,/SAMPLE · MOT due at/);
 document.querySelector('button').onclick();check();assert.equal(document.querySelector('dialog'),null);
});
