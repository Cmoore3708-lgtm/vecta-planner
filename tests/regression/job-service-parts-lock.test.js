import assert from 'node:assert/strict';
import test from 'node:test';
import handler from '../../lib/haynes-service-proxy.js';
import fs from 'node:fs';
import {haynesServiceInterval,savedHaynesMenuInterval} from '../../lib/haynes-service-interval.js';

const fixtureDb='https://fixture.invalid',registration='AB12CDE',auth='Basic '+Buffer.from('manager:test-only').toString('base64');
const menu={id:'hm_'+'a'.repeat(24),label:'Conditions',options:[{id:'ho_'+'b'.repeat(24),label:'Normal conditions'}]};
function fixture(t){
 const env={VERCEL_ENV:'preview',VECTA_TEST_SUPABASE_URL:fixtureDb,VECTA_TEST_SUPABASE_SERVICE_ROLE_KEY:'fixture',HAYNES_RELAY_SITE_TOKEN:'a'.repeat(64),VECTA_MAIN_USER:'manager',VECTA_MAIN_PASSWORD:'test-only'};
 const saved=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete process.env[k];else process.env[k]=v;}});
 const rows=new Map(),supplier=[],state={offline:false,storageDown:false,missing:false};
 t.mock.method(globalThis,'fetch',async (url,options)=>{
  if(!url.startsWith(fixtureDb)){
   const {request}=JSON.parse(options.body);supplier.push(request);
   if(state.offline)return Response.json({status:'OFFLINE'});
   if(state.menuReplies){const found=state.menuReplies.find(row=>JSON.stringify(row.request.menuChoices)===JSON.stringify(request.menuChoices));return Response.json(found?{status:'MATCHED',result:found.result}:{status:'UNAVAILABLE'});}
   const base={vehicle:{registration:request.registration,make:'Fixture',model:'Example',variant:'1.6',typeId:'t_1'},mileage:request.mileage,menuFlow:'guided'};
   const schedule=state.schedule||{period:'mp_1',schedule:'Normal service',periods:[{id:'mp_1',label:'60,000 miles/48 months'}]};
   const result=request.menuChoices.length?{...base,...schedule,parts:state.missing?[]:[request.mileage>=55000?'Air filter':'Oil filter']}:{...base,kind:'menu_choice',menu};
   return Response.json({status:'MATCHED',result});
  }
  const q=new URL(url).searchParams,write=options.body&&JSON.parse(options.body),key=write?.id||q.get('id')?.slice(3),row=rows.get(key);
  if(state.storageDown&&key.startsWith('job_service_parts:'))return Response.json({},{status:503});
  if(options.method==='POST'&&row)return Response.json([]);
  if(options.method==='PATCH'&&((q.has('updated_at')&&q.get('updated_at')!=='eq.'+row.updated_at)||(q.has('value->>revision')&&q.get('value->>revision')!=='eq.'+row.value.revision)))return Response.json([]);
  if(write)rows.set(key,{...row,...write});
  return Response.json(rows.has(key)?[rows.get(key)]:[]);
 });
 const ask=async (query={},authorization=auth)=>{
  const res={code:200,setHeader(){},status(c){this.code=c;return this;},json(value){this.value=value;}};
  await handler({method:'GET',headers:{authorization},query:{job:'fixture-job',sheet:'full',reg:registration,mileage:'50000',menuFlow:'guided',...query}},res);
  return {status:res.code,...res.value};
 };
 return {ask,supplier,state,rows};
}
const picked={menuChoices:JSON.stringify([{menu:menu.id,option:menu.options[0].id}])};
test('a completed schedule is pinned to the particular job, registration and sheet type across sessions',async t=>{
 const {ask,supplier,rows}=fixture(t);
 assert.equal((await ask({},'')).status,401);assert.equal(supplier.length,0);
 assert.equal((await ask({sheet:'bad'})).status,'INVALID_REQUEST');
 assert.equal((await ask({saved_only:'1',mileage:undefined})).status,'NOT_FOUND');
 const choices=await ask();assert.equal(choices.result.kind,'menu_choice');
 assert.equal([...rows.keys()].filter(k=>k.startsWith('job_service_parts:')).length,0);
 const confirmed=await ask(picked);assert.equal(confirmed.pinned,true);assert.deepEqual(confirmed.result.parts,['Oil filter']);
 assert.equal((await ask({mileage:'58500'})).result.mileage,50000);
 assert.equal((await ask({saved_only:'1',mileage:undefined})).pinned,true);
 assert.equal((await ask({retry:'1'})).pinned,true);
 assert.equal(supplier.length,2,'viewing the saved parts never calls the supplier');
 for(const other of [{job:'new-visit'},{reg:'XY34ABC'},{sheet:'interim'}])assert.equal((await ask({...other,saved_only:'1'})).status,'NOT_FOUND');
 const changed=await ask({...picked,mileage:'60000',refresh:'1'});
 assert.equal(changed.pinned,true);assert.deepEqual(changed.result.parts,['Air filter']);
 assert.equal((await ask()).result.mileage,60000);assert.equal(supplier.length,3);
});
test('a failed refresh cannot replace pinned service parts and unavailable storage cannot start a PC lookup',async t=>{
 const {ask,supplier,state}=fixture(t);
 assert.equal((await ask(picked)).pinned,true);
 state.offline=true;
 assert.equal((await ask({...picked,mileage:'54000',refresh:'1'})).status,'OFFLINE');
 assert.deepEqual((await ask()).result.parts,['Oil filter']);
 state.storageDown=true;
 assert.equal((await ask({job:'new-visit'})).status,'UNAVAILABLE');
 assert.equal(supplier.length,2);
});
test('an empty combustion-parts response is not treated as a confirmed list',async t=>{
 const {ask,state,supplier}=fixture(t);state.missing=true;
 const result=await ask(picked);assert.equal(result.status,'MATCHED');assert.equal(result.pinned,undefined);
 assert.equal((await ask({saved_only:'1'})).status,'NOT_FOUND');
 assert.equal(supplier.length,1);
});

