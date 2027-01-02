import test from 'node:test';
import assert from 'node:assert/strict';
import {haynesServiceInterval} from '../../lib/haynes-service-interval.js';
import {serviceResult} from '../../lib/haynes-service.js';
const vehicle={registration:'AB12CDE',typeId:'t_1',make:'Fixture',model:'Example',variant:'Engine',fetchedAt:'2026-11-14T10:00:00Z'};
const result=(labels,index=1,mileage=51000,overrides={})=>serviceResult({vehicle,mileage,system:'ms_1',period:'mp_'+(index+1),schedule:labels[index],periods:labels.map((label,i)=>({id:'mp_'+(i+1),label})),parts:['Oil filter'],...overrides},{registration:vehicle.registration,mileage});
const interval=(data,mileage=data.mileage)=>haynesServiceInterval(data,vehicle.registration,mileage);
test('chosen Haynes service milestones are not recurring mileage values',()=>{
 for(const [step,months] of [[6000,6],[10000,12],[12500,12],[18000,12],[21000,24]]){
  const labels=[1,2,3,4,5].map(i=>`${(step*i).toLocaleString('en-GB')} miles/${months*i} months`);
  assert.equal(interval(result(labels,2,step*3-300)),step);
  assert.equal(interval(result(labels,2,step*3)),step);
 }
 assert.equal(interval(result(['18,000 miles/12 months','36,000 miles/24 months','54,000 miles/36 months'],1,37000)),18000);
});
test('an explicitly recurring mileage is usable without interpreting it as an absolute odometer',()=>{
 assert.equal(interval(result(['Every 18,000 miles / 12 months'],0)),18000);
 assert.equal(interval(result(['Every 9,000 miles'],0)),9000);
});
test('a selected milestone exactly completed at its odometer has the next explicit mileage even if spacing changes',()=>{
 assert.equal(interval(result(['12,000 miles/12 months','36,000 miles/24 months','48,000 miles/36 months'],0,12000)),24000);
 assert.equal(interval(result(['12,000 miles/12 months','36,000 miles/24 months','48,000 miles/36 months'],1,35000)),null);
});
test('no guessed interval from a single cumulative milestone, partial, conditional or ambiguous menu',()=>{
 for(const labels of [['60,000 miles/48 months'],['60,000 miles/48 months','90,000 miles/72 months'],['Oil service'],['Up to 18,000 miles/24 months'],['Every 18,000 km/12 months'],['Every 18,000 miles (severe use)'],['Every 18,000 miles','Every 12,000 miles'],['12,000 miles/12 months','24,000 miles/12 months','36,000 miles/24 months'],['12,000 miles/12 months','12,000 miles/24 months','24,000 miles/36 months'],['0 miles'],['Every 100,001 miles']])assert.equal(interval(result(labels,0)),null,JSON.stringify(labels));
});
test('schedule must be exact source, selected system, vehicle, visit mileage and period',()=>{
 const good=result(['10,000 miles/12 months','20,000 miles/24 months','30,000 miles/36 months']);
 for(const patch of [{source:'GSF'},{vehicle:{...good.vehicle,registration:'XY99ZZZ'}},{vehicle:{...good.vehicle,typeId:''}},{vehicle:{...good.vehicle,source:'Unknown'}},{mileage:50000},{system:''},{period:'mp_999'},{schedule:'30,000 miles/36 months'},{fetchedAt:'bad'},{parts:[]},{periods:[...good.periods,{...good.periods[0]}]}])assert.equal(haynesServiceInterval({...good,...patch},vehicle.registration,51000),null,JSON.stringify(patch));
 assert.equal(interval(good,52000),null);
});

test('real Haynes menu format includes unrelated inspection offers and OEM references',()=>{
 const inspectionOffers=['Special offer: Pre-checks before periodical inspection','Special offer: Summer holiday inspection','Special offer: Winter inspection'];
 for(const [step,months,count] of [[18000,12,13],[12500,12,20],[10000,12,26],[24000,24,10]]){
  const rows=Array.from({length:count},(_,i)=>`${((i+1)*step).toLocaleString('en-GB')} miles/${(i+1)*months} months`);
  const selected=rows[1];
  const data=result([...rows,...inspectionOffers],1,step*2-500,{schedule:selected+' (OE: 01 04 00 06)'});
  assert.equal(interval(data),step);
  assert.equal(interval(result([...rows,...inspectionOffers],count,step*2-500)),null);
  assert.equal(interval(result([...rows,'Unspecified variable service'],1,step*2-500)),null);
 }
});

test('captured menu rejects unproven paths, stale choices, wrong country and ambiguous menus',async()=>{
 const {readFileSync}=await import('node:fs');
 const {confirmedHaynesMenuInterval,haynesMenuInterval,savedHaynesMenuInterval}=await import('../../lib/haynes-service-interval.js');
 const rows=JSON.parse(readFileSync('tests/fixtures/haynes/uk-9000-mile-guided-menu.json','utf8')),terminal=rows[3];
 const read=async r=>({status:'MATCHED',result:rows[r.menuChoices.length].result});
 const evidence=await confirmedHaynesMenuInterval(terminal.result,terminal.request,read);assert.equal(evidence.interval,9000);
 assert.equal(savedHaynesMenuInterval(evidence,'AB12CDE',15000),9000);
 const tamper=async(i,patch)=>confirmedHaynesMenuInterval(terminal.result,terminal.request,async r=>({status:'MATCHED',result:{...rows[r.menuChoices.length].result,...(r.menuChoices.length===i?patch:{})}}));
 assert.equal(await tamper(1,{resetFrom:0}),null);assert.equal(await tamper(0,{source:'unknown'}),null);
 assert.equal(await tamper(2,{vehicle:{...rows[2].result.vehicle,typeId:'t_2'}}),null);
 assert.equal(await tamper(2,{menu:{...rows[2].result.menu,options:rows[2].result.menu.options.map(o=>o.id===terminal.request.menuChoices[2].option?{...o,label:'Belgium'}:o)}}),null);
 assert.equal(await confirmedHaynesMenuInterval(terminal.result,terminal.request,async()=>undefined),null);
 assert.equal(haynesMenuInterval({...terminal.result.menu,options:terminal.result.menu.options.slice(3,5)}),null);
 assert.equal(haynesMenuInterval({...terminal.result.menu,options:[...terminal.result.menu.options,{id:'ho_'+'9'.repeat(24),label:'Flexible oil service'}]}),null);
 assert.equal(haynesMenuInterval({...terminal.result.menu,options:terminal.result.menu.options.map((o,i)=>i===4?{...o,label:'18,000 miles/18 months'}:o)}),null);
});
