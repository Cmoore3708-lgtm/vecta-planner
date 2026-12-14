import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const rulesSource=fs.readFileSync('public/js/vecta-planner-rules.js','utf8');
const pickupSource=fs.readFileSync('public/js/vecta-pickup-deadline.js','utf8');
const newRules=(extra={})=>{
 const root=vm.createContext({...extra});vm.runInContext(pickupSource+'\n'+rulesSource,root);
 root.VectaPlannerRules.bindWorkshop({...extra,state:()=>root.app,fleetIncomeCustomerForJob:job=>root.fleetIncomeCustomerForJob?.(job)});
 return root;
};
const row=(id,start,duration=60,opts={})=>({id,start,duration,...opts});
const visible=val=>JSON.parse(JSON.stringify(val));
test('parse a clear pickup time; no assumption for shifts, ranges, or merely preferred arrival',()=>{
 const rules=newRules().VectaPlannerRules;
 for(const [raw,expected] of [['14:30',870],['3pm',900],['by 2:30 p.m.',870],['Need the car back by 13:15 please.',795],['noon',720],['Pickup: 11:45',705]]){
  assert.equal(rules.pickupMinutes(raw),expected,raw);
 }
 for(const raw of ['after 3pm','by end of my shift','3','between 2pm and 4pm','13:00 tomorrow','25:00','2:78 pm','by 12pm; coming in at 9am','']){
  assert.equal(rules.pickupMinutes(raw),null,raw);
 }
});
test('use an open slot before committing any reordering',()=>{
 const {VectaPlannerRules:r}=newRules();
 const rows=[row('fixed',480,60,{pinned:true}),row('routine',570,45)];
 assert.deepEqual(visible(r.reservePickup({earliest:480,limit:690,duration:30,rows})),{start:540,shifts:[]});
 assert.equal(rows[1].start,570);
});
test('can move a routine job later, but cannot move time off, fixed work or miss another pickup',()=>{
 const {VectaPlannerRules:r}=newRules();
 const rows=[row('fixed',480,60,{pinned:true}),row('routine',540,60),row('pickup',600,30,{deadline:690})];
 const off=(start,duration)=>start<660&&start+duration>630;
 assert.deepEqual(visible(r.reservePickup({earliest:480,limit:600,duration:60,rows})),{start:540,shifts:[{id:'routine',start:600},{id:'pickup',start:660}]});
 assert.equal(r.reservePickup({earliest:480,limit:600,duration:60,rows,conflict:off}),null);
 assert.equal(r.reservePickup({earliest:480,limit:600,duration:60,rows:[...rows.slice(0,2),row('pickup',600,30,{deadline:660})],conflict:off}),null);
});
test('review chooses same-day lane from arrival, reserves a handover buffer and commits shifts only after success',()=>{
 const day='2026-12-09',candidate={id:'new',registration:'TEST101',booking_date:day,technician:'Alfie',estimated_hours:1,drop_time:'12:00',status:'booked',completion_deadline:'by 11:15'};
 const held={id:'hold',booking_date:day,technician:'Alfie',estimated_hours:1,drop_time:'08:00',status:'provisional'};
 const routine={id:'plain',booking_date:day,technician:'Alfie',estimated_hours:2,drop_time:'09:00',status:'booked',customer_account:'Staff',updated_at:'old'};
 const app={jobs:[held,routine],websiteRequests:[{job_id:'new',confirmed_time:'10:00',completion_deadline:'by 11:15'}]};
 const trace=[];
 const root=newRules({app,plannerLaneActiveJobs:()=>app.jobs,todayIso:()=> '2026-12-08',timeFromMinutes:n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'),confirm:()=>true,alert:v=>trace.push(v),saveLocal:()=>trace.push('local'),persistPlannerJobsInBackground:()=>trace.push('persist'),showPlannerAvailabilityNotice:v=>trace.push(v)});
 const plan=root.VectaPlannerRules.pickupReview(candidate,true);
 assert.equal(candidate.drop_time,'10:00');assert.equal(routine.drop_time,'09:00');assert.equal(held.drop_time,'08:00');
 // The reconciled allocation takes precedence over a stale Staff label.
 root.fleetIncomeCustomerForJob=()=> 'NMUK';
 assert.equal(root.VectaPlannerRules.pickupReview({...candidate},true),false);
 assert.match(trace.pop(),/no safe slot/);
 delete root.fleetIncomeCustomerForJob;
 // A concurrent edit does not move any other job on the old plan.
 routine.updated_at='newer';root.VectaPlannerRules.pickupCommit(plan);
 assert.match(trace[0],/Another job changed/);assert.equal(routine.drop_time,'09:00');
 routine.updated_at='old';root.VectaPlannerRules.pickupCommit(plan);
 assert.equal(routine.drop_time,'11:00');assert.deepEqual(trace.slice(1),['local','persist']);
});
test('an impossible request is flagged, a later explicit move is rejected, and ambiguous input is never guessed',()=>{
 let text=[];
 const job={id:'today',registration:'TEST202',booking_date:'2026-12-09',technician:'Alfie',estimated_hours:2,drop_time:'08:00',status:'booked',completion_deadline:'10:30'};
 const root=newRules({app:{jobs:[job]},plannerLaneActiveJobs:()=>[],todayIso:()=> '2026-12-08',timeFromMinutes:n=>String(Math.floor(n/60))+':'+String(n%60),confirm:v=>{text.push(v);return false;},alert:v=>text.push(v),hasMotJobType:()=>true,motTimeFromJob:()=> '10:00'});
 assert.equal(root.VectaPlannerRules.pickupReview({...job},true),false);
 assert.match(text.pop(),/no safe slot/);
 assert.throws(()=>root.VectaPlannerRules.checkPickupMovement([{...job,drop_time:'10:00',estimated_hours:3}]),/would miss/);
 assert.equal(root.VectaPlannerRules.pickupReview({...job,completion_deadline:'end of shift'},true),false);
 assert.match(text.pop(),/does not give one clear clock time/);
});

test('dashboard cards show just Collection and the time from the same booking',()=>{
 const job={id:'case-1',registration:'AA12AAA',technician:'Alfie',source:'website booking',
  customer_note:'Completion deadline: 14:00 || unrelated note',drop_time:'08:00'};
 const earlier={job_id:'not-this-job',registration:job.registration,completion_deadline:'16:00'};
 const request={job_id:job.id,completion_deadline:'Before end of shift 3:18'};
 const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 const ctx=newRules({app:{websiteRequests:[earlier,request]},esc:escape,mobileMotAppointmentHtml:()=>'',jobTypeLabels:()=>[],
  dashboardJobTitle:()=> 'Replace brake pads',plannerTechnicianLane:x=>x,isWebsiteBookingJob:()=>true,jobTypeInlineStyle:()=>'',plannerPlate:()=>'',listPlate:()=>'',mobileJobCategoryLabel:()=>'',plannerVehicleLabel:()=>'',carryOverBadgeHtml:()=>'',partsStatusDot:()=>'',mechanicWorkView:()=>({board:'Replace brake pads',labels:[]})});
 ctx.window=ctx;
 const html=fs.readFileSync('index.html','utf8');
 for(const name of ['mobileJobCardHtml','mechanicJobCardHtml']){
  const start=html.indexOf('function '+name+'(');
  vm.runInContext(html.slice(start,html.indexOf('\n}',start)+2),ctx);
  assert.match(ctx[name](job),/title="Before end of shift 3:18">Collection 3:18<\/span>/);
  assert.doesNotMatch(ctx[name](job),/14:00|16:00|08:00/);
 }
 assert.match(ctx.VectaPickupDeadline.dashboardBadgeHtml(job,[earlier],escape),/14:00/);
 assert.equal(ctx.VectaPickupDeadline.dashboardBadgeHtml(job,[{...request,completion_deadline:''}],escape),'');
 assert.equal(ctx.VectaPickupDeadline.dashboardBadgeHtml({...job,card_type:'mini_task'},[request],escape),'');
 assert.match(ctx.VectaPickupDeadline.dashboardBadgeHtml(job,[{...request,completion_deadline:'After <3pm>'}],escape),/After &lt;3pm&gt;/);
});

test('compact collection labels never pick a time from a range or change an ambiguous request',()=>{
 const badge=newRules().VectaPickupDeadline.dashboardBadgeHtml;
 const esc=s=>s.replaceAll('<','&lt;').replaceAll('>','&gt;');
 for(const [raw,label] of [
  ['Before end of shift 3:18','Collection 3:18'],['by 15:18','Collection 15:18'],
  ['by 3:18 pm','Collection 3:18 pm'],['by noon','Collection noon'],
  ['between 2pm and 4pm','Collection'],['after 3pm','Collection'],['end of shift','Collection'],
  ['25:00','Collection'],['13:00 tomorrow','Collection'],['by 15:00; coming in at 9am','Collection'],
  ['<tag title="x">','Collection']
 ]){
  const html=badge({completion_deadline:raw},[],esc);
  assert.equal(html.match(/>([^<]*)<\/span>/)[1],label,raw);
  assert.ok(!html.includes('<tag')&&!html.includes('title="x"'));
 }
});

test('private Workshop Pro booking handlers can review and commit a confirmed deadline without window globals',()=>{
 const html=fs.readFileSync('index.html','utf8');
 const binding=html.match(/^window\.VectaPlannerRules\.bindWorkshop\(.*\);$/m)?.[0];
 const laneHelper=html.match(/^function plannerLaneActiveJobs\(.*\}$/m)?.[0];
 assert.ok(binding&&laneHelper,'test uses the actual Workshop Pro adapter and lane filter');
 const review=html.match(/var pickup=window\.VectaPlannerRules[^;]+;/)?.[0];
 const commit=html.match(/if\(savedResult===true&&pickup\)window\.VectaPlannerRules\.pickupCommit\(pickup\);/)?.[0];
 assert.ok(review&&commit,'test uses the actual booking review and success handler');
 const workflow=vm.createContext({alert:()=>assert.fail('A safe booking should not be blocked'),confirm:()=>assert.fail('A clear pickup must not need manual review')});
 workflow.window=workflow;vm.runInContext(pickupSource+'\n'+rulesSource,workflow);
 vm.runInContext(`(function(){
  const day='2026-12-16', j={id:'new',booking_date:day,technician:'Alfie',status:'booked',estimated_hours:1,drop_time:'08:00'};
  const firm={id:'pinned',booking_date:day,technician:'Alfie',status:'booked',customer_account:'NMUK',estimated_hours:1,drop_time:'08:00'};
  const staff={id:'routine',booking_date:day,technician:'Alfie',status:'booked',customer_account:'Staff',estimated_hours:2,drop_time:'09:00'};
  const other={...staff,id:'other',technician:'Chris'};
  const app={jobs:[firm,staff,other,j],websiteRequests:[{job_id:'new',completion_deadline:'11:15',confirmed_time:'09:00'}]};
  const events=[];
  const plannerTechnicianLane=x=>x, isSoftDeletedJob=()=>false, jobCompletionEvidence=()=>false;
  const todayIso=()=> '2026-12-15', clockMinutes=x=>{const [h,m]=x.split(':').map(Number);return h*60+m;};
  const timeFromMinutes=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  const hasMotJobType=()=>false, motTimeFromJob=()=>'', websiteRequestIdFromJob=()=>'-',fleetIncomeCustomerForJob=()=>null;
  const showPlannerAvailabilityNotice=x=>events.push(x),saveLocal=()=>events.push('local');
  const persistPlannerJobsInBackground=rows=>events.push(rows.map(job=>job.id).join(','));
  ${binding}
  ${laneHelper}
  const firstWebsiteConfirmation=true,acceptingWebsiteRequest=true;
  ${review}
  const before=staff.drop_time,savedResult=true;
  ${commit}
  window.result={plan:!!pickup,booking:j.drop_time,before,staff:staff.drop_time,other:other.drop_time,events};
 })();`,workflow);
 assert.equal(workflow.plannerLaneActiveJobs,undefined);
 assert.equal(workflow.app,undefined);
 assert.deepEqual(visible(workflow.result),{plan:true,booking:'09:00',before:'09:00',staff:'10:00',other:'09:00',events:['local','routine']});
});
