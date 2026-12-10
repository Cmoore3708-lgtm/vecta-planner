import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../lib/job-engine-oil.js';
import {completeJobOil,gsfOilResult,gsfOilRequest} from '../../lib/job-oil-gsf.js';

const reg='AB12CDE',request=gsfOilRequest(reg);
const vehicle={registration:reg,typeId:'t_42',make:'Example',model:'Example',variant:'Petrol'};
const verified=()=>({request,vehicle:'Example 1.6',recipeId:'gsf-selected-vehicle-v1',fitmentVerified:true,oilVerified:true,scopeVerified:true,
 oilSpecification:'GSF vehicle-applied oil recommendation',fuelType:'petrol',checkedAt:new Date().toISOString(),requiredKinds:['oil','oil_filter'],items:[
  {kind:'oil',sku:'SYNTOIL5',brand:'Example',description:'Engine Oil 5W30 - 5L',quantityMilli:4250,packQuantityMilli:5000,packNetPence:5000,unitNetPence:1000,inStock:true,vatBasis:'EX_VAT'},
  {kind:'oil_filter',sku:'FILTER',brand:'Example',description:'Oil filter',quantityMilli:1000,unitNetPence:500,inStock:true,vatBasis:'EX_VAT'}]});
test('GSF accepts only the exact verified car and actual engine refill, not the pack or charged litres',()=>{
 const raw=verified();
 assert.deepEqual(gsfOilResult(raw,request),{specification:'5W-30',capacity:'4.25 L',applicability:''});
 assert.equal(gsfOilResult({...raw,oilSpecification:'5W-30 Stellantis FPW9.55535/03'},request)?.specification,'5W-30 Stellantis FPW9.55535/03');
 for(const bad of [
  {...raw,request:{...request,registration:'XY12XYZ'}},{...raw,oilVerified:false},{...raw,checkedAt:'2025-01-01'},
  {...raw,oilSpecification:'0W-20'}, {...raw,items:[{...raw.items[0],description:'Motor oil 5 L'},raw.items[1]]},
  {...raw,items:[{...raw.items[0],description:'Engine oil 5W-30 / 0W-20 - 5 L'},raw.items[1]]},
  {...raw,items:[{...raw.items[0],estimated:true},raw.items[1]]},
  {...raw,items:[{...raw.items[0],quantityMilli:0},raw.items[1]]}
 ])assert.equal(gsfOilResult(bad,request),null);
 assert.ok(completeJobOil({specification:'5W30 ACEA C3',capacity:'Engine, Engine sump, including filter 4,25 (l)'}));
 for(const capacity of ['', 'five litres', '4.25 L excluding filter','4.25 L; 4.5 L','40 L'])assert.equal(completeJobOil({specification:'5W30',capacity}),false);
});

test('GSF forwards exact oil wording without confusing pack size and refill',()=>{
 const raw=verified(),[oil,filter]=raw.items;
 raw.items=[{...oil,description:'Engine Oil 5W30 Stellantis FPW9.55535/03 · Fully Synthetic - 5L'},filter];
 const expected={specification:'5W30 Stellantis FPW9.55535/03 · Fully Synthetic',capacity:'4.25 L',applicability:''};
 assert.deepEqual(gsfOilResult(raw,request),expected);
 assert.deepEqual(gsfOilResult({...raw,oilSpecification:'SAE 5W-30'},request),expected);
 assert.equal(gsfOilResult({...raw,oilSpecification:'5W-30 ACEA C3'},request)?.specification,'5W-30 ACEA C3');
});

