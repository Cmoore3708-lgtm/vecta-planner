import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {portalSnapshot} from '../../lib/customer-portal.js';
import {PGlite} from '@electric-sql/pglite';
import '../../public/js/vecta-booking-rules.js';
const rules=globalThis.VectaBookingRules,read=file=>readFileSync(file,'utf8');
const preferences={version:1,parts:'oem',serious_repairs:'book_later'};
const html=read('website/booking/index.html');
function load(name,c){const start=html.indexOf(`function ${name}(`);vm.runInContext(html.slice(start,html.indexOf('\nfunction ',start+1)),c);}
test('all six customer choices produce safe fixed text and survive description edits',()=>{
 for(const parts of ['budget','mid_range','oem'])for(const serious_repairs of ['change_parts','book_later']){
  const request={customer_preferences:{version:1,parts,serious_repairs}};
  const note=rules.customerPreferencesNote(request),job={customer_note:note,work_required:'Updated by mechanic'};
  assert.deepEqual(rules.customerPreferences(job),request.customer_preferences);
  const box=parseHTML(rules.customerInstructionsHtml(job)).document.querySelector('aside');
  const allowed=serious_repairs==='change_parts';
  assert.equal(box.textContent,'Can we replace parts? '+(allowed?'Yes':'No'));
  assert.equal(box.getAttribute('data-authorised'),String(allowed));
  const lines=rules.customerPreferenceLines(job);assert.equal(lines.length,2);
  assert.equal(lines[0],'Customer would like '+{budget:'budget',mid_range:'mid range',oem:'OEM'}[parts]+' parts');
  assert.match(lines[1],/serious.*cannot get hold/);
  assert.match(lines[1],serious_repairs==='change_parts'?/Change the parts/:/Put the car back together/);
 }
 assert.deepEqual(rules.customerPreferenceLines({}),[],'old jobs do not invent permission');
 assert.deepEqual(rules.customerPreferenceLines({customer_note:'[[VECTA_WEB_DETAILS:%bad]]'}),[]);
 assert.equal(rules.validCustomerPreferences({version:1,parts:'constructor',serious_repairs:'change_parts'}),false);
 assert.equal(rules.customerInstructionsHtml({customer_preferences:{...preferences,parts:'<img src=x onerror=alert(1)>'}}),'');
 assert.doesNotMatch(rules.customerInstructionsHtml({customer_preferences:{...preferences,extra:'<script>bad()</script>'}}),/<script>/);
});
test('website customer notes retain the driver request without an appended parts quote',()=>{
 const mileage='Current mileage unknown. Check mileage on arrival and carry out the selected service package. Discuss additional items separately.';
 const request='Investigate oil leak and ring me before 3.';
 const quote='Service guide price: £160.00 estimated including VAT.\nQuote: example · Policy: gsf\nOil specification: 5W-30\nMANN Filter [HU6011z] × 1';
 const work=[mileage,request,quote].join('\n\n');
 for(const notes of [work,work.replace(/\s+/g,' ')])assert.equal(rules.bookingCustomerNotes(notes),request);
 assert.equal(rules.bookingCustomerNotes(quote),'');
 assert.equal(rules.bookingWorkDescription(mileage+'\n\n'+request),'Current mileage unknown.\n\n'+request);
});
test('a Full Service hides and clears a Mini Valet previously chosen for an Interim Service',()=>{
 const c={state:{form:{job_types:['Service'],service_choice:'Oil & Filter Change',mini_valet:true}},serviceVehicleHtml:()=>''};vm.createContext(c);
 load('fullServiceSelected',c);load('miniValetReviewHtml',c);
 assert.match(c.miniValetReviewHtml(),/mini-valet-offer/);
 c.state.form.service_choice='Full Service';assert.equal(c.miniValetReviewHtml(),'');assert.equal(c.state.form.mini_valet,false);
 c.state.form.job_types.push('MOT');assert.equal(c.miniValetReviewHtml(),'');
 c.state.form.job_types=['MOT'];assert.match(c.miniValetReviewHtml(),/mini-valet-offer/);
});
test('parts question is immediately below the work description and repair question is on Review',()=>{
 assert.match(html,/<\/textarea><\/label>\$\{partsRangeHtml\(\)\}/);
 assert.match(html,/Review your booking[\s\S]*\$\{motOnlyBooking\(\)\?'':seriousRepairChoiceHtml\(\)\}/);
 const c={state:{form:{job_types:['Other'],parts_preference:'',serious_repair_choice:''}}};vm.createContext(c);load('partsRangeHtml',c);load('seriousRepairChoiceHtml',c);
 const {document}=parseHTML(c.partsRangeHtml()+c.seriousRepairChoiceHtml());
 assert.deepEqual([...document.querySelectorAll('.parts-choice input')].map(input=>document.getElementById(input.getAttribute('aria-describedby')).textContent),['Most common','Better quality','Still under warranty']);
 assert.deepEqual([...document.querySelectorAll('.parts-choice label')].map(x=>x.textContent),['Budget','Mid range','OEM']);
 assert.deepEqual([...document.querySelectorAll('.repair-choice label')].map(x=>x.textContent),['Change the parts','Put the car back together, I’ll book it back in later.']);
 assert.deepEqual([...document.querySelectorAll('[checked]')].map(el=>el.value),['budget']);
});
test('NEVOS switches existing parts preferences to OEM and prevents cheaper choices',()=>{
 const {document}=parseHTML('<html><body><main></main></body></html>');
 const form={nevos_vehicle:'',parts_preference:'budget',job_types:['Other'],work_required:'Check brakes'};
 const c={document,window:{},state:{step:2,form},bindServiceExtra(){},bindHaynes(){},bindAdvisoryChoices(){},bindTyreCards(){},bindTyreSearch(){},renderActions(){}};
 vm.createContext(c);for(const name of ['applyNevosChoice','partsRangeHtml','customerPartsSummaryHtml','bind'])load(name,c);
 c.render=()=>{document.querySelector('main').innerHTML=c.partsRangeHtml()+'<button data-nevos-choice="yes">Yes</button>';c.bind();};
 c.render();
 assert.equal(document.querySelectorAll('[disabled]').length,0);
 assert.equal(document.querySelector('[checked]').value,'budget');
 document.querySelector('[data-nevos-choice]').click();
 assert.equal(form.parts_preference,'oem');
 assert.deepEqual([...document.querySelectorAll('input[disabled]')].map(x=>x.value),['budget','mid_range']);
 assert.equal(document.querySelector('[checked]').value,'oem');
 assert.equal(document.querySelector('[value="oem"]').disabled,false);
 for(const input of document.querySelectorAll('input[disabled]'))input.onchange();
 assert.equal(form.parts_preference,'oem','Disabled choices cannot overwrite the preference');
 assert.match(c.customerPartsSummaryHtml(),/You would like OEM parts/);
 for(const stale of ['','budget','mid_range']){
  form.parts_preference=stale;c.render();assert.equal(form.parts_preference,'oem','Redraws reconcile older NEVOS selections');
 }
 form.nevos_vehicle='no';c.render();
 assert.equal(document.querySelectorAll('[disabled]').length,0);
 document.querySelector('[value="mid_range"]').onchange();
 assert.equal(form.parts_preference,'mid_range','Other customers can still choose their parts');
});
test('the job card and printed job card display the recorded parts permission',()=>{
 const source=read('index.html');const c={window:{VectaBookingRules:rules},esc:value=>String(value).replace(/[<>&]/g,'_')};vm.createContext(c);
 for(const name of ['jobPartsRange','jobPartsRangeDisplay','jobPartsRangeWorkHtml']){
  const start=source.indexOf('function '+name+'(');vm.runInContext(source.slice(start,source.indexOf('\nfunction ',start+1)),c);
 }
 c.PARTS_RANGE_MARKER=/\[\[PARTS_RANGE:([^\]]+)\]\]/i;
 const job={customer_note:rules.customerPreferencesNote({customer_preferences:preferences}),work_required:'Updated work'};
 const {document}=parseHTML(c.jobPartsRangeWorkHtml(job));
 assert.equal(document.querySelector('.jobCustomerInstructions').textContent,'Can we replace parts? No');
 assert.match(source.slice(source.indexOf('function printJob('),source.indexOf('\nfunction ',source.indexOf('function printJob('))),/jobPartsRangeWorkHtml\(j\)/);
});
test('database persists preferences through atomic provisional creation, photos, retries and later job edits',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role;
   create table public.jobs(id uuid primary key default gen_random_uuid(),booking_date date,drop_time time,registration text,vehicle text,work_required text,customer_name text,customer_phone text,customer_email text,customer_note text,technician text,ramp text,status text,job_type text,job_colour text,estimated_hours numeric,source text,card_type text,archived boolean,mot_due date,amount_quoted numeric,vat_mode text);
   create table public.website_booking_requests(id uuid primary key,customer_name text,email text,phone text,registration text,vehicle text,mileage text,mot_due date,job_types jsonb,work_required text,preferred_date_1 date,preferred_date_2 date,preferred_date_3 date,completion_deadline text,contact_preference text,source text default 'Website booking',status text default 'awaiting_review',confirmed_date date,confirmed_time time,approximate_cost numeric,created_at timestamptz default now(),work_photo_count integer,gsf_parts jsonb,job_id uuid);
   create table public.website_booking_photos(request_id uuid primary key,photos jsonb);
   create function public.vecta_sync_website_provisional_job() returns trigger language plpgsql as $$begin return new;end;$$;
   create function public.vecta_cancel_website_provisional_request() returns trigger language plpgsql as $$begin return new;end;$$;`);
  const migration=readdirSync('supabase/migrations').find(name=>name.endsWith('_booking_customer_preferences.sql'));
  await db.exec(read('supabase/migrations/'+migration));
  await db.exec('create trigger create_provisional after insert on public.website_booking_requests for each row execute function public.vecta_create_website_provisional()');
  const advisoryPreferences={...preferences,mot_advisory_choice:{answer:'no',registration:'TEST123',test_date:'2026-10-08',advisories:['Tyre worn']}};
  const request={id:'11111111-1111-4111-8111-111111111111',customer_name:'Fixture',email:'fixture@example.invalid',phone:'000',registration:'TEST123',vehicle:'Test',mileage:'40000',job_types:['Full Service'],work_required:'Full Service',preferred_date_1:'2050-01-04',source:'Website booking',status:'awaiting_review',approximate_cost:155,created_at:'2026-11-08T07:00:00Z',customer_preferences:advisoryPreferences};
  await db.query('select * from public.insert_website_booking_with_photos($1::jsonb,$2::jsonb)',[JSON.stringify(request),JSON.stringify(['fixture-photo'])]);
  let jobs=(await db.query('select * from public.jobs')).rows;assert.equal(jobs.length,1);assert.deepEqual(rules.customerPreferences(jobs[0]),advisoryPreferences);assert.equal(jobs[0].status,'provisional');assert.equal(Number(jobs[0].amount_quoted),155);
  await db.query('update public.jobs set work_required=$1,status=$2 where id=$3',['Updated description','booked',jobs[0].id]);
  await db.query('select * from public.insert_website_booking_with_photos($1::jsonb,$2::jsonb)',[JSON.stringify(request),JSON.stringify(['fixture-photo'])]);
  jobs=(await db.query('select * from public.jobs')).rows;assert.equal(jobs.length,1);assert.deepEqual(rules.customerPreferences(jobs[0]),advisoryPreferences);assert.equal(jobs[0].work_required,'Updated description');
  for(const invalid of [{}, {...preferences,parts:null},{...preferences,serious_repairs:null},{...preferences,version:'1'}])await assert.rejects(db.query('update public.website_booking_requests set customer_preferences=$1::jsonb',[JSON.stringify(invalid)]),/website_booking_customer_preferences_valid/);
  await db.query("insert into public.website_booking_requests(id,job_types,preferred_date_1,work_required,customer_preferences) values(gen_random_uuid(),'[\"MOT\"]','2050-01-05','MOT',$1::jsonb)",[JSON.stringify({...preferences,parts:'budget',serious_repairs:'change_parts'})]);
  jobs=(await db.query('select * from public.jobs order by work_required')).rows;assert.equal(jobs.length,2);assert.equal(rules.customerPreferences(jobs[0]).parts,'budget');
  await db.exec("insert into public.website_booking_requests(id,job_types,preferred_date_1,work_required) values(gen_random_uuid(),'[\"MOT\"]','2050-01-06','Legacy')");
  const old=(await db.query("select * from public.jobs where work_required='Legacy'")).rows[0];assert.equal(rules.customerPreferences(old),null);
  const pending={...request,id:'22222222-2222-4222-8222-222222222222',job_types:['Interim Service','MOT'],work_required:'Interim Service and MOT\n\nService price to be confirmed.',approximate_cost:60};
  await db.query('select * from public.insert_website_booking_with_photos($1::jsonb,$2::jsonb)',[JSON.stringify(pending),JSON.stringify(['fixture-photo'])]);
  const [saved]=(await db.query('select * from public.website_booking_requests where id=$1',[pending.id])).rows;
  const [job]=(await db.query('select *,booking_date::text booking_date from public.jobs where id=$1',[saved.job_id])).rows;
  assert.equal(job.status,'provisional');assert.equal(Number(job.amount_quoted),60);
  assert.match(job.work_required,/Service price to be confirmed/);
  const {booking}=await portalSnapshot(async()=>[],{request:saved,job});
  assert.equal(booking.estimate,'£60.00 including VAT');
  assert.equal(booking.interim_service_price,'To be confirmed');
  assert.equal(booking.partial_estimate,true);
  const retailMigration=readdirSync('supabase/migrations').find(name=>name.endsWith('_retail_mot_package_vat.sql'));
  await db.exec(read('supabase/migrations/'+retailMigration));
  const retail={...request,id:'33333333-3333-4333-8333-333333333333',job_types:['MOT'],work_required:'New MOT booking',approximate_cost:75,customer_preferences:{...preferences,mot_package_pence:7500}};
  await db.query('select * from public.insert_website_booking_with_photos($1::jsonb,$2::jsonb)',[JSON.stringify(retail),JSON.stringify(['fixture-photo'])]);
  const [newJob]=(await db.query("select * from public.jobs where work_required='New MOT booking'")).rows;
  assert.equal(newJob.vat_mode,'inc_vat');assert.equal(Number(newJob.amount_quoted),75);
  assert.equal((await db.query("select vat_mode from public.jobs where work_required='Legacy'")).rows[0].vat_mode,'no_vat');
  await db.exec(read('supabase/migrations/20261208023200_mot_package_69_vat.sql'));
  const updated={...retail,id:'44444444-4444-4444-8444-444444444444',work_required:'£69 MOT booking',approximate_cost:69,customer_preferences:{...preferences,mot_package_pence:6900}};
  await db.query('select * from public.insert_website_booking_with_photos($1::jsonb,$2::jsonb)',[JSON.stringify(updated),JSON.stringify(['fixture-photo'])]);
  const [updatedJob]=(await db.query('select amount_quoted,vat_mode from public.jobs where work_required=$1',[updated.work_required])).rows;
  assert.equal(updatedJob.vat_mode,'inc_vat');assert.equal(Number(updatedJob.amount_quoted),69);
  assert.equal(Number((await db.query("select amount_quoted from public.jobs where work_required='New MOT booking'")).rows[0].amount_quoted),75);
  const guide={...pending,approximate_cost:210,work_required:'Interim Service and MOT\n\nBooking guide total: £210.00 including VAT.',customer_preferences:{...preferences,mot_package_pence:7000}};
  assert.equal((await portalSnapshot(async()=>[],{request:guide,job})).booking.interim_service_price,'£140.00 including VAT');

 }finally{await db.close();}
});
