import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {parseHTML} from 'linkedom';
import {REPAIR_OPERATIONS} from '../../lib/repair-operations.js';
import {repairRequest,calculateRepairQuote} from '../../lib/repair-quote.js';
import {repairReplayQuote} from '../../lib/repair-quote-replay.js';
import {repairQuoteHandler} from '../../api/repair-quote.js';
import {lookupRepair} from '../../workers/repair-quotes/catalogue.mjs';
import {readAlternatorTime} from '../../workers/repair-quotes/repair-time-reader.mjs';

const now=Date.parse('2026-12-18T12:00:00Z'), reviewedAt=new Date(now-60000).toISOString();
const plate='QA12ABC', typeId='t_123456', operationId='1D01901429WV0';
const haynesOrigin='https://www.workshopdata.com';
const repairUrl=haynesOrigin+'/touch/site/layout/repairTimes?typeId='+typeId+'&groupId=QUICKGUIDES';
const checks=[
 ['Supply and fit front brake pads','front-brake-pads-replacement','Front brake pads','Replace front brake pads',550],
 ['Supply & fit rear coil spring','rear-coil-spring-replacement','Rear coil spring','Renew rear coil spring',1400],
 ['supply and fit starter motor','starter-motor-replacement','Starter motor','Replace starter motor',700],
 ['replace offside rear coil spring','rear-right-coil-spring-replacement','Rear right coil spring','Renew rear right coil spring',1200]
];
const opRequest=work=>repairRequest({registration:plate,work});
function fixture([work,operation,part,operationLabel,hours],options={}){
 const candidate=(sku,desc,price,stock)=>({sku,description:desc,price,stock,brand:'Fixture'});
 const products=options.products??[candidate('QA-1',part,'£20.00','OUT OF STOCK'),candidate('QA-2',part,'£40.00','IN STOCK'),candidate('QA-3',part,'£50.00','IN STOCK')];
 const events=[];
 const loc=(actions={})=>({count:async()=>1,isVisible:async()=>true,waitFor:async()=>{},...actions});
 const textLoc=value=>loc({innerText:async()=>value});
 let gsfUrl='', haynesUrl='', registered=false;
 const gsfPage={url:()=>gsfUrl,goto:async url=>{gsfUrl=url;},locator:s=>{
  if(s==='reg')return loc({fill:async value=>events.push(['gsf-plate',value])});
  if(s==='submit')return loc({click:async()=>{}});
  if(s==='search')return loc({fill:async value=>events.push(['gsf-search',value]),press:async key=>events.push(['gsf-key',key])});
  if(s==='identity')return textLoc(options.gsfPlate??plate);
  if(s==='basis')return textLoc(options.vat??'EX VAT');
  if(s==='total')return textLoc(String(options.total??products.length));
  if(s==='rows')return {count:async()=>products.length,nth:i=>({locator:key=>textLoc(products[i][key])})};
  throw Error('unexpected selector '+s);
 }};
 const row=loc({scrollIntoViewIfNeeded:async()=>{}});
 const {document}=parseHTML('<html><body><p>Total time (H)</p><input id="numberPlate" value="'+plate+'"><table><tr><td>'+operationId+'</td><td><span>'+(options.operationLabel??operationLabel)+'</span></td><td>'+(hours/1000).toFixed(2)+'</td></tr></table></body></html>');
 const haynesPage={url:()=>haynesUrl,goto:async url=>{haynesUrl=url;},waitForTimeout:async()=>{},
  evaluate:async()=>registered?{registration:plate,typeId:options.typeId??typeId,variant:'Synthetic variant',make:'Fixture',model:'Fixture'}:{},
  locator:s=>s==='a[href]'?{evaluateAll:async()=>[repairUrl]}:s==='li:not(:has(li))'?{filter:()=>({...row,nth:()=>row})}:s==='#licencePlateBtn'?loc({click:async()=>{registered=true;}}):loc({fill:async value=>events.push(['haynes-plate',value])}),
  getByText:(label,{exact})=>{assert.equal(label,part);assert.equal(exact,true);return loc();},
  frames:()=>[{url:()=>haynesUrl,evaluate:async(fn,arg)=>fn(arg,document)}]};
 const config={calibrationApproved:true,repairOperations:{[operation]:{gsf:{startUrl:'https://trade.gsfcarparts.com',registrationInput:'reg',registrationSubmit:'submit',searchInput:'search',searchTerm:part,identity:'identity',vatBasis:'basis',parts:'rows',totalCount:'total',sku:'sku',description:'description',price:'price',stock:'stock',brand:'brand'}}},
  haynes:{startUrl:haynesOrigin,navigationMode:'workshopdata-registration'},
  vehicles:[{registration:plate,variant:'Synthetic variant',approved:true,reviewedAt,gsfIdentity:plate,haynesIdentity:plate,haynesTypeId:typeId,fitmentEvidence:'fixture',
   repairOperations:{[operation]:{approved:true,reviewedAt,fitmentEvidence:'fixture exact fitment',haynesHeading:part,haynesOperationId:operationId,haynesOperationLabel:operationLabel,gsfParts:['QA-1','QA-2','QA-3'].map(sku=>({sku,description:part}))}}}]};
 return {events,config,request:opRequest(work),lookup:()=>lookupRepair({gsfPage,haynesPage},opRequest(work),config,{now:()=>now})};
}

