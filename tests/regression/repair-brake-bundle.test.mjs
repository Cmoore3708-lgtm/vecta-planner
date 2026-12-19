import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateFrontBrakeBundle} from '../../lib/repair-brake-bundle.js';
import {roundedRepairTotal} from '../../lib/repair-quote.js';

const now=Date.parse('2026-12-18T12:00:00Z'),checkedAt=new Date(now).toISOString();
const operation='front-brake-discs-and-pads-replacement';
function fixture(){
 const vin='TEST12345A1234567',registration='QA12ABC',brakeSetupKey='fixture-front-brake-setup-1';
 const identity={vin,registration,brakeSetupKey,selectedVehicle:true,checkedAt};
 const p=(sku,scope,unit,unitsPerPack,netPackPence,availablePacks)=>({sku,brand:'Fixture',scope,unit,unitsPerPack,netPackPence,availablePacks,checkedAt,brakeSetupKey,axle:'front',fitmentConfirmed:true,vatBasis:'EX_VAT'});
 return {registration,
  parts:{...identity,discs:{complete:true,total:2,options:[p('SINGLE','discs','disc',1,2400,2),p('PAIR','discs','disc',2,5000,1)]},
   pads:{complete:true,total:1,options:[p('PADS','pads','axle-pad-set',1,3000,1)]}},
  labour:{...identity,complete:true,operations:[{operation,operationId:'FIXTURE-COMBINED',checkedAt,axle:'front',includes:['pads','discs'],brakeSetupKey,unit:'hours',scopeConfirmed:true,hoursMilli:700}]}
 };
}
test('uses two single discs or one disc pair and one axle pad set, with one labour operation',()=>{
 const f=fixture(),single=calculateFrontBrakeBundle(f,now);
 assert.deepEqual(single.components.map(p=>[p.sku,p.quantity,p.unitsPerPack]),[['SINGLE',2,1],['PADS',1,1]]);
 assert.equal(single.partsPence,11700);
 assert.equal(single.labourPence,5000);
 assert.equal(single.chargedHoursMilli,1000);
 assert.equal(single.totalIncVatPence,roundedRepairTotal(16700).totalIncVatPence);
 f.parts.discs.options[0].availablePacks=1;
 const pair=calculateFrontBrakeBundle(f,now);
 assert.deepEqual(pair.components.map(p=>[p.sku,p.quantity,p.unitsPerPack]),[['PAIR',1,2],['PADS',1,1]]);
 assert.equal(pair.labourPence,5000);
 assert.ok(!JSON.stringify(pair).includes(f.parts.vin));
});
test('rejects incomplete, incompatible, short-stock, stale, unknown or duplicate product evidence',()=>{
 for(const [change,error] of [
  [f=>f.parts.discs.options[0].availablePacks=1,'OUT_OF_STOCK'],
  [f=>f.parts.pads.options[0].unit='one-pad','PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.pads.options[0].axle='rear','PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.pads.options[0].brakeSetupKey='other-caliper','PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.discs.options[0].unitsPerPack=3,'PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.discs.options[0].availablePacks=undefined,'PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.discs.options[0].vatBasis='INC_VAT','PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.discs.options[0].checkedAt='2020-01-01','PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.discs.total=3,'PARTS_REVIEW_REQUIRED'],
  [f=>f.parts.pads.options[0].sku='SINGLE','PARTS_REVIEW_REQUIRED'],
  [f=>f.labour.vin='TEST12345A1234568','VEHICLE_REVIEW_REQUIRED']
 ]){
  const f=fixture();
  if(error==='OUT_OF_STOCK')f.parts.discs.options[1].availablePacks=0;
  change(f);
  assert.throws(()=>calculateFrontBrakeBundle(f,now),{code:error});
 }
});
test('does not substitute two standalone or conflicting times for proven combined labour',()=>{
 for(const change of [
  f=>f.labour.operations=[...['pads','discs'].map(p=>({...f.labour.operations[0],operation:'front-brake-'+p+'-replacement'}))],
  f=>f.labour.operations.push({...f.labour.operations[0],hoursMilli:800}),
  f=>f.labour.operations[0].includes=['discs'],
  f=>f.labour.operations[0].axle='rear',
  f=>f.labour.operations[0].unit='minutes',
  f=>f.labour.complete=false,
 ]){const f=fixture();change(f);assert.throws(()=>calculateFrontBrakeBundle(f,now),{code:'LABOUR_REVIEW_REQUIRED'});}
});
test('expiry is bounded by the oldest relevant source observation',()=>{
 const f=fixture();
 f.labour.operations[0].checkedAt=new Date(now-600000).toISOString();
 assert.equal(calculateFrontBrakeBundle(f,now).expiresAt,new Date(now+300000).toISOString());
});
