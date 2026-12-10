import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync('index.html', 'utf8');

test('service-sheet date edits update the canonical Fleet service plan', () => {
  const start = html.indexOf('async function syncServiceSheetDueDateToFleet');
  const end = html.indexOf('async function saveServiceSheet', start);
  assert.ok(start > -1 && end > start, 'Fleet date synchroniser must exist before service-sheet save');
  const implementation = html.slice(start, end);
  assert.match(implementation, /data-due-field="service"/);
  assert.match(implementation, /fleetVehicleForRegistration\(reg\)/);
  assert.match(implementation, /fleetPlanMatching\(vehicle\.id,'service'\)/);
  assert.match(implementation, /plan\.currentDueDate=next/);
  assert.match(implementation, /plan\.manualDueDate=true/);
});

test('whole-Fleet cloud saves are serialised so an older snapshot cannot win', () => {
  assert.match(html, /fleetCloudPersistQueue=Promise\.resolve\(\)/);
  assert.match(html, /fleetCloudPersistQueue\.catch\(function\(\)\{return false\}\)\.then\(async function\(\)/);
  assert.match(html, /fleetCloudQueuedSignatures\[sig\]/);
  assert.match(html, /function saveFleet\(options\)[\s\S]*?return persistFleetCloudSnapshot\(options\)/);
});

test('a manually saved Fleet service date wins when paperwork is rebuilt', () => {
  const start = html.indexOf('function serviceSheetDueData(j,kind)');
  const end = html.indexOf('function serviceSheetDateInput', start);
  const implementation = html.slice(start, end);
  assert.match(implementation, /servicePlan\.manualDueDate===true&&savedFleetNext/);
  assert.match(implementation, /\?savedFleetNext:\(calculatedNext\|\|savedFleetNext\)/);
});

test('startup hydrates the Fleet snapshot before imports can save stale local dates', () => {
  const dashboard = html.indexOf('await vectaPrimeAuthoritativeDashboard();');
  const fleetPull = html.indexOf('await pullFleetCloudState(fleetRows);', dashboard);
  const contractorImport = html.indexOf('importContractor2026Spreadsheet();', dashboard);
  assert.ok(dashboard >= 0 && fleetPull > dashboard, 'Fleet snapshot must be applied after the authoritative dashboard pull');
  assert.ok(contractorImport > fleetPull, 'Fleet cloud pull must finish before the first startup contractor import');
});


test('a service-sheet date is passed once to the existing Fleet writer and rejection is observable', async () => {
  const start = html.indexOf('async function syncServiceSheetDueDateToFleet');
  const end = html.indexOf('function showServiceSheetFleetWarning',start);
  const plan={currentDueDate:'2027-07-01'},writes=[];
  const ctx=vm.createContext({
    fleetVehicleForRegistration:reg=>reg==='QA12XYZ'?{id:'test-vehicle'}:null,
    fleetPlanMatching:(id,kind)=>id==='test-vehicle'&&kind==='service'?plan:null,
    saveFleet:async options=>{writes.push(['save',options.quiet]);return true;},
    persistFleetCloudSnapshot:async options=>{writes.push(['persist',options.quiet]);return false;},
  });
  vm.runInContext(html.slice(start,end),ctx);
  const sheet={querySelector:()=>({value:'2027-12-10'})};
  assert.equal(await ctx.syncServiceSheetDueDateToFleet(sheet,'OTHER'),true);
  assert.equal(writes.length,0);
  assert.equal(await ctx.syncServiceSheetDueDateToFleet(sheet,'QA12XYZ'),true);
  assert.equal(plan.currentDueDate,'2027-12-10');
  assert.equal(plan.manualDueDate,true);
  assert.equal(plan.targetMonth,12);
  await assert.rejects(ctx.syncServiceSheetDueDateToFleet(sheet,'QA12XYZ'),/did not confirm/);
  assert.deepEqual(writes,[['save',true],['persist',true]]);
});

test('an early internal service sheet projects twelve months and leaves the plan alone until completion',async()=>{
  const plan={currentDueDate:'2027-04-01',type:'Internal Service'},vehicle={id:'internal-car'};
  const job={registration:'TEST',booking_date:'2026-12-10',job_type:'On-Site Service'};
  const context={app:{vehicles:[]},normalisePaperworkKind:k=>k,normReg:v=>v,
    fleetVehicleForRegistration:()=>vehicle,fleetPlanMatching:(_,kind)=>kind==='service'?plan:null,
    jobVehicleDueData:()=>({}),paperworkTitle:()=> 'On-Site Service',fleetDate:p=>p.currentDueDate,
    isOnSiteService:()=>true,isSixMonthSafetyCheck:()=>false};
  for(const name of ['fleetAddMonthsFromDue','serviceSheetDueData']){
    vm.runInNewContext(html.split('\n').find(line=>line.startsWith('function '+name+'(')),context);
  }
  const date=context.serviceSheetDueData(job,'internal').nextServiceDue;
  assert.equal(date,'2027-12-10');
  vm.runInNewContext(html.slice(html.indexOf('async function syncServiceSheetDueDateToFleet'),html.indexOf('function showServiceSheetFleetWarning')),context);
  assert.equal(await context.syncServiceSheetDueDateToFleet({getAttribute:()=>'internal',querySelector:()=>({value:date,dataset:{}})},'TEST'),true);
  assert.equal(plan.currentDueDate,'2027-04-01');
});
