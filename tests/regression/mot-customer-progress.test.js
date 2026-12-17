import test from 'node:test';
import assert from 'node:assert/strict';
import {progressSnapshot} from '../../lib/job-progress.js';
const base={id:'98c12951-734d-4091-b513-d9d563389007',registration:'QA12ABC',status:'booked',booking_date:'2026-07-16',job_type:'MOT',customer_note:'[[MOT_TIME:14:30]]'};
const at=(time,overrides)=>progressSnapshot({...base,...overrides},{now:Date.parse(time)});
test('MOT progress flips on the London booked time, independently of drop-off or workshop activity',()=>{
 assert.equal(at('2026-07-16T13:29:59Z').stage,'waiting');
 assert.equal(at('2026-07-16T13:30:00Z').title,'In the workshop');
 assert.equal(at('2026-07-17T13:30:00Z').stage,'waiting');
 assert.equal(at('2026-12-16T14:30:00Z',{booking_date:'2026-12-16'}).stage,'underway');
});
test('website NEVOS flag does not stand for extra work',()=>{
 const now='2026-07-16T14:30:00Z';
 for(const answer of ['YES','NO'])assert.equal(at(now,{work_required:'NEVOS vehicle: '+answer+'\n\nMOT'}).stage,'underway');
 assert.equal(at(now,{work_required:'NEVOS vehicle: YES\n\nMOT and fit brake pads'}).stage,'waiting');
});
test('no inferred progress for mixed, provisional, absent or unscheduled bookings; later stages win',()=>{
 const now='2026-07-16T14:30:00Z';
 for(const overrides of [{job_type:'MOT || Full Service'},{job_types:['MOT','Full Service']},{work_required:'MOT and fit rear brake pads'},{status:'provisional'},{archived:true},{customer_note:'',drop_time:'08:00'},{customer_note:'[[MOT_TIME:25:00]]'},{visit_presence:'missing',visit_presence_date:base.booking_date}])assert.equal(at(now,overrides).stage,'waiting');
 assert.equal(at(now,{status:'completed'}).stage,'ready');
 assert.equal(at(now,{visit_presence:'collected',visit_presence_date:base.booking_date}).title,'Vehicle collected');
});

test('an explicit same-day Waiting overrides inference without carrying to another date',()=>{
 const now='2026-07-16T14:30:00Z';
 assert.equal(at(now,{visit_presence:'waiting',visit_presence_date:base.booking_date}).stage,'waiting');
 assert.equal(at(now,{visit_presence:'waiting',visit_presence_date:'2026-07-15'}).stage,'underway');
 const rules=globalThis.VectaVisitRules;
 assert.equal(rules.state(base,{today:base.booking_date}),'waiting');
 assert.equal(rules.state(base,{today:base.booking_date,now:Date.parse(now)}),'underway');
});