test('recognise the complete typed job and preserve axle, side and existing alternator scope',()=>{
 for(const [work,id] of checks)assert.equal(opRequest(work).operation,id);
 assert.equal(opRequest('Supply and fit alternator').operation,'alternator-replacement');
 for(const work of ['fit brake pads','fit coil spring','fit both rear coil springs','fit two rear coil springs','supply rear coil spring','diagnose starter motor','fit front brake pads + rear coil spring','replace alternator and belt','replace hybrid battery','fit starter motor if needed','fit starter motor, repair wiring'])assert.throws(()=>opRequest(work),/UNSUPPORTED_OPERATION/,work);
 assert.throws(()=>repairReplayQuote({registration:'FV65JTY',work:'replace starter motor'},{now}),/INVALID_REQUEST/);
});
for(const item of checks){
 test('fixture: '+item[0]+' binds stock-aware GSF cost and a reviewed Haynes row',async()=>{
  const f=fixture(item),evidence=await f.lookup(),q=calculateRepairQuote(evidence,f.request,{now});
  assert.deepEqual(f.events,[['gsf-plate',plate],['gsf-search',item[2]],['gsf-key','Enter'],['haynes-plate',plate]]);
  assert.equal(q.part.sku,'QA-2');assert.equal(q.part.costPence,4000);assert.equal(q.partsPence,6000);
  assert.equal(q.labour.hoursMilli,item[4]);assert.equal(q.labour.operation,item[1]);
  assert.equal(q.chargedHoursMilli,Math.ceil(item[4]/500)*500);assert.equal(q.labourPence,q.chargedHoursMilli*5);
  assert.equal(q.totalIncVatPence,q.netPence+q.vatPence);
 });
}
test('different registrations, incomplete catalogues, altered parts and ambiguous labour never create a quote',async()=>{
 for(const [change,code] of [
  [{vat:'INC VAT'},'REVIEW_REQUIRED'],[{gsfPlate:'WRONG'},'REVIEW_REQUIRED'],[{total:4},'REVIEW_REQUIRED'],
  [{typeId:'t_999'},'LABOUR_REVIEW_REQUIRED'],[{operationLabel:'Replace rear brake pads'},'LABOUR_REVIEW_REQUIRED'],
  [{operationLabel:'Replace front brake pads and discs'},'LABOUR_REVIEW_REQUIRED'],
  [{products:[{sku:'QA-1',description:'Rear brake pads',price:'£20.00',stock:'IN STOCK'}]},'REVIEW_REQUIRED']
 ])await assert.rejects(fixture(checks[0],change).lookup(),e=>e.code===code,JSON.stringify(change));
 const unreviewed=fixture(checks[0]);unreviewed.config.vehicles[0].repairOperations={};
 await assert.rejects(unreviewed.lookup(),e=>e.code==='REVIEW_REQUIRED');assert.equal(unreviewed.events.length,0);
 const noConfig=fixture(checks[0]);noConfig.config.repairOperations={};
 await assert.rejects(noConfig.lookup(),e=>e.code==='SETTINGS_REQUIRED');assert.equal(noConfig.events.length,0);
});
test('approved non-alternator labour needs unique matching hours, explicit unit and exact replacement label',()=>{
 const render=(label,time='0.50',unit='Total time (H)')=>parseHTML('<html><body><p>'+unit+'</p><div><span>'+operationId+'</span><span>'+label+'</span><span>'+time+'</span></div></body></html>').document;
 const input={operationId,operationLabel:'Replace front brake pads'};
 assert.equal(readAlternatorTime(input,render(input.operationLabel)).hoursMilli,500);
 for(const document of [render('Replace rear brake pads'),render(input.operationLabel,'0.50 1.25'),render(input.operationLabel,'0.50','Total time (minutes)')])
  assert.throws(()=>readAlternatorTime(input,document),/LABOUR_REVIEW_REQUIRED/);
});
test('latest queue migration accepts only parser operation IDs and retains the supplier lock and same-request completion guard',()=>{
 const file=fs.readFileSync(new URL('../../supabase/migrations/20261218215100_expand_repair_quote_operations.sql',import.meta.url),'utf8');
 const allowed=[...file.match(/->>'operation',''\) not in \(([\s\S]+?)\)/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]);
 assert.deepEqual(allowed,REPAIR_OPERATIONS);
 assert.match(file,/gsf_service_jobs/);assert.match(file,/p_payload->'result'->'request'=request/);assert.match(file,/to service_role/);
});
test('manager can only queue extended work after the rollout switch; unsafe requests never touch the queue',async()=>{
 const call=async(env,body,queue)=>{
  const handler=repairQuoteHandler({env,authenticate:async()=>true,queue});
  const res={setHeader(){},status(n){this.code=n;return this;},json(data){this.data=data;return this;}};
  await handler({method:'POST',headers:{},body},res);return res;
 };
 const f=fixture(checks[0]),request=f.request;
 const env={REPAIR_QUOTING_ENABLED:'true'},never=()=>assert.fail('queue touched unexpectedly');
 assert.equal((await call(env,request,never)).data.status,'SETTINGS_REQUIRED');
 env.REPAIR_QUOTE_EXTENDED_ENABLED='true';
 assert.equal((await call(env,{...request,work:'replace brake pads and discs'},never)).code,400);
 const res=await call(env,request,async(action,{request:q})=>{assert.equal(action,'enqueue');assert.deepEqual(q,request);return {status:'PENDING'};});
 assert.equal(res.data.status,'PENDING');
});

