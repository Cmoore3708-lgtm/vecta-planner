import test from 'node:test';
import assert from 'node:assert/strict';
import {bookingConfirmationAlerts} from '../../lib/customer-app.js';

const job={id:'18c93be8-fdf2-4cea-8fa7-f965631e565f',registration:'QA12 ABC',booking_date:'2027-01-05',status:'booked',source:'Walk-in',customer_email:'Driver+work@example.invalid',work_required:'Private fixture text',amount_quoted:99};
function fixture(t){
 const env=process.env.VERCEL_ENV;
 process.env.VERCEL_ENV='production';
 t.after(()=>{if(env===undefined)delete process.env.VERCEL_ENV;else process.env.VERCEL_ENV=env;});
 const saved=new Map(),reads=[],sent=[];
 const f={account:'Staff',saved,reads,sent};
 f.db=async (path,options={})=>{
  reads.push(path);
  if(path.startsWith('workshop_settings?')){
   assert.equal(new URL(path,'https://fake.invalid').searchParams.get('id'),'eq.jobcustomer:'+job.id);
   return [{value:{customer_account:f.account}}];
  }
  assert.equal(path,'customer_portal_events?on_conflict=dedupe_key');
  assert.equal(options.method,'POST');
  assert.match(options.headers.Prefer,/ignore-duplicates/);
  const row=JSON.parse(options.body);
  if(saved.has(row.dedupe_key))return [];
  saved.set(row.dedupe_key,row);return [row];
 };
 f.send=(context={job,request:null},result={accepted:true},opts={})=>bookingConfirmationAlerts(f.db,context,result,{walkIn:true,dispatch:async(db,ctx)=>sent.push(ctx),...opts});
 return f;
}
test('a newly sent Staff confirmation adds the same private portal event as a website booking',async t=>{
 const f=fixture(t);
 assert.equal(await f.send(),true);
 const [e]=[...f.saved.values()];
 assert.deepEqual({...e,dedupe_key:undefined},{dedupe_key:undefined,job_id:job.id,registration:'QA12ABC',customer_email:'driver+work@example.invalid',
  actor:'workshop',kind:'booking_confirmed',message:'Good news, your booking is confirmed!'});
 assert.match(e.dedupe_key,/^staff-confirmation:[a-f0-9]{64}$/);
 assert.equal(await f.send(),false);
 assert.equal(await f.send(undefined,{accepted:true,already_sent:true}),false);
 assert.equal(f.sent.length,1);
 assert.equal(f.saved.size,1);
});
test('preview, failed send, cancelled or non-Staff job and preview environments cannot queue a Staff alert',async t=>{
 const f=fixture(t);
 for(const result of [null,{accepted:false},{accepted:true,already_sent:true}])assert.equal(await f.send(undefined,result),false);
 for(const patch of [{status:'cancelled'},{status:'provisional'},{archived:true},{customer_email:''},{customer_email:'one@example.invalid;other@example.invalid'}]){
  assert.equal(await f.send({job:{...job,...patch}}),false);
 }
 f.account='Contractor';assert.equal(await f.send(),false);
 f.account='Staff';assert.equal(await f.send({job,request:{id:'website-request'}}),false);
 process.env.VERCEL_ENV='preview';assert.equal(await f.send(),false);
 assert.equal(f.saved.size,0);assert.deepEqual(f.sent,[]);
});
test('the website confirmation still dispatches its pre-existing event without inserting another',async t=>{
 const f=fixture(t);
 const context={job,request:{id:'linked-website-request'}};
 assert.equal(await f.send(context,{accepted:true},{walkIn:false}),true);
 assert.equal(f.saved.size,0);
 assert.deepEqual(f.sent,[context]);
});
