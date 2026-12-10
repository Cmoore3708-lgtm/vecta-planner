import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const match = html.match(/window\.fleetPlanCompletedForCurrentCycle=function\(p\)\{[\s\S]*?\n  \};/);
assert.ok(match, 'final runtime completion rule exists');

function evaluate(done, due = '2026-10-01') {
  const job = done && { registration: 'BSKAIZEN', job_type: 'On-Site Service', status: 'completed', completed_at: `${done}T14:28:00Z` };
  const context = {
    window: {}, fleetVehicles: [{ id: 'bs', registration: 'BSKAIZEN' }],
    fleetDate: p => p.currentDueDate,
    fleetMaintenanceCategory: () => 'service',
    fleetCompletedJobForPlanCycle: () => job,
    completedJobDateForFleet: j => j.completed_at.slice(0, 10),
    fleetAddMonthsFromDue: (date, months) => `${Number(date.slice(0, 4)) + months / 12}${date.slice(4)}`,
  };
  const helper = html.match(/function fleetServiceCompletionMatchesCycle\(completed,due\)\{[\s\S]*?\n\}/);
  assert.ok(helper);
  vm.runInNewContext(helper[0]+';'+match[0], context);
  return context.window.fleetPlanCompletedForCurrentCycle({ vehicleId: 'bs', type: 'Internal Service', manualDueDate: true, currentDueDate: due });
}

test('today’s completed On-Site Service clears its manually entered October due cycle', () => {
  assert.equal(evaluate('2026-09-24'), true);
});

test('an older service or absent completion leaves the next due cycle visible', () => {
  assert.equal(evaluate('2025-09-24'), false);
  assert.equal(evaluate(null), false);
});

test('completing an internal On-Site Service advances its Fleet plan by 12 months', () => {
  const source = html.match(/function syncFleetServiceScheduleFromJob\(j\)\{[\s\S]*?\n\}/);
  assert.ok(source);
  const vehicle = { id: 'bs', registration: 'BSKAIZEN', fleetGroup: 'Nissan Internal' };
  const plan = { id: 'bs-plan', vehicleId: 'bs', type: 'Internal Service', status: 'Active', currentDueDate: '2026-10-01', manualDueDate: true };
  const context = {
    fleetPlans: [plan], fleetCompletions: [],
    completedJobCanUpdateFleet: () => true, isSixMonthSafetyCheck: () => false,
    isOnSiteService: () => true, fleetVehicleForRegistration: () => vehicle,
    fleetIsMaintenanceRemoved: () => false, completedJobDateForFleet: () => '2026-09-24',
    currentServiceTypeForJob: () => 'Service', fleetDate: p => p.currentDueDate,
    fleetPlannerJobCategories: () => ({ service: true }),
    fleetMaintenanceCategory: () => 'service',
    fleetAddMonthsFromDue: () => '2027-09-24',
    serviceSheetDate: x => x, saveFleet: () => {},
  };
  vm.runInNewContext(source[0], context);
  const record = context.syncFleetServiceScheduleFromJob({ id: 'bs-job', registration: 'BSKAIZEN', job_type: 'On-Site Service', status: 'completed' });
  assert.ok(record);
  assert.equal(plan.currentDueDate, '2027-09-24');
  assert.equal(plan.manualDueDate, false);
  assert.equal(record.completedDate, '2026-09-24');
});

test('job-card service for a replacement starts a new cycle only after cloud confirmation', () => {
  const saveBlock=html.slice(html.indexOf('var savedResult=await syncSavedJobBundleInBackground'),html.indexOf("if(acceptingWebsiteRequest&&savedResult==='queued')"));
  const gate=saveBlock.match(/if\(savedResult===true&&j.status==='completed'\)syncFleetMaintenanceFromJob\(j\);/);
  assert.ok(gate,'Fleet runs only after server confirmation');
  const stage=html.slice(html.indexOf('ensureContractorSavedFromJob(j);\n    invalidateFinanceDashboardCache()'),html.indexOf('var savedResult=await syncSavedJobBundleInBackground'));
  assert.ok(stage.includes('saveLocal()'));
  assert.doesNotMatch(stage,/syncFleetMaintenanceFromJob/);
  const vh={id:'test-fleet',fleetGroup:'Nissan Internal'};
  const plan={id:'test-plan',vehicleId:vh.id,type:'Internal Service',status:'Active',currentDueDate:'2027-11-04'};
  const job={id:'visit',registration:'TEST',status:'completed',job_type:'On-Site Service',booking_date:'2026-12-08',completed_at:'2026-12-10T14:01:00Z'};
  const ctx={j:job,fleetPlans:[plan],fleetCompletions:[],savedResult:'queued',
    isSixMonthSafetyCheck:()=>false,isOnSiteService:()=>true,fleetPlannerJobCategories:()=>({service:true}),
    fleetVehicleForRegistration:()=>vh,fleetIsMaintenanceRemoved:()=>false,fleetDate:p=>p.currentDueDate,
    fleetMaintenanceCategory:()=> 'service',serviceSheetDate:x=>x,saveFleet(){}};
  for(const name of ['completedJobDateForFleet','completedJobCanUpdateFleet','fleetAddMonthsFromDue','syncFleetServiceScheduleFromJob']){
    const fn=html.match(new RegExp('function '+name+'\\(.*?\\)\\{[^\\n]*(?:\\n[\\s\\S]*?\\n\\})'));
    assert.ok(fn,name); vm.runInNewContext(fn[0],ctx);
  }
  ctx.syncFleetMaintenanceFromJob=ctx.syncFleetServiceScheduleFromJob;
  for(const failed of ['queued',false]){
    ctx.savedResult=failed;vm.runInNewContext(gate[0],ctx);
    assert.equal(plan.currentDueDate,'2027-11-04');
    assert.equal(ctx.fleetCompletions.length,0);
  }
  ctx.savedResult=true;vm.runInNewContext(gate[0],ctx);
  assert.equal(plan.currentDueDate,'2027-12-10');
  assert.equal(ctx.fleetCompletions[0].completedDate,'2026-12-10');
});
