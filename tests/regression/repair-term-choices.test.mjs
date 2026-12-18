import test from 'node:test';
import assert from 'node:assert/strict';
import {observedRepairTerms} from '../../workers/repair-quotes/repair-term-choices.mjs';
const now=Date.parse('2026-12-18T12:00:00Z');
const row=(scopeLabel,extra={})=>({scopeLabel,fitmentConfirmed:true,relation:'selected-catalogue-related-term',...extra});
function fixture(){
 const results=[row('front left stabiliser link',{netPackPence:999,sku:'INTERNAL'}),
  row('left front stabiliser link'),row('rear left stabiliser link'),row('front right stabiliser link'),
  row('front stabiliser link'),row('front left drop link'),row('front left stabiliser link bush',{relation:'global-search-result'}),
  row('front left sway bar link',{fitmentConfirmed:false})];
 return {registration:'QA12ABC',work:'Supply and fit front nearside drop link',catalogue:{
  registration:'QA12ABC',selectedVehicle:true,resultsVehicleScoped:true,complete:true,results,total:results.length,checkedAt:new Date(now).toISOString()
 }};
}
test('different supplier wording is a non-binding choice, never an auto-quote or a wrong-position suggestion',()=>{
 const result=observedRepairTerms(fixture(),now);
 assert.deepEqual(result,[{searchTerm:'front left stabiliser link',requiresConfirmation:true}]);
 assert.doesNotMatch(JSON.stringify(result),/999|INTERNAL|bush|rear|right/);
});
test('global, stale, wrong-vehicle, truncated or multi-job evidence does not suggest a replacement',()=>{
 for(const change of [
  f=>f.catalogue.resultsVehicleScoped=false,
  f=>f.catalogue.selectedVehicle=false,
  f=>f.catalogue.registration='QA34DEF',
  f=>f.catalogue.checkedAt='2020-01-01',
  f=>f.catalogue.total++,
  f=>f.catalogue.complete=false,
  f=>f.work='replace front nearside drop link and starter'
 ]){const f=fixture();change(f);assert.deepEqual(observedRepairTerms(f,now),[]);}
});
