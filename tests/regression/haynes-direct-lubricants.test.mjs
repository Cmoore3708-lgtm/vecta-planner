import {test} from 'node:test';
import assert from 'node:assert/strict';
import {browserServiceLookup,readMatchedVehicleLubricants} from '../../workers/haynes/service-browser.mjs';
import {serviceResult} from '../../lib/haynes-service.js';
const request={registration:'AB12CDE',purpose:'lubricants',mileage:1,menuFlow:'guided'};
const vehicle={registration:request.registration,typeId:'t_12',make:'Test',model:'Example',variant:'Petrol'};
const oil=[{specification:'SAE 5W-30 · ACEA C3',capacity:'4 L',applicability:'Engine'}];
test('oil-only worker visits matched vehicle lubricants without touching a schedule',async()=>{
 let url='';const urls=[];
 const control={fill(){},click(){},first(){return this;},waitFor(){}};
 const page={setDefaultTimeout(){},route(){},goto(next){url=next;urls.push(next);},url:()=>url,
  locator:()=>control,waitForTimeout:async()=>{},close:async()=>{},evaluate(fn){if(fn.name==='readVehicle')return vehicle;if(fn.name==='readOil')return oil;throw Error('Unexpected page control '+fn.name);}};
 const result=await browserServiceLookup({newPage:async()=>page})(request);
 assert.deepEqual(urls.map(s=>new URL(s).pathname),['/touch/site/layout/makesOverview','/touch/site/layout/lubricants']);
 assert.deepEqual(Object.fromEntries(new URL(url).searchParams),{typeId:vehicle.typeId,currentSubject:'REPAIR_DATA',currentPage:'QUICKGUIDES',groupId:'QUICKGUIDES'});
 assert.deepEqual(serviceResult(result,request).oil,oil);
});
test('older workers supply the direct page identity without a cached maintenance questionnaire',()=>{
 const r=serviceResult({kind:'menu_choice',vehicle,mileage:1},request);
 assert.equal(r.kind,'manual_step');assert.equal(r.vehicle.typeId,vehicle.typeId);assert.equal(r.menu,undefined);
});

function fixture(samples,{redirect}={}){
 let url='',reads=0,opens=0;
 return {get opens(){return opens;},get reads(){return reads;},url:()=>url,
  goto:async target=>{opens++;url=redirect||target;},
  waitForTimeout:async()=>{},
  evaluate:async fn=>{
    if(fn.name==='readVehicle')return {login:url.endsWith('/signin'),blocked:url.endsWith('/verification')};
    assert.equal(fn.name,'readOil');
    return samples[Math.min(reads++,samples.length-1)];
  }};
}
test('wait for delayed notes and stable grades, not the first visible panel',async()=>{
 const other={specification:'0W-30 · BMW Longlife-04',capacity:'4 L',applicability:'Alternative'};
 const page=fixture([[],[{...oil[0],capacity:''}],oil,[...oil,other],[...oil,other]]);
 assert.deepEqual(await readMatchedVehicleLubricants(page,vehicle.typeId,{samples:5}),[...oil,other]);
 assert.equal(page.opens,1);assert.equal(page.reads,5);
});
test('one same-vehicle reload recovers partial data; never send incomplete pairs if both attempts fail',async()=>{
 const partial=[{...oil[0],capacity:''}],page=fixture([partial,partial,oil,oil]);
 assert.deepEqual(await readMatchedVehicleLubricants(page,vehicle.typeId,{samples:2}),oil);
 assert.equal(page.opens,2);
 const empty=fixture([partial]);
 assert.deepEqual(await readMatchedVehicleLubricants(empty,vehicle.typeId,{samples:2}),[]);
 assert.equal(empty.opens,2);
});
test('never read oil or automatically retry another vehicle, sign-in or verification page',async()=>{
 for(const [path,expected] of [['/touch/site/layout/lubricants?typeId=t_99','MISMATCH'],['/signin','LOGIN_REQUIRED'],['/verification','VERIFICATION_REQUIRED']]){
  const page=fixture([oil],{redirect:'https://www.workshopdata.com'+path});
  await assert.rejects(readMatchedVehicleLubricants(page,vehicle.typeId),error=>error.code===expected);
  assert.equal(page.reads,0);assert.equal(page.opens,1);
 }
});
