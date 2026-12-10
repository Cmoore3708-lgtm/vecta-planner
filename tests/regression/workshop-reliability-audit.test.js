import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const source=readFileSync('index.html','utf8');
const sourceOf=name=>{
 const i=source.indexOf('function '+name+'(');
 return source.slice(i,source.indexOf('\n',i));
};

test('planner arrows, both date inputs and Today only display the chosen date',()=>{
 const {document}=parseHTML('<input id="currentDate"><input id="mobileDateInput"><button id="todayBtn"></button><button id="prevDay"></button><button id="nextDay"></button><button id="newJobTop"></button><button id="newTaskTop"></button><button id="newQuoteTop"></button>');
 const dates=[],ctx={document,selectedDate:new Date('2026-12-10T12:00:00'),plannerShowFullDay:true,bindPlannerGlobalSearch(){},installFinancialInvoiceNavigation(){},installNewJobAvailabilityCalendar(){}};
 ctx.selectedIso=()=>ctx.selectedDate.toISOString().slice(0,10);
 ctx.render=options=>{assert.equal(options.fromCloud,true,'browsing must not pack or write');dates.push(ctx.selectedIso());};
 vm.runInNewContext(sourceOf('bindTop'),ctx);
 ctx.bindTop();
 document.getElementById('nextDay').onclick();
 document.getElementById('prevDay').onclick();
 for(const [id,date] of [['currentDate','2026-12-30'],['mobileDateInput','2027-01-04']]){
   const field=document.getElementById(id);field.value=date;field.onchange();
 }
 document.getElementById('todayBtn').onclick();
 assert.deepEqual(dates.slice(0,-1),['2026-12-11','2026-12-10','2026-12-30','2027-01-04']);
 assert.equal(ctx.plannerShowFullDay,false);
});

test('quick completion and return keep the old state until confirmed and only apply side effects once',async()=>{
 const job={id:'test-job',status:'booked',archived:false},events=[];
 const replies=[];
 const root={jobs:()=>[job],vectaRecordWorkCompleted(j){j.customer_note='completed-marker';},
  failure:()=> 'Server did not confirm',showPlannerAvailabilityNotice(text){events.push(text);},
  syncSavedJobBundleInBackground(j,linked,prior,options){
   assert.equal(options.requireCloud,true);assert.equal(linked,null);assert.equal(prior,job);
   return new Promise(resolve=>replies.push(ok=>{if(ok)Object.assign(job,j);resolve(ok);}));
  },
  syncTaskFromMiniJob(){events.push('task')},syncFleetMaintenanceFromJob(){events.push('fleet')},
  showTowbarRemovalReminder(){events.push('towbar')},saveLocal(){events.push('save')},render(){events.push('render')}};
 vm.runInNewContext(readFileSync('public/js/vecta-job-rules.js','utf8'),{window:root});
 const update=root.VectaJobRules.createQuickJobSaver(root);
 const first=update(job,{status:'completed'});
 assert.equal(await update(job,{status:'completed'}),false,'double tap must not write twice');
 assert.equal(job.status,'booked');assert.equal(job.customer_note,undefined);assert.equal(replies.length,1);assert.deepEqual(events,[root.VectaJobRules.pendingQuickEditMessage]);events.length=0;
 replies.shift()(false);assert.equal(await first,false);
 assert.equal(job.status,'booked');assert.deepEqual(events,['Server did not confirm']);events.length=0;
 const second=update(job,{status:'completed'});replies.shift()(true);
 assert.equal(await second,true);assert.equal(job.archived,true);assert.ok(job.completed_at);
 assert.deepEqual(events,['task','fleet','towbar','save','render']);
 job.status='work_complete';job.archived=false;job.completed_at='';events.length=0;
 const returned=update(job,{status:'booked'});
 assert.equal(job.status,'work_complete');replies.shift()(true);assert.equal(await returned,true);
 assert.equal(job.status,'booked');assert.deepEqual(events,['task','save','render']);
});