test('the existing guided Haynes lookup saves the exact selected interval for the customer portal',async t=>{
 const {ask,supplier,rows,state}=fixture(t);
 state.schedule={system:'ms_1',period:'mp_3',schedule:'54,000 miles/36 months',periods:[{id:'mp_1',label:'18,000 miles/12 months'},{id:'mp_2',label:'36,000 miles/24 months'},{id:'mp_3',label:'54,000 miles/36 months'},{id:'mp_4',label:'72,000 miles/48 months'}]};
 const reply=await ask(picked);assert.equal(reply.pinned,true);
 const record=rows.get('job_service_parts:fixture-job:'+registration+':full');assert.equal(haynesServiceInterval(record.value,registration,50000),18000);
 assert.equal(haynesServiceInterval(record.value,registration,51000),null);
 assert.equal((await ask({saved_only:'1'})).pinned,true);assert.equal(supplier.length,1);
});

test('real UK 9,000-mile menu is captured before a failed parts sheet, and is exact-visit scoped',async t=>{
 const {ask,supplier,rows,state}=fixture(t);
 state.menuReplies=JSON.parse(fs.readFileSync('tests/fixtures/haynes/uk-9000-mile-guided-menu.json','utf8'));
 for(const row of state.menuReplies){
  const r=await ask({mileage:'15000',scheduleMode:'choose',menuChoices:JSON.stringify(row.request.menuChoices)});
  assert.equal(r.result.kind,row.result.kind);
  if(row.request.menuChoices.length===3){assert.equal(r.service_interval_miles,9000);assert.equal(r.service_interval_mileage,15000);assert.equal(r.service_interval_registration,registration);assert.equal(r.service_interval_job,'fixture-job');}
 }
 const evidence=rows.get('job_service_interval:fixture-job:'+registration+':full');assert.ok(evidence);
 assert.equal(savedHaynesMenuInterval(evidence.value,registration,15000,'fixture-job'),9000);
 assert.equal(savedHaynesMenuInterval(evidence.value,registration,15001),null);
 assert.equal(savedHaynesMenuInterval(evidence.value,'XY99ZZZ',15000),null);
 assert.equal(rows.has('job_service_parts:fixture-job:'+registration+':full'),false);
 assert.equal(supplier.length,5,'one real-shaped relay response per choice, no extra supplier requests');
 const savedOnly=await ask({saved_only:'1'});assert.equal(savedOnly.status,'NOT_FOUND');assert.equal(savedOnly.service_interval_miles,9000);assert.equal(supplier.length,5);
 const final=state.menuReplies[3];
 await ask({job:'another-visit',mileage:'15000',scheduleMode:'choose',menuChoices:JSON.stringify(final.request.menuChoices)});
 assert.equal(rows.has('job_service_interval:another-visit:'+registration+':full'),false,'cannot reuse a path from another job');
});
