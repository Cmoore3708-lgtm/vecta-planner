import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const booking=fs.readFileSync('website/booking/index.html','utf8');
function fn(source,name){const start=source.indexOf('function '+name+'('),end=source.indexOf('\nfunction ',start+1);return source.slice(start,end);}
test('advisories repeat at appointment choice with the question only on step 3',()=>{
 const context={state:{lookup:'success',step:1,form:{mot_advisories:['Tyre worn'],inspect_mot_advisories:'yes'}},esc:x=>x};vm.createContext(context);
 vm.runInContext(fn(booking,'hasTyreAdvisory')+'\n'+fn(booking,'advisoryListHtml')+'\n'+fn(booking,'advisoryQuestionHtml'),context);
 const first=context.advisoryListHtml(),third=context.advisoryListHtml(true);
 assert.match(first,/Latest MOT advisories/);assert.doesNotMatch(first,/Would you like/);
 assert.match(third,/THESE ADVISORIES WERE RECOMMENDED ON YOUR LAST MOT/);assert.match(third,/Would you like/);assert.match(third,/data-advisory-choice="yes" class="selected"/);
 assert.ok(booking.indexOf('advisoryListHtml(true)')<booking.indexOf('<h2>Choose your date</h2>'));
});
test('new MOT bookings stay unallocated until the garage confirms; existing allocations are preserved',()=>{
 const html=fs.readFileSync('index.html','utf8'),tech={value:'Alfie',options:[{value:'Alfie'},{value:'Chris'}]},type={value:'General'},registration={value:'NJ63PLO'};
 const ctx={app:{settings:{mechanics:['Alfie','Chris']}},editingJobId:null,document:{getElementById:id=>id==='job_technician'?tech:id==='job_job_type'?type:id==='job_registration'?registration:null,querySelectorAll:()=>[]},templateDataForType:()=>({}),jobTypeValues:x=>x.split(','),normaliseJobTypeKey:x=>x.toLowerCase(),jobTypeStorageValue:x=>x.join(','),updateMotTimeField:()=>{throw new Error('stop after allocation')}};vm.createContext(ctx);vm.runInContext(['normReg','configuredMechanicNames','configuredMechanicChoice','technicianForNmukRegistration','applyTemplate'].map(name=>fn(html,name)).join('\n'),ctx);
 assert.throws(()=>ctx.applyTemplate('MOT'),/stop/);assert.equal(tech.value,'Unallocated');
 registration.value='nmuk';type.value='General';assert.throws(()=>ctx.applyTemplate('MOT'),/stop/);assert.equal(tech.value,'Chris');
 ctx.editingJobId='existing-job';tech.value='Alfie';type.value='General';assert.throws(()=>ctx.applyTemplate('MOT'),/stop/);assert.equal(tech.value,'Alfie');
 type.value='MOT,Service';tech.value='Alfie';assert.throws(()=>ctx.applyTemplate('MOT'),/stop/);assert.equal(tech.value,'Alfie');
});

test('advisory answers are required only on the step where the question is displayed',()=>{
 for(const path of ['public/booking.html','website/booking/index.html']){
  const source=fs.readFileSync(path,'utf8'),context={state:{step:1,lookup:'success',form:{parts_preference:'mid_range',registration:'DC14EEZ',vehicle:'Volkswagen Tiguan',mot_advisories:['Pads worn'],inspect_mot_advisories:'',job_types:['MOT'],appointment_date:'2026-10-29',appointment_time:'08:00',technician:'Chris'}},isNevosEligibleVehicle:()=>false,workDescriptionRequired:()=>false};
  vm.createContext(context);vm.runInContext(fn(source,'hasBookingMotAdvisories')+'\n'+fn(source,'valid'),context);
  assert.equal(context.valid(),true,path+' step 1');context.state.step=2;assert.ok(context.valid(),path+' step 2');
  context.state.step=3;assert.equal(context.valid(),false,path+' unanswered step 3');
  for(const answer of ['yes','no']){context.state.form.inspect_mot_advisories=answer;assert.equal(context.valid(),true,path+' step 3 '+answer);}
  context.state.form.inspect_mot_advisories='';context.state.form.mot_advisories=[];assert.equal(context.valid(),true,path+' no advisories');
 }
});