test('in-memory PostgreSQL upgrades the queue without exposing it or accepting a mismatched worker result',async t=>{
 const {PGlite}=await import('@electric-sql/pglite');
 const db=new PGlite();t.after(()=>db.close());
 const read=name=>fs.readFileSync(new URL('../../'+name,import.meta.url),'utf8');
 await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
 await db.exec(read('docs/sql/repair-quote-queue.sql'));
 // Only these GSF fields are needed to exercise the shared-busy gate.
 await db.exec("create table public.gsf_service_jobs(status text, lease uuid, deadline timestamptz); grant select on public.gsf_service_jobs to service_role;");
 const old=read('supabase/migrations/20261106215500_shared_gsf_busy.sql');
 await db.exec(old.slice(old.indexOf('CREATE OR REPLACE FUNCTION public.vecta_repair_quote_queue'),old.indexOf('\nrevoke all on function public.gsf_service_queue')));
 const queue=async(action,payload)=> (await db.query('select public.vecta_repair_quote_queue($1,$2::jsonb) result',[action,JSON.stringify(payload)])).rows[0].result;
 const request=opRequest('Supply and fit rear coil spring'),actor='a'.repeat(64);
 assert.equal((await queue('enqueue',{actor,request})).status,'INVALID_REQUEST');
 await db.exec(read('supabase/migrations/20261218215100_expand_repair_quote_operations.sql'));
 await db.exec('set role anon');
 await assert.rejects(queue('pull',{}),/permission denied/);
 await db.exec('reset role; set role service_role');
 assert.equal((await queue('pull',{})).status,'IDLE');
 await db.exec('reset role; insert into public.gsf_service_jobs values (\'WORKING\',gen_random_uuid(),now()+interval \'1 minute\'); set role service_role;');
 assert.equal((await queue('enqueue',{actor,request})).status,'BUSY');
 await db.exec('reset role; delete from public.gsf_service_jobs; set role service_role;');
 assert.equal((await queue('enqueue',{actor,request:{...request,operation:'unsupported-replacement'}})).status,'INVALID_REQUEST');
 assert.equal((await queue('enqueue',{actor,request})).status,'PENDING');
 const task=await queue('pull',{});assert.equal(task.status,'JOB');assert.deepEqual(task.request,request);
 const completion={id:task.id,lease:task.lease,status:'MATCHED',request};
 const {recorded}= (await db.query('select now()::text recorded')).rows[0];
 const result={request,checkedAt:recorded,parts:[]};
 assert.equal((await queue('complete',{...completion,result:{...result,request:opRequest('replace front coil spring')}})).status,'EXPIRED');
 assert.equal((await queue('complete',{...completion,result})).status,'SAVED');
 assert.equal((await queue('complete',{...completion,result})).status,'SAVED');
 assert.equal((await queue('enqueue',{actor,request})).status,'MATCHED');
 assert.equal((await queue('enqueue',{actor,request:opRequest('replace alternator')})).status,'PENDING');
});
