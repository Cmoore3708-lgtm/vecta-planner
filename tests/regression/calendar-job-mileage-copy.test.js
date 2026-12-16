import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';

test('compact calendar cards omit the leading mileage placeholder, not the saved work or real mileage',()=>{
 const source=readFileSync('public/js/calendar-job-popup.js','utf8');
 const sandbox={};
 vm.runInNewContext(source.slice(source.indexOf('  function calendarPlannerHtml('),source.indexOf(' function mergeQueuedJobs(')),sandbox);
 const cases=[
   ['Current mileage unknown. MOT + Service offer: £64','MOT + Service offer: £64'],
   ['Current mileage unknown.\n\nInspect brakes','Inspect brakes'],
   ['Current mileage unknown. Check mileage on arrival and carry out the selected VECTA service package. Discuss additional items separately.\nInspect brakes','Check mileage on arrival and carry out the selected VECTA service package. Discuss additional items separately.\nInspect brakes'],
   ['Current mileage unknown.','MOT'],
   ['Current mileage 42,000. Inspect brakes','Current mileage 42,000. Inspect brakes'],
   ['Inspect brakes. Current mileage unknown.','Inspect brakes. Current mileage unknown.']
 ];
 const jobs=cases.map(([work_required],i)=>({id:String(i),work_required,job_type:'MOT',technician:'Alfie',registration:'QA12ABC'}));
 for(const inline of [false,true]){
  const context={mechanics:()=>['Alfie'],totalPct:()=>0,dayPct:()=>0,calendarDayJobs:()=>jobs,plannerTechnicianLane:String,byTime:()=>0,esc:String,niceDate:String,jobTitle:j=>j.work_required||j.job_type||'Job'};
  const {document}=parseHTML(sandbox.calendarPlannerHtml('2026-12-22',inline,context));
  assert.deepEqual([...document.querySelectorAll('.v243PlannerJob span')].map(el=>el.textContent),cases.map(c=>c[1]));
  assert.deepEqual(jobs.map(j=>j.work_required),cases.map(c=>c[0]));
 }
});