test('changing registration clears vehicle-specific MOT details even when the next lookup fails',async()=>{
 for(const path of ['website/booking/index.html','public/booking.html']){
  const source=fs.readFileSync(path,'utf8'),plate1='QA00AAA',plate2='QA00BBB';
  let secondWorks=false;
  const context={state:{step:1,lookup:'idle',form:{registration:plate1,job_types:['Other'],work_required:'Check noise'}},
   AbortSignal,document:{getElementById:()=>null},todayTracking:{reset(){},check(){},canAdvance:()=>true},openTodayBooking:()=>false,
   haynesLookup:{reset(){},prefetch(){},lookup(){}},VectaBookingTransfer:{show(){},close(){}},
   VectaVehicleImage:{resolveColour:(_reg,colour)=>colour},render(){},refreshHaynes(){},clearTimeout(){},setTimeout(){},
   fetch:async url=>url.endsWith(plate1)?{ok:true,json:async()=>({make:'Test A',vehicle:'Test A Model A',latestMileage:12345,latestMotDate:'2026-11-01',motExpiryDate:'2026-12-12',advisories:['First car advisory']})}:
    secondWorks?{ok:true,json:async()=>({make:'Test B',vehicle:'Test B Model B',motExpiryDate:'2027-09-01',advisories:['Second car advisory']})}:
     {ok:false,status:404,json:async()=>({})}
  };
  const read=name=>{const a=source.search(new RegExp('(?:async )?function '+name+'\\('));const end=source.slice(a+1).search(/\n(?:async )?function /);return source.slice(a,a+1+end);};
  vm.createContext(context);
  vm.runInContext('let activeRegistrationLookup=null;\n'+['scheduleLookup','lookup','lookupRegistration','officialBookingMotDate','engineSizeFromLookup','hasBookingMotAdvisories','valid','bookingMissingRequirements'].map(read).join('\n'),context);
  await context.lookup(plate1);assert.equal(context.state.step,2);assert.equal(context.hasBookingMotAdvisories(),true);
  const f=context.state.form;assert.equal(f.mot_due,'2026-12-12');assert.equal(f.last_mot_mileage,'12345');
  f.inspect_mot_advisories='yes';f.advisory_tyre_choice='workshop';
  context.state.step=1;assert.equal(context.hasBookingMotAdvisories(),true,'Back alone keeps this vehicle’s data');
  f.registration=plate2;context.scheduleLookup();await context.lookup(plate2);
  assert.equal(context.state.lookup,'error');assert.equal(context.state.step,1);
  assert.equal(f.vehicle,'');assert.equal(f.vehicle_make,'');
  for(const key of ['mot_due','last_mot_mileage','last_mot_date','inspect_mot_advisories','advisory_tyre_choice'])assert.equal(f[key],'',key);
  assert.equal(f.mot_advisories.length,0);assert.equal(f.work_required,'Check noise');
  f.vehicle='Manual Test B';assert.equal(context.valid(),true);
  context.state.step=3;Object.assign(f,{appointment_date:'2026-12-18',appointment_time:'08:00',technician:'Workshop'});
  assert.equal(context.valid(),true);assert.equal(context.bookingMissingRequirements().length,0);
  f.mot_advisories=['Non-applicable cached advisory'];assert.equal(context.valid(),true);assert.equal(context.bookingMissingRequirements().length,0);
  secondWorks=true;context.state.step=1;await context.lookup(plate2);
  assert.equal(f.mot_due,'2027-09-01');assert.equal(f.mot_advisories[0],'Second car advisory');
  context.state.step=3;assert.equal(context.hasBookingMotAdvisories(),true);assert.equal(context.valid(),false);
 }
});

test('booking uses valid official DVSA then DVLA dates, never calculated first-MOT dates',()=>{
 const now=new Date(2026,11,7,12);
 class FixtureDate extends Date{constructor(...args){super(...(args.length?args:[+now]))}}
 for(const path of ['website/booking/index.html','public/booking.html']){
  const source=fs.readFileSync(path,'utf8');
  const form={job_types:['Service'],mot_due:''};
  const c=vm.createContext({state:{form},Date:FixtureDate,prettyDate:String});
  vm.runInContext(fs.readFileSync('public/js/vecta-retail-rates.js','utf8'),c);
  const api=['officialBookingMotDate','daysTo','bookingMotPence','recommendationsHtml','isMotBooking','tyreMoney'];
  vm.runInContext(api.map(name=>fn(source,name)).join('\n'),c);
  for(const [data,expected] of [
   [{dvlaMotExpiryDate:'2026-12-13'},'2026-12-13'],
   [{motExpiryDate:'2026-12-12',dvlaMotExpiryDate:'2026-12-13'},'2026-12-12'],
   [{motExpiryDate:'2026-11-31',dvlaMotExpiryDate:'2026-12-13'},'2026-12-13'],
   [{motExpiryDate:'TBC',dvlaMotExpiryDate:'2026-02-29',firstUsedDate:'2023-12-14'},''],
   [{firstUsedDate:'2023-12-14',mot_due:'2026-12-13'},''],
   [{motExpiryDate:'2026-12-06',dvlaMotExpiryDate:'2026-12-13'},'2026-12-06'],
  ]){
   form.mot_due=c.officialBookingMotDate(data);
   assert.equal(form.mot_due,expected);
   const recommendation=c.recommendationsHtml();
   if(expected>='2026-12-07'){
    assert.ok(recommendation.includes('Your MOT is due on '+expected));
    assert.match(recommendation,/Add MOT · £64/);
   }else assert.doesNotMatch(recommendation,/Your MOT is due on/);
  }
 }
});
