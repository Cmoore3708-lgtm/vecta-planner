import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const source=html.slice(html.indexOf('function fleetWithRenderCache('),html.indexOf('function fleetHtml()',html.indexOf('function fleetWithRenderCache(')));
function setup(){
 const calls={plans:0,bookings:0,evidence:0},fleetPlans=[{vehicleId:'1'},{vehicleId:'2'}],jobs=[{registration:'AB12 CDE'},{registration:'CD34 EFG'}];
 const ctx={Map,JSON,fleetPlans,fleetCompletions:[],app:{jobs},normReg:r=>String(r).replace(/\s/g,'').toUpperCase(),
 fleetVehiclePlans:(id,candidates)=>{calls.plans++;assert.deepEqual(Array.from(candidates),fleetPlans.filter(p=>p.vehicleId===id));return candidates},
 fleetPlannerJobsForVehicle:(reg,candidates)=>{calls.bookings++;assert.deepEqual(Array.from(candidates),jobs.filter(j=>ctx.normReg(j.registration)===ctx.normReg(reg)));return candidates},
 fleetLatestCompletedEvidenceDate:()=>{calls.evidence++;return '2026-10-13'},fleetCompletedJobForPlanCycle:()=>null,window:{}};
 const originals=[ctx.fleetVehiclePlans,ctx.fleetPlannerJobsForVehicle,ctx.fleetLatestCompletedEvidenceDate];vm.createContext(ctx);vm.runInContext(fs.readFileSync("public/js/vecta-fleet-rules.js","utf8"),ctx);vm.runInContext(source,ctx);return {ctx,calls,originals};
}
test('Fleet indexes plans and jobs and reuses reads only within the current render',()=>{
 const {ctx,calls,originals}=setup();const build=()=>{for(let i=0;i<20;i++){ctx.fleetVehiclePlans('1');ctx.fleetPlannerJobsForVehicle('AB12CDE');ctx.fleetLatestCompletedEvidenceDate({id:'1'},'service')}return 'rendered'};
 assert.equal(ctx.fleetWithRenderCache(build),'rendered');assert.deepEqual(calls,{plans:1,bookings:1,evidence:1});
 ctx.fleetPlans.push({vehicleId:'1'});ctx.app.jobs.push({registration:'AB12CDE'});ctx.fleetWithRenderCache(build);assert.deepEqual(calls,{plans:2,bookings:2,evidence:2});
 assert.deepEqual([ctx.fleetVehiclePlans,ctx.fleetPlannerJobsForVehicle,ctx.fleetLatestCompletedEvidenceDate],originals);
});
test('Fleet restores live readers even when rendering throws',()=>{
 const {ctx,originals}=setup();assert.throws(()=>ctx.fleetWithRenderCache(()=>{throw Error('render failed')}),/render failed/);
 assert.deepEqual([ctx.fleetVehiclePlans,ctx.fleetPlannerJobsForVehicle,ctx.fleetLatestCompletedEvidenceDate],originals);
});

test('Fleet cycle-completion reader checks indexed candidates without changing completion decisions',()=>{
 const {ctx}=setup();
 const source=html.slice(html.indexOf('function fleetCompletedJobForPlanCycle('),html.indexOf('\nfunction ',html.indexOf('function fleetCompletedJobForPlanCycle(')+1));
 const a={registration:'AB12CDE',kind:'service',date:'2026-10-01'},b={registration:'AB12CDE',kind:'safety',date:'2026-10-07'},c={registration:'CD34EFG',kind:'service',date:'2026-10-25'};
 ctx.fleetVehicles=[{id:'1',registration:'AB12CDE'}];ctx.app.jobs=[a,b,c];
 Object.assign(ctx,{fleetMaintenanceCategory:p=>p,fleetDate:p=>p.due||'',todayIso:()=> '2026-12-16',completedJobCanUpdateFleet:()=>true,completedJobDateForFleet:j=>j.date,fleetPlannerJobCategories:j=>({[j.kind]:true}),isSixMonthSafetyCheck:j=>j.kind==='safety',fleetServiceCompletionMatchesCycle:()=>true});
 vm.runInContext(source,ctx);
 const plan={vehicleId:'1',type:'service',due:'2026-11-01'};
 const reader=ctx.fleetCompletedJobForPlanCycle;
 assert.equal(reader(plan),a);
 assert.equal(ctx.fleetWithRenderCache(()=>reader(plan)),a);
 assert.equal(reader.jobs,undefined);
 const next={...a,date:'2026-10-27'};
 ctx.app.jobs.push(next);
 assert.equal(ctx.fleetWithRenderCache(()=>reader(plan)),next);
 assert.equal(reader(plan),next);
});
