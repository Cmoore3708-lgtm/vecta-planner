import test from 'node:test';
import assert from 'node:assert/strict';
import {renewalDecision} from '../../public/js/vecta-haynes-renewals.js';

const haynes=(mileage,additional,extra={})=>({source:'HaynesPro',mileage,additional,...extra});

test('a single explicit cam/timing belt renewal mileage is a confirmed schedule threshold',()=>{
 const rule='Renew the camshaft drive belt at 100,000 miles';
 for(const [mileage,want] of [[99_999,'no'],[100_000,'yes'],[110_000,'yes']]){
  assert.deepEqual(renewalDecision(haynes(mileage,[rule]),'timing-belt',mileage),
   {status:want,dueMileage:100000,dueMonths:null,evidence:rule});
 }
});

test('do not infer timing belt replacement from other belts, inspection, conditional work, parts or generic service labels',()=>{
 const lines=['Inspect timing belt every 40,000 miles','Check and replace timing belt if worn at 120,000 miles','Replace auxiliary drive belt at 60,000 miles',
  'Replace toothed belt at 90,000 miles','Replace timing chain at 120,000 miles','Replace water pump drive belt every 40,000 miles',
  'Renew the engine coolant every 90,000 miles','Renew timing belt at 120,000 miles if fitted'];
 for(const line of lines)assert.equal(renewalDecision(haynes(50000,[line]),'timing-belt',50000).status,'unknown',line);
 const r=renewalDecision(haynes(80_000,[],{parts:['Renew timing belt at 75,000 miles'],schedule:'75,000 miles/60 months'}),'timing-belt',80_000);
 assert.equal(r.status,'unknown');assert.equal(r.dueMileage,null);
});

test('do not silently choose competing intervals or unbound/mismatched schedule results',()=>{
 const a='Renew timing belt at 75,000 miles', b='Renew timing belt every 90,000 miles';
 for(const data of [
  haynes(50000,[a,b]),haynes(50000,[a,'Replace timing belt at 60,000 miles (severe use)']),
  haynes(49999,[a]),haynes(50000,[a],{kind:'schedule_choices'}),haynes(50000,[a],{source:'GSF'})]){
  const r=renewalDecision(data,'timing-belt',50000);assert.equal(r.status,'unknown');assert.equal(r.dueMileage,null);
 }
 assert.equal(renewalDecision(haynes(50000,[a,a]),'timing-belt',50000).dueMileage,75000);
});

test('recurring fuel-filter instruction is due at an exact scheduled milestone and needs history between milestones',()=>{
 const row='Renew the fuel filter every 37,500 miles/36 months';
 for(const [mileage,want,scheduled,needsHistory] of [
   [30000,'no',37500,false],[37500,'yes',37500,false],[40000,'unknown',37500,true],
   [74999,'unknown',37500,true],[75000,'yes',75000,false],[91000,'unknown',75000,true]]){
  const r=renewalDecision(haynes(mileage,[row],{ageMonths:24}),'fuel-filter',mileage);
  assert.equal(r.status,want);assert.equal(r.dueMileage,scheduled);assert.equal(!!r.historyNeeded,needsHistory);
  assert.equal(r.intervalMileage,37500);assert.equal(r.dueMonths,36);assert.equal(r.evidence,row);
 }
});

test('preserve known dual mileage/age rules and never say no with an unchecked age',()=>{
 const rule='Replace timing belt and its tensioner every 120 000 km or 5 years';
 const unknown=renewalDecision(haynes(50000,[rule]),'timing-belt',50000);
 assert.deepEqual(unknown,{status:'unknown',dueMileage:74564,intervalMileage:74564,dueMonths:60,evidence:rule});
 assert.equal(renewalDecision(haynes(50000,[rule],{ageMonths:41}),'timing-belt',50000).status,'no');
 const past=renewalDecision(haynes(50000,[rule],{ageMonths:61}),'timing-belt',50000);
 assert.equal(past.status,'unknown');assert.equal(past.historyNeeded,true);
 const first='Renew spark plugs first at 50,000 miles or 5 years';
 assert.equal(renewalDecision(haynes(49999,[first]),'spark-plugs',49999).status,'unknown');
 assert.equal(renewalDecision(haynes(49999,[first],{ageMonths:61}),'spark-plugs',49999).status,'yes');
 const jointly='Renew spark plugs at 50,000 miles and 5 years';
 assert.equal(renewalDecision(haynes(55000,[jointly]),'spark-plugs',55000).status,'unknown');
 assert.equal(renewalDecision(haynes(55000,[jointly],{ageMonths:49}),'spark-plugs',55000).status,'no');
});

test('spark plugs and diesel filter stay separate, reject unknown or missing current mileage',()=>{
 const additional=['Renew the diesel filter at 60,000 miles','Replace spark plugs at 70,000 miles'];
 const data=haynes(65000,additional);
 assert.equal(renewalDecision(data,'fuel-filter',65000).status,'yes');
 assert.equal(renewalDecision(data,'spark-plugs',65000).status,'no');
 assert.equal(renewalDecision(data,'timing-belt',65000).status,'unknown');
 for(const mileage of [undefined,0,-1,65000.7,Infinity,'65000'])assert.equal(renewalDecision(data,'fuel-filter',mileage).status,'unknown');
});

test('brake fluid age-only schedule does not invent a mileage or assume it was never changed',()=>{
 const lookup=(ageMonths,lines)=>renewalDecision({source:'HaynesPro',mileage:37000,ageMonths,additional:lines},'brake-fluid',37000);
 const rows=['Renew the brake fluid (every 2 years)'];
 assert.equal(lookup(20,rows).status,'no');
 assert.equal(lookup(24,rows).status,'yes');
 assert.equal(lookup(24,rows).dueMileage,null);
 assert.equal(lookup(28,rows).status,'unknown');
 assert.equal(lookup(28,rows).historyNeeded,true);
 assert.equal(lookup(undefined,rows).status,'unknown');
 const mixed=['Change brake fluid first after 3 years, then every 24 months'];
 assert.equal(lookup(35,mixed).status,'no');
 assert.equal(lookup(36,mixed).status,'yes');
 assert.equal(lookup(60,mixed).status,'yes');
 assert.equal(lookup(62,mixed).historyNeeded,true);
 for(const line of ['Check brake fluid every 24 months','Top up brake fluid every 24 months','Replace brake fluid if water exceeds 3%','Change brake fluid only if necessary at 24 months'])assert.equal(lookup(24,[line]).dueMonths,undefined);
 assert.equal(lookup(24,['Change brake fluid every 2 years','Change brake fluid every 3 years']).dueMonths,undefined);
 assert.equal(lookup(24,['Replace brake fluid every 37,000 miles / 24 months']).status,'yes');
});