test('wait for Haynes, then try one shared GSF fallback when a result has no matched grade and refill',async t=>{
 const env={VERCEL_ENV:'preview',VECTA_TEST_SUPABASE_SERVICE_ROLE_KEY:'fixture',VECTA_MAIN_USER:'test',VECTA_MAIN_PASSWORD:'fixture',HAYNES_RELAY_SITE_TOKEN:'a'.repeat(64)};
 const before=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));Object.assign(process.env,env);
 t.after(()=>{for(const [k,v] of Object.entries(before))v===undefined?delete process.env[k]:process.env[k]=v;});
 const rows=new Map(),calls=[];
 let haynes='pending',gsf='PENDING';
 const fullGsfOil='5W30 Stellantis FPW9.55535/03';
 const pendingId='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  const body=options.body&&JSON.parse(options.body);
  if(url.includes('/functions/v1/')){
   calls.push('haynes:'+body.action);
   if(body.action==='enqueue'){assert.equal(body.request.purpose,'lubricants');assert.deepEqual(body.request.menuChoices,[]);}
   else assert.equal(body.id,pendingId);
   if(haynes==='pending')return Response.json({status:'PENDING',...(body.action==='enqueue'?{id:pendingId}:{})});
   if(haynes==='offline')return Response.json({status:'OFFLINE'});
   return Response.json({status:'MATCHED',result:{kind:haynes==='legacy'?'manual_step':'lubricants',mileage:1,period:'',vehicle:{...vehicle,registration:body.request?.registration||reg},
    oil:[{specification:haynes==='missing-grade'?'ACEA C3':'5W-30 ACEA C3',capacity:haynes==='complete'||haynes==='missing-grade'?'4.3 L':''}]}});
  }
  if(url.endsWith('/rpc/gsf_service_queue')){
   calls.push('gsf');assert.deepEqual(body.p_payload.request,request);assert.equal(body.p_action,'enqueue');assert.match(body.p_payload.actor,/^[a-f0-9]{64}$/);
   const result=verified();result.items[0].description='Engine Oil '+fullGsfOil+' - 5L';
   return Response.json(gsf==='MATCHED'?{status:'MATCHED',result}:{status:gsf});
  }
  assert.match(url,/workshop_settings/);
  const query=new URL(url).searchParams,key=body?.id||query.get('id').slice(3),row=rows.get(key);
  if(options.method==='POST'&&row)return Response.json([]);
  if(options.method==='PATCH'&&(query.has('value->>revision')&&query.get('value->>revision')!=='eq.'+row.value.revision||
    query.has('updated_at')&&query.get('updated_at')!=='eq.'+row.updated_at))return Response.json([]);
  if(body)rows.set(key,{...row,...body});
  return Response.json(rows.has(key)?[rows.get(key)]:[]);
 });
 async function call(job='visit',query={},headers={authorization:'Basic '+Buffer.from('test:fixture').toString('base64')}){
  const req={method:'GET',query:{reg,job,...query},headers},res={setHeader(){},status(){return this;},end(){},json(v){this.value=v;}};
  await handler(req,res);return res.value;
 }
 await call('unauth',{},{});assert.deepEqual(calls,[]);
 assert.equal((await call('visit',{saved_only:'1'})).status,'NOT_FOUND');assert.deepEqual(calls,[]);
 assert.equal((await call()).status,'PENDING');assert.equal((await call()).status,'PENDING');
 assert.deepEqual(calls,['haynes:enqueue','haynes:poll']);
 haynes='missing-capacity';assert.deepEqual(await call(),{status:'PENDING',source:'GSF'});
 assert.equal((await call('visit',{saved_only:'1'})).status,'NOT_FOUND');
 gsf='MATCHED';const final=await call();
 assert.equal(final.result.source,'GSF');assert.equal(final.result.selected,0);assert.equal(final.result.oil[0].capacity,'4.25 L');assert.equal(final.result.oil[0].specification,fullGsfOil);
 assert.equal(final.result.typeId,'t_42');assert.deepEqual(calls,['haynes:enqueue','haynes:poll','haynes:poll','gsf','gsf']);
 assert.deepEqual(await call('visit',{saved_only:'1'}),final);assert.deepEqual(await call('visit',{retry:'1'}),final);
 haynes='complete';const direct=await call('second');assert.equal(direct.result.source,'HaynesPro');assert.equal(calls.at(-1),'haynes:enqueue');
 haynes='legacy';gsf='OFFLINE';const manual=await call('old-worker');assert.equal(manual.result.typeId,'t_42');assert.equal(manual.result.workerUpdateRequired,true);assert.equal(manual.result.oil,undefined);
 assert.equal((await call('old-worker',{saved_only:'1'})).status,'NOT_FOUND');
 haynes='missing-grade';gsf='MATCHED';assert.equal((await call('no-grade')).result.source,'GSF');
 haynes='offline';assert.equal((await call('offline-haynes')).result.source,'GSF');
 rows.set('job_oil:old-saved:'+reg,{value:{registration:reg,selected:0,oil:[{specification:'5W-30',capacity:''}]},updated_at:'prior'});
 assert.equal((await call('old-saved')).result.source,'GSF');
 haynes='legacy';
 const short=await call('short-plate',{reg:'A1'});
 assert.equal(short.result.typeId,'t_42','a plate unsupported by GSF still gets its direct Haynes link');
 assert.equal(calls.at(-1),'haynes:enqueue');
});
