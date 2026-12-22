import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {paymentCompletionStamp} from '../../lib/paid-job-completion.js';

const index=fs.readFileSync('index.html','utf8');
const external=fs.readFileSync('public/js/vecta-invoice-save.js','utf8');
const iso='2026-12-22T15:30:00.000Z';
const base={id:'job',registration:'QA12ABC',status:'completed',archived:true,booking_date:'2026-12-22',completed_at:iso,customer_note:'[[VECTA_PAID_COMPLETION:'+iso+']]\n[[VECTA_PAID_PAPERWORK:pending]]',updated_at:iso};
const record={job_id:'job',registration:'QA12ABC',mileage:'101',updated_at:'2026-12-23T10:00:00Z',service_date:'2026-12-21',sheet_type:'service'};
function api(){
 const root={};new Function('window','AbortSignal',external)(root,{timeout:()=>({})});return root;
}
function block(fn,next){
 const start=index.indexOf('function '+fn+'('),end=index.indexOf('function '+next+'(',start+1);
 assert.ok(start>=0&&end>start,fn);
 return index.slice(start,end);
}
test('paid manager closes planner without minting maintenance evidence or changing notification stamp',async()=>{
 const root=api(),job={...base,status:'in_progress',archived:false,completed_at:null,customer_note:'',updated_at:iso};
 const paid={id:'invoice',job_id:job.id,registration:job.registration,payment_method:'card',status:'paid',total:140,lines:[{invoice_paid_date:'2026-12-22'}],updated_at:iso};
 const previous={...paid,payment_method:'',status:'saved',lines:[{}]},client={from(table){return {select(){return this},eq(){return this},limit(){return this},single(){return this},abortSignal(){return Promise.resolve({data:table==='jobs'?job:[paid]})}}}};
 let next;
 assert.equal(await root.VectaInvoiceSave.completePaid(previous,paid,{client,eligible:()=>true,paperwork:()=>false,complete:(_,row)=>{next=row;return true},notify:message=>assert.fail(message),now:()=>new Date(iso)}),true);
 assert.equal(next.archived,true);
 assert.equal(next.status,'completed');
 assert.equal(root.VectaInvoiceSave.paidPending(next),true);
 assert.equal(paymentCompletionStamp(next),Date.parse(iso));
 assert.match(next.customer_note,/\[\[VECTA_PAID_COMPLETION:2026-12-22T15:30:00\.000Z\]\]/);
 assert.equal(next.mot_completed,undefined);
});

test('persisted pending marker protects immediate sync, DPF/safety, reconciliation and independent service sheet history without an updated helper',()=>{
 const sources=block('completedJobDateForFleet','completedJobCanUpdateFleet')+block('completedJobCanUpdateFleet','isActualCompletedMotJob')+block('fleetLatestCompletedEvidenceDate','fleetCompletedJobForPlanCycle')+block('syncFleetMaintenanceFromJob','reconcileFleetMaintenanceFromCompletedJobs')+block('reconcileFleetMaintenanceFromCompletedJobs','reconcileLatestCompletedServiceAuthority')+block('reconcileLatestCompletedServiceAuthority','reconcileServicePlansFromAllEvidence');
 const calls=[],job={...base},app={jobs:[job],serviceRecords:[{...record,saved_at:'2026-12-23'}]},fleetVehicles=[{id:'V',registration:job.registration}],fleetCompletions=[];
 const setup=new Function('window','app','fleetVehicles','fleetPlans','fleetCompletions','todayIso','normReg','fleetPlannerJobCategories','isSixMonthSafetyCheck','serviceRecordKind','serviceRecordJobId','fleetMaintenanceCategory','fleetVehicleForRegistration','fleetPlanMatching','fleetDate','fleetAddMonthsFromDue','syncFleetServiceScheduleFromJob','syncFleetDpfScheduleFromJob','saveFleet','isActualCompletedMotJob','isOnSiteService',sources+'return {completedJobCanUpdateFleet,fleetLatestCompletedEvidenceDate,completedJobDateForFleet,syncFleetMaintenanceFromJob,reconcileFleetMaintenanceFromCompletedJobs,reconcileLatestCompletedServiceAuthority};');
 const fn=setup({v212RecordFleetSafetyCompletion:()=>{calls.push('safety');return true}},app,fleetVehicles,[],fleetCompletions,()=> '2026-12-23',s=>s,()=>({service:true,dpf:true,safety:true}),()=>false,r=>r.sheet_type,r=>r.job_id,s=>s,()=>fleetVehicles[0],()=>null,()=>'',()=> '2027-12-22',()=>{calls.push('service');return true},()=>{calls.push('dpf');return true},()=>calls.push('save'),()=>false,()=>false);
 assert.equal(fn.completedJobCanUpdateFleet(job),false);
 assert.equal(fn.fleetLatestCompletedEvidenceDate(fleetVehicles[0],'service'),'');
 assert.equal(fn.syncFleetMaintenanceFromJob(job),false);
 assert.equal(fn.reconcileFleetMaintenanceFromCompletedJobs(),0);
 assert.equal(fn.reconcileLatestCompletedServiceAuthority(),0);
 assert.deepEqual(calls,[]);
 // Verified paperwork date, not the invoice payment timestamp or later document save date.
 job.customer_note=job.customer_note.replace('VECTA_PAID_PAPERWORK:pending','VECTA_PAID_PAPERWORK:verified:2026-12-21');
 assert.equal(fn.completedJobCanUpdateFleet(job),true);
 assert.equal(fn.completedJobDateForFleet(job),'2026-12-21');
 assert.equal(fn.fleetLatestCompletedEvidenceDate(fleetVehicles[0],'service'),'2026-12-21');
 assert.equal(fn.syncFleetMaintenanceFromJob(job),true);
 assert.deepEqual(calls,['dpf','service','safety','save']);
 calls.length=0;
 job.customer_note='';
 assert.equal(fn.syncFleetMaintenanceFromJob(job),true);
 assert.deepEqual(calls,['dpf','service','safety','save']);
});

