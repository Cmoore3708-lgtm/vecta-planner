import assert from 'node:assert/strict';
import test from 'node:test';
import {lookupService} from '../../lib/haynes-service-proxy.js';
import {jobHaynesAttempt} from '../../lib/job-haynes-attempt.js';

const queueId='00000000-0000-4000-8000-000000000001';
const differentId='00000000-0000-4000-8000-000000000002';
const fixtureDb='https://fixture.invalid';
const request={registration:'ZZ00ZZ',mileage:1,period:'',purpose:'lubricants',menuFlow:'guided',menuChoices:[]};
const response=body=>Response.json(body);
function fixture(t,fetch){
 t.mock.method(globalThis,'fetch',fetch);
 const keys={HAYNES_RELAY_SITE_TOKEN:'a'.repeat(64),VERCEL_ENV:'preview',VECTA_TEST_SUPABASE_URL:fixtureDb,VECTA_TEST_SUPABASE_SERVICE_ROLE_KEY:'fixture'};
 const original=Object.fromEntries(Object.keys(keys).map(key=>[key,process.env[key]]));
 Object.assign(process.env,keys);
 t.after(()=>{for(const [key,value] of Object.entries(original)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
}

test('Haynes proxy keeps the verified queue ID while polling, never accepting a missing ID on enqueue',async t=>{
 const replies=[
  {status:'PENDING',id:queueId},
  {status:'PENDING',result:null,request},
  {status:'PENDING',id:differentId},
  {status:'PENDING'},
  {status:'PENDING',id:'not-a-uuid'},
 ];
 const calls=[];
 fixture(t,async (_url,options)=>{calls.push(JSON.parse(options.body));return response(replies.shift());});
 assert.deepEqual(await lookupService(request),{status:'PENDING',id:queueId});
 assert.deepEqual(await lookupService(request,queueId),{status:'PENDING',id:queueId});
 assert.deepEqual(await lookupService(request,queueId),{status:'PENDING',id:queueId},'a poll cannot switch to another queued job');
 assert.deepEqual(await lookupService(request),{status:'UNAVAILABLE'});
 assert.deepEqual(await lookupService(request),{status:'UNAVAILABLE'});
 assert.deepEqual(calls,[{action:'enqueue',request},{action:'poll',id:queueId},{action:'poll',id:queueId},{action:'enqueue',request},{action:'enqueue',request}]);
});

test('standalone oil-only job survives a pending poll, then reveals the matched vehicle instead of caching a failure',async t=>{
 const calls=[];
 let record;
 const match={status:'MATCHED',result:{kind:'manual_step',mileage:1,period:'',vehicle:{registration:request.registration,make:'Fixture',model:'Example',variant:'1.6',typeId:'t_00001'}}};
 fixture(t,async (url,options)=>{
  if(url.startsWith(fixtureDb)){
   if(options.method==='GET')return response(record?[record]:[]);
   record=JSON.parse(options.body);
   return response([record]);
  }
  const body=JSON.parse(options.body);
  calls.push(body);
  if(body.action==='enqueue')return response({status:'PENDING',id:queueId});
  if(calls.length===2)return response({status:'PENDING',result:null,request});
  return response(match);
 });
 assert.deepEqual(await jobHaynesAttempt('synthetic-job',request,false,lookupService),{status:'PENDING',id:queueId});
 assert.deepEqual(await jobHaynesAttempt('synthetic-job',request,false,lookupService),{status:'PENDING',id:queueId});
 const finish=await jobHaynesAttempt('synthetic-job',request,false,lookupService);
 assert.equal(finish.status,'MATCHED');
 assert.equal(finish.result.kind,'manual_step');
 assert.equal(finish.result.vehicle.typeId,'t_00001');
 assert.deepEqual(calls,[{action:'enqueue',request},{action:'poll',id:queueId},{action:'poll',id:queueId}]);
 assert.equal(record.value.reply.status,'MATCHED');
});
