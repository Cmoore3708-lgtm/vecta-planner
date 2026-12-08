import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorkshopRecommendations} from '../../lib/workshop-recommendations.js';

const first='e43e4567-e89b-12d3-a456-426614174000',second='e43e4567-e89b-12d3-a456-426614174001',other='e43e4567-e89b-12d3-a456-426614174002';
const jobRows=[{id:first,registration:'AB12 CDE',status:'booked',booking_date:'2026-06-01',customer_email:'customer@example.invalid',customer_phone:'07700900100'},{id:second,registration:'AB12CDE',status:'booked'},{id:other,registration:'AB13CDE',status:'booked'}];
function fixture(){
 const settings=new Map(),approvals=[],queries=[],flags={conflict:false};
 const response=x=>new Response(JSON.stringify(x));
 const handler=createWorkshopRecommendations({login:async(req,res)=>{
  if(!req.role){res.status(401).json({error:'sign in'});return false;}
  return req.role;
 },environment:()=>({url:'https://db.invalid',key:'synthetic-service-key'}),
 now:()=>new Date('2026-06-01T23:30:00Z'),
 fetcher:async(url,options)=>{
  const {pathname,searchParams:q}=new URL(url),method=options.method;
  const eq=k=>q.get(k)?.slice(3);
  queries.push({table:pathname.split('/').at(-1),q,method});
  if(pathname.endsWith('/jobs'))return response(jobRows.filter(j=>j.id===eq('id')));
  if(pathname.endsWith('/additional_work_approvals')){
   assert.equal(q.get('select'),'id,registration,status,progress_review_state,progress_booking_date,customer_email,customer_phone,expires_at');
   const ids=q.get('id').slice(4,-1).split(',');
   return response(approvals.filter(a=>a.job_id===eq('job_id')&&ids.includes(a.id)));
  }
  assert.ok(pathname.endsWith('/workshop_settings'));
  if(method==='GET'){
   if(q.get('id').startsWith('like.')){
    const prefix=q.get('id').slice(5,-1);
    return response([...settings.values()].filter(x=>x.id.startsWith(prefix)).slice(Number(q.get('offset')),Number(q.get('offset'))+200));
   }
   return response(settings.has(eq('id'))?[settings.get(eq('id'))]:[]);
  }
  const body=JSON.parse(options.body);
  if(flags.conflict)return response([]);
  if(method==='POST'){
   if(settings.has(body.id))return response([]);
   settings.set(body.id,body);return response([body]);
  }
  assert.equal(method,'PATCH');
  const old=settings.get(eq('id'));
  if(!old||old.value.version!==Number(eq('value->>version')))return response([]);
  const next={...old,...body};settings.set(old.id,next);return response([next]);
 }});
 async function request({job=first,reg='AB12CDE',role='mechanic',body,headers={}}={}){
  const reply={headers:{},status(code){this.code=code;return this},setHeader(k,v){this.headers[k]=v},json(value){this.value=value;return this}};
  await handler({role,method:body?'POST':'GET',query:{job,reg},body,headers},reply);return reply;
 }
 const post=(action,version,extra={},opts={})=>request({...opts,body:{key:'brake-fluid',action,version,...extra}});
 return {settings,approvals,queries,flags,request,post};
}
test('authorizes before querying, validates the saved job/registration, fails closed and disables caching',async()=>{
 const f=fixture();
 assert.equal((await f.request({role:null})).code,401);
 assert.equal(f.queries.length,0);
 assert.equal((await f.request({headers:{'sec-fetch-site':'cross-site'}})).code,403);
 assert.equal((await f.request({reg:'AB13CDE'})).code,404);
 assert.equal((await f.request({job:'unsaved'})).code,400);
 assert.equal(f.queries.length,1);
 const ok=await f.request({reg:'ab12 cde'});
 assert.deepEqual(ok.value,{status:'OK',role:'mechanic',version:0,items:[],history:{}});
 assert.equal(ok.headers['Cache-Control'],'private, no-store');
});
test('stores only encrypted recommendation data, keeps stable approval id and enforces CAS and input boundaries',async()=>{
 const f=fixture(),reason='Moisture reading above limit';
 assert.equal((await f.post('check',0,{reason:'<b>text</b>'})).code,400);
 assert.equal((await f.post('check',0,{reason,price:10})).code,400);
 const checked=await f.post('check',0,{reason});
 assert.equal(checked.code,200);
 const id=checked.value.items[0].approvalId;
 assert.match(id,/^[0-9a-f-]{36}$/);
 const updated=await f.post('check',1,{reason:'Confirmed with a second tester'});
 assert.equal(updated.value.items[0].approvalId,id);
 const stored=JSON.stringify([...f.settings.values()]);
 for(const secret of [first,'AB12CDE','brake-fluid','Confirmed with a second tester',id])assert.ok(!stored.includes(secret));
 assert.ok(!stored.includes(reason));
 assert.equal((await f.post('defer',1)).code,409);
 f.flags.conflict=true;
 assert.equal((await f.post('defer',2)).code,409);
 assert.equal((await f.request()).value.version,2);
});
test('reads only the linked private/published/customer-decision states and keeps purchase details out',async()=>{
 const f=fixture(),checked=await f.post('check',0,{reason:'Fluid deteriorated'});
 const id=checked.value.items[0].approvalId;
 f.approvals.push({id,job_id:first,registration:'UN12ABC',progress_booking_date:'2026-06-01',customer_email:'customer@example.invalid',customer_phone:'07700900100',status:'approved',progress_review_state:'sent',total:900});
 assert.equal((await f.request()).value.items[0].state,'checked');
 f.approvals[0].registration='AB12 CDE';
 f.approvals[0].status='pending';f.approvals[0].progress_review_state='draft';
 assert.equal((await f.request()).value.items[0].state,'draft');
 f.approvals[0].progress_review_state='sent';
 assert.equal((await f.request()).value.items[0].state,'awaiting');
 f.approvals[0].status='declined';
 assert.equal((await f.post('complete',1,{mileage:80000})).code,409);
 assert.equal((await f.request()).value.items[0].state,'declined');
 f.approvals[0].status='approved';
 f.approvals[0].customer_email='wrong@example.invalid';
 assert.equal((await f.request()).value.items[0].state,'checked','no approval from a different recipient');
 assert.equal((await f.post('complete',1,{mileage:80000})).code,409);
 f.approvals[0].customer_email='customer@example.invalid';
 assert.equal((await f.post('complete',1,{mileage:0})).code,400);
 const done=await f.post('complete',1,{mileage:80000});
 assert.equal(done.value.items[0].state,'completed');
 assert.equal(done.value.items[0].completedAt,'2026-06-01T23:30:00.000Z');
 assert.equal(done.value.items[0].completedMileage,80000);
 assert.ok(!JSON.stringify(done.value).includes('total'));
 assert.equal((await f.post('complete',2,{mileage:90000})).code,409);
 assert.deepEqual((await f.request({job:second})).value.history,{'brake-fluid':{date:'2026-06-02',mileage:80000,jobId:first}});
 assert.deepEqual((await f.request({job:other,reg:'AB13CDE'})).value.history,{});
});
test('manual approval is manager-only; defer and approval are not completion history',async()=>{
 const f=fixture();
 assert.equal((await f.post('check',0,{reason:'Inspection confirmed the need'})).code,200);
 assert.equal((await f.post('approve',1)).code,403);
 assert.equal((await f.post('defer',1)).value.items[0].state,'deferred');
 assert.deepEqual((await f.request({job:second})).value.history,{});
 assert.equal((await f.post('check',2,{reason:'Rechecked'})).value.items[0].state,'checked');
 assert.equal((await f.post('approve',3,{}, {role:'manager'})).value.items[0].state,'approved');
 assert.deepEqual((await f.request({job:second})).value.history,{});
 assert.equal((await f.post('complete',4,{mileage:'80000'})).code,400);
 assert.equal((await f.post('complete',4,{mileage:80000})).code,200);
});

test('a schedule recommendation can be deferred before it is confirmed, without recording a replacement',async()=>{
 const f=fixture();
 assert.equal((await f.post('defer',0)).code,400);
 const reply=await f.post('defer',0,{reason:'Haynes: every 24 months. Last change not confirmed.'});
 assert.equal(reply.code,200);
 assert.equal(reply.value.items[0].state,'deferred');
 assert.deepEqual(reply.value.history,{});
 const confirmed=await f.post('check',1,{reason:'Checked against customer service history'});
 assert.equal(confirmed.value.items[0].state,'checked');
 assert.equal(confirmed.value.items[0].approvalId,reply.value.items[0].approvalId);
});