test('later paperwork release is scoped to the actual visit, correct kind, valid date and verified complete checks',async()=>{
 const root=api(),verifyPaid=root.VectaInvoiceSave.verifyPaidPaperwork;
 for(const [name,item,kind,verified] of [
  ['wrong job',{...record,job_id:'other'},true,true],
  ['wrong reg',{...record,registration:'WRONG'},true,true],
  ['wrong sheet',record,false,true],
  ['no date',{...record,service_date:''},true,true],
  ['future date',{...record,service_date:'2027-01-01'},true,true],
  ['invalid date',{...record,service_date:'2026-02-30'},true,true],
  ['incomplete form',record,true,false],
 ])assert.equal(await verifyPaid(base,item,{today:'2026-12-23',matchingKind:kind,verify:()=>verified}),'',name);
 assert.equal(await verifyPaid(base,record,{today:'2026-12-23',matchingKind:true,verify:()=>true}),'2026-12-21');
 assert.equal(await verifyPaid({...base,customer_note:''},record,{today:'2026-12-23',matchingKind:true,verify:()=>true}),'');
});

test('actual later job-sheet sync releases only after confirmed exact job write; no offline queue, no accidental due writes before verification',async()=>{
 const root=api(),app={jobs:[{...base}]};
 let calls=0,allowed=false,failCAS=false;
 const source=block('syncServiceSheetMileageToJob','saveServiceSheet').replace(/\nasync $/,'');
 const setup=new Function('window','app','remoteClient','navigator','normaliseCurrentJobMileage','normReg','noteWithCurrentJobMileage','todayIso','serviceRecordKind','paperworkKindForJob','paperworkAllowsStatus','financeIsRecognisedJob','upsertRemote','saveLocal','syncFleetMaintenanceFromJob','currentJobMileageRequired','isSixMonthSafetyCheck','jobTypeValues','return (async '+source+');');
 const mock=window=>setup(window,app,{}, {onLine:true},v=>v,s=>s,(s,m)=>s,()=> '2026-12-23',r=>r.sheet_type,()=> 'service',(j,status,prev,automatic)=>{
  assert.equal(prev,'booked');assert.equal(automatic,true);return allowed;
 },()=>true,async(t,u,o)=>{
  if(allowed&&window.VectaInvoiceSave){assert.equal(o.confirmJobSave,true);assert.equal(o.skipQueue,true)}
  return [failCAS?{...u,customer_note:base.customer_note}:u];
 },()=>{},()=>{calls++},()=>true,()=>false,()=>['Full Service']);
 const fn=mock(root);
 assert.equal(await fn(record),false);
 assert.equal(calls,0);assert.equal(root.VectaInvoiceSave.paidPending(app.jobs[0]),true);
 allowed=true;failCAS=true;
 await assert.rejects(fn(record),/paperwork completion was not confirmed/);
 assert.equal(calls,0);assert.equal(root.VectaInvoiceSave.paidPending(app.jobs[0]),true);
 failCAS=false;
 assert.equal(await mock({})(record),false);
 assert.equal(calls,0);assert.equal(root.VectaInvoiceSave.paidPending(app.jobs[0]),true);
 assert.equal(await fn(record),false);
 assert.equal(calls,1);assert.equal(root.VectaInvoiceSave.paidPaperworkDate(app.jobs[0]),record.service_date);
 assert.equal(app.jobs[0].completed_at,iso);
 assert.equal(paymentCompletionStamp(app.jobs[0]),Date.parse(iso));
 assert.match(index,/if\(!record\.job_id\|\|syncDue===true\)syncServiceSheetDueDateToFleet/);
});
