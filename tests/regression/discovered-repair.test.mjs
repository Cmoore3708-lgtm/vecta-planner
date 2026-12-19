import test from 'node:test';
import assert from 'node:assert/strict';
import {discoverReplacement,reconcileDiscoveredRepair} from '../../workers/repair-quotes/discovered-repair.mjs';

const now=Date.parse('2026-12-18T12:00:00Z'),registration='QA12ABC',vin='TEST12345A1234567';
function mock(part='rear differential mount',op='Replace rear differential mount'){
 const evidence={registration,vin,selectedVehicle:true,checkedAt:new Date(now).toISOString()};
 return {registration,work:'Supply and fit '+part,gsf:{...evidence,catalogueComplete:true,resultCount:2,parts:[
  {sku:'P1',scopeLabel:part,packUnits:1,fitmentConfirmed:true,inStock:false,vatBasis:'EX_VAT',costPence:1000},
  {sku:'P2',scopeLabel:part,packUnits:1,fitmentConfirmed:true,inStock:true,vatBasis:'EX_VAT',costPence:4000}
 ]},haynes:{...evidence,variant:'Fictional vehicle variant',operationsComplete:true,operations:[{label:op,id:'1D01901429WV0',unit:'hours',hoursMilli:700}]}};
}
test('an unrecognised replacement noun uses provider evidence, not a part whitelist or per-registration recipe',()=>{
 for(const [part,label] of [['rear differential mount','Replace rear differential mount'],['bonnet release cable','Renew bonnet release cable'],['rear offside wheel bearing','Renew right rear wheel bearing']]){
  const input=mock(part,label),result=reconcileDiscoveredRepair(input,now);
  assert.equal(result.part.sku,'P2');assert.equal(result.part.costPence,4000);assert.equal(result.labour.hoursMilli,700);
  assert.ok(!JSON.stringify(result).includes(vin));
 }
});
test('discovery needs a single explicit instruction and preserves position and part identity',()=>{
 for(const work of ['Check starter motor','replace pads and discs','replace rear spring\nand fit starter','replace rear spring if cracked','replace two springs','replace rear / front spring','replace rear front spring','replace rear spring / starter','replace rear spring + starter'])
  assert.equal(discoverReplacement(work),null,work);
 for(const op of ['Replace front differential mount','Replace rear differential mount bracket','Remove and refit rear differential mount','Replace differential mount','Renew rear differential mount and carrier'])
  assert.throws(()=>reconcileDiscoveredRepair(mock('rear differential mount',op),now),/LABOUR_REVIEW_REQUIRED/);
});
test('ambiguous labour and mismatched vehicle, stock, VAT or complete parts evidence fail closed',()=>{
 for(const [change,code] of [
  [o=>{o.haynes.vin='DIFF12345A1234567'},'REVIEW_REQUIRED'],
  [o=>{delete o.gsf.vin},'REVIEW_REQUIRED'],
  [o=>{o.gsf.parts[1].packUnits=2},'REVIEW_REQUIRED'],
  [o=>{o.gsf.parts[1].fitmentConfirmed=false},'REVIEW_REQUIRED'],
  [o=>{o.gsf.parts[1].scopeLabel='rear differential mount bracket'},'REVIEW_REQUIRED'],
  [o=>{o.gsf.parts[1].vatBasis='INC_VAT'},'REVIEW_REQUIRED'],
  [o=>{o.gsf.parts[1].inStock=false},'OUT_OF_STOCK'],
  [o=>{o.gsf.resultCount++},'REVIEW_REQUIRED'],
  [o=>{o.haynes.operations.push({...o.haynes.operations[0]})},'LABOUR_REVIEW_REQUIRED'],
  [o=>{o.haynes.operations[0].unit='minutes'},'LABOUR_REVIEW_REQUIRED']
 ]){const input=mock();change(input);assert.throws(()=>reconcileDiscoveredRepair(input,now),e=>e.code===code);}
});