test('the production return button uses the confirmed workflow and cannot overwrite the price',async()=>{
 const root={};vm.runInNewContext(readFileSync('public/js/vecta-job-rules.js','utf8'),{window:root});
 const j={id:'demo',status:'work_complete',amount_quoted:95,customer_note:'Keep this note\n[[VECTA_WORK_COMPLETED:2026-12-10T12:00Z]]'};
 const draft={technician:'Chris',booking_date:'2026-12-11',drop_time:'10:00',customer_note:'Stale note',amount_quoted:0};
 let proposed;
 assert.equal(await root.VectaJobRules.returnToMechanic(j,draft,async(prev,edits)=>{assert.equal(prev,j);proposed=edits;return true}),true);
 assert.equal(j.status,'work_complete');assert.equal(proposed.status,'booked');assert.equal(proposed.customer_note,'Keep this note');assert.equal(proposed.amount_quoted,undefined);
 const handler=source.slice(source.indexOf('var returnToMechanicButton'),source.indexOf('var completeButton',source.indexOf('var returnToMechanicButton')));
 assert.match(handler,/if\(await returnJobToMechanic\(live,draft\)&&returnToMechanicButton\.isConnected\)closeModals/);
 assert.doesNotMatch(handler,/upsertRemote|live\[k\]=/);
});

test('a pending time change is visible, stops a second prompt and permits a fresh ramp retry',async()=>{
 const {document}=parseHTML('<button data-mobile-time="a">Change time</button><button data-mobile-ramp="a">Change ramp</button><button data-quick-return="a">Return</button><button data-mobile-ramp="b">Other ramp</button>');
 const [time,ramp,back,other]=document.querySelectorAll('button');
 const jobs=[{id:'a',status:'booked',drop_time:'09:00',ramp:'Left'},{id:'b',status:'booked',ramp:'Middle'}];
 const pending=[],notices=[],answers=['10:00','Left','Right'];
 const window={};
 const ctx={window,document,app:{jobs,settings:{}},
  prompt(){assert.ok(answers.length,'unexpected prompt');return answers.shift();},
  selectedIso:()=> '2026-12-11',normaliseClock:t=>t,isWebsiteBookingJob:()=>false,plannerBookingTimeNote:n=>n,plannerConfirmTimeMove:()=>true,
  showPlannerAvailabilityNotice:message=>notices.push(message),
  vectaRecordWorkCompleted(){},syncTaskFromMiniJob(){},syncFleetMaintenanceFromJob(){},saveLocal(){},render(){},
  syncSavedJobBundleInBackground(job,link,prior){return new Promise(resolve=>pending.push(ok=>{if(ok)jobs[jobs.indexOf(prior)]=job;resolve(ok);}));}
 };
 vm.runInNewContext(readFileSync('public/js/vecta-job-rules.js','utf8'),ctx);
 vm.runInNewContext(source.slice(source.indexOf('var quickSave;'),source.indexOf('function addMinutes')).split('\n').filter(line=>!line.startsWith('function showPlannerAvailabilityNotice')).join('\n'),ctx);
 const first=ctx.mobileChangeTime('a');
 for(const control of [time,ramp,back]){
  assert.equal(control.textContent,'Saving…');assert.equal(control.getAttribute('aria-busy'),'true');
 }
 assert.equal(other.textContent,'Other ramp');
 assert.equal(ctx.mobileChangeRamp('a'),undefined);
 assert.deepEqual(answers,['Left','Right']);
 assert.deepEqual(notices,[window.VectaJobRules.pendingQuickEditMessage]);
 assert.equal(pending.length,1);
 const second=ctx.mobileChangeRamp('b');assert.equal(pending.length,2);pending.pop()(true);assert.equal(await second,true);
 assert.equal(other.textContent,'Other ramp');assert.equal(time.textContent,'Saving…');
 pending.shift()(true);assert.equal(await first,true);
 assert.equal(time.textContent,'Change time');assert.equal(ramp.getAttribute('aria-busy'),null);
 const retry=ctx.mobileChangeRamp('a');pending.shift()(true);assert.equal(await retry,true);
 assert.equal(jobs[0].drop_time,'10:00');assert.equal(jobs[0].ramp,'Right');
 const rejection=ctx.updateJobQuick(jobs[0],{ramp:'Middle'});pending.shift()(false);assert.equal(await rejection,false);
 assert.equal(ramp.textContent,'Change ramp');assert.equal(jobs[0].ramp,'Right');
});
