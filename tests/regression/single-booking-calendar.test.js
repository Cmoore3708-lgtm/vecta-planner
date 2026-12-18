import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=fs.readFileSync('website/booking/index.html','utf8');
function fn(name){const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+1);return source.slice(start,end);}
function setup(types){const {document}=parseHTML('<html><body></body></html>');const context={document,state:{step:3,lookup:'success',mot_calendar_month:'',form:{job_types:types,mot_advisories:['Tyre worn'],inspect_mot_advisories:'',completion_deadline:'',available_slots:[{date:'2026-10-23',time:'08:00',technician:'Alfie'},{date:'2026-11-03',time:'09:00',technician:'Chris'}]}},esc:x=>x,prettyDate:x=>x,isMotBooking:()=>types.includes('MOT')};vm.createContext(context);vm.runInContext(['monthKey','calendarMonthLabel','shiftMonth','motCalendarHtml','hasBookingMotAdvisories','advisoryListHtml','advisoryQuestionHtml','collectionTimeOptions','stepHtml','clearBookingDate','bindV137'].map(fn).join('\n'),context);context.render=()=>{document.body.innerHTML=context.stepHtml();context.bindV137()};context.availabilityRefreshes=0;context.fetchAvailability=()=>{context.availabilityRefreshes++;context.render();};context.render();return context;}
test('every work type uses one calendar and no appointment list or later calendar',()=>{
 for(const types of [['Service'],['Tyres'],['Other'],['MOT'],['MOT','Service']]){
  const c=setup(types),doc=c.document;
  assert.equal(doc.querySelectorAll('.mot-calendar').length,1);
  assert.equal(doc.querySelectorAll('[data-slot],.future-calendar').length,0);
  assert.equal(doc.querySelector('h2').textContent,'Choose your date');
  if(types.includes('MOT')) assert.match(doc.querySelector('h2+p').textContent,/9 days/);
  else assert.equal(doc.querySelector('h2').nextElementSibling.className,'availability-box');
  assert.equal(doc.querySelectorAll('[data-mot-date]').length,1);
  const day=doc.querySelector('[data-mot-date]');day.onclick();
  assert.equal(c.state.form.appointment_date,'2026-10-23');assert.equal(c.state.form.technician,'Alfie');assert.equal(c.state.form.appointment_time,'08:00');
  doc.querySelector('[data-change-mot-date]').onclick();assert.equal(c.state.form.appointment_date,'');assert.equal(c.availabilityRefreshes,1,'changing a date requests fresh capacity');
  doc.querySelector('[data-mot-month="2026-11"]').onclick();doc.querySelector('[data-mot-date]').onclick();
  assert.equal(c.state.form.appointment_date,'2026-11-03');assert.equal(c.state.form.technician,'Chris');
 }
});
test('empty availability prevents date selection and advisories remain answerable',()=>{
 const c=setup(['Tyres']);c.state.form.available_slots=[];c.render();assert.equal(c.document.querySelector('[data-mot-date]'),null);
 assert.match(c.document.querySelector('.notice').textContent,/no online dates available/);
 assert.equal(c.document.querySelector('.appointment-advisories>b').textContent,'THESE ADVISORIES WERE RECOMMENDED ON YOUR LAST MOT');
 assert.match(source,/\.advisories\.appointment-advisories>b\{color:#000;font-size:14px/);
 assert.match(source,/\.advisories ul\{font-weight:400\}/);
});

test('collection requires an explicit choice and retains each quarter-hour through redraws',()=>{
 const c=setup(['Other']),select=()=>c.document.querySelector('select[data-field="completion_deadline"]');
 assert.equal(select().querySelector('[selected]').getAttribute('value'),'');
 const values=[...select().querySelectorAll('option')].slice(1).map(option=>option.value);
 assert.equal(values.length,25);
 for(let i=0;i<values.length;i++){
  const minutes=720+i*15;
  assert.equal(values[i],Math.floor(minutes/60)+':'+String(minutes%60).padStart(2,'0'));
  c.state.form.completion_deadline=values[i];c.render();
  const chosen=select().querySelector('[selected]');
  assert.equal(chosen.value,values[i]);
  assert.equal(chosen.classList.contains('late-collection'),minutes>16*60);
  assert.match(chosen.textContent,/^\d{1,2}:\d{2} pm$/);
  assert.equal(c.document.querySelectorAll('.collection-key-note').length,1);
  assert.equal(c.document.querySelector('.collection-key-note').textContent,'After 4 pm, we will confirm how to collect your keys.');
 }
});
