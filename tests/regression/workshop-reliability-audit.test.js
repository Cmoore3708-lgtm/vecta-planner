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
 const root={app:{jobs:[job]},vectaRecordWorkCompleted(j){j.customer_note='completed-marker';},
  __vectaLastJobSaveFailure:'Server did not confirm',showPlannerAvailabilityNotice(text){events.push(text);},
  syncSavedJobBundleInBackground(j,linked,prior,options){
   assert.equal(options.requireCloud,true);assert.equal(linked,null);assert.equal(prior,job);
   return new Promise(resolve=>replies.push(ok=>{if(ok)Object.assign(job,j);resolve(ok);}));
  },
  syncTaskFromMiniJob(){events.push('task')},syncFleetMaintenanceFromJob(){events.push('fleet')},
  showTowbarRemovalReminder(){events.push('towbar')},saveLocal(){events.push('save')},render(){events.push('render')}};
 vm.runInNewContext(readFileSync('public/js/vecta-job-rules.js','utf8'),{window:root});
 const update=root.VectaJobRules.updateQuick;
 const first=update(job,{status:'completed'});
 assert.equal(await update(job,{status:'completed'}),false,'double tap must not write twice');
 assert.equal(job.status,'booked');assert.equal(job.customer_note,undefined);assert.equal(replies.length,1);assert.deepEqual(events,[]);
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
