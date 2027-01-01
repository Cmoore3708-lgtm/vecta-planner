import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const pages = ['public/booking.html','website/booking/index.html'].map(path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8'));
assert.equal(pages[0],pages[1],'the two public booking copies must agree');
const source = pages[0];
function section(start,end) {
  const a=source.indexOf(start),z=source.indexOf(end,a+start.length);
  assert.ok(a>=0&&z>a,`source section ${start}`);
  return source.slice(a,z);
}
const code=[
  section('function bookingBonusContent(','function bookingTotalContent('),
  section('function lockBookingSubmissionControls(','function advisoryListHtml('),
  section('function bookingConfirmationSummaryHtml(','function daysTo('),
].join('\n');

function fixture({date='2027-01-19'}={}) {
  const form={registration:'ZZ00AAA',vehicle:'Example vehicle',job_types:['MOT'],service_choice:'',work_required:'Example work',mini_valet:false,tyre_size:'',tyre_choice:'',tyre_quantity:1,appointment_date:date,completion_deadline:'15:00',parts_preference:'budget',serious_repair_choice:'book_later',inspect_mot_advisories:'no',mot_advisories:[]};
  const calls=[],alerts=[],confirmed=[];
  let resolve,reject,renders=0;
  let received=new Promise((yes,no)=>{resolve=yes;reject=no;});
  let controls={},step=[{disabled:false}];
  const recreate=()=>{controls={back:{disabled:false},send:{disabled:false,textContent:'Request booking'}}};recreate();
  const actions={set innerHTML(value){recreate();}};
  const app={innerHTML:''};
  const context=vm.createContext({
    state:{step:5,form,receiptShown:false},bookingSubmitting:false,
    app,document:{getElementById(id){return id==='actions'?actions:controls[id]||null;},querySelector(){return null;},querySelectorAll(){return step;}},
    window:{scrollTo(){}},URLSearchParams,esc:x=>String(x??''),prettyDate:x=>x,
    valid:()=>true,bookingMissingRequirements:()=>[],todayTracking:{current:()=>({status:''})},
    render(){renders++;recreate();step=[{disabled:false}];}, alert:x=>alerts.push(x),
    fullServiceSelected:()=>false,estimateHours:()=>1,bookingTotal:()=>({pence:6900,tyre_pence:0}),
    brakeFluidReviewHtml:()=>'',tyreReviewHtml:()=>'',vectaBookingBonusContent:(pence,{tyreOnly})=>`${pence}:${tyreOnly}`,
    VectaLoyaltyRates:{bonusPence:()=>345},VectaVehicleImage:{studioImageFor:()=>'',mount(){}},
    garageBookingBridge:{confirmed:id=>confirmed.push(id)},servicePricing:{reset(){}},
    motOnlyBooking:()=>true,liveServiceQuote:()=>null,bookingServicePence:()=>null,serviceExtraSelection:()=>'',serviceExtraKind:()=>'',brakeFluidChoice:()=>'',estimateCost:()=>69,serviceEngineSize:()=>1.2,hasTyreAdvisory:()=>false,isNevosEligibleVehicle:()=>false,
    sendBookingRequest(payload){calls.push(JSON.parse(JSON.stringify(payload)));return received;},
  });
  vm.runInContext(code,context);
  const submit=()=>vm.runInContext('submit()',context);
  return {form,context,calls,alerts,confirmed,app,submit,resolve,reject,controls:()=>controls,step:()=>step,renders:()=>renders};
}

test('locks the sent review and receipt reflects exactly the submitted form, even after background mutation',async()=>{
  const f=fixture();
  const pending=f.submit();
  assert.equal(f.calls.length,1);
  assert.equal(f.calls[0].registration,'ZZ00AAA');
  assert.equal(f.calls[0].completion_deadline,'15:00');
  assert.deepEqual(f.calls[0].job_types,['MOT']);
  assert.ok(f.controls().back.disabled&&f.controls().send.disabled&&f.step()[0].disabled);
  assert.equal(f.controls().send.textContent,'Booking…');
  // Simulate redraw and direct callback dispatch while the send remains pending.
  vm.runInContext('renderActions()',f.context);
  assert.ok(f.controls().back.disabled&&f.controls().send.disabled);
  assert.equal(f.controls().send.textContent,'Booking…');
  f.controls().back.onclick();
  await f.submit();
  assert.equal(f.context.state.step,5);
  assert.equal(f.calls.length,1);
  Object.assign(f.form,{registration:'ZZ00BBB',vehicle:'Different vehicle',job_types:['Tyres'],work_required:'Different work',completion_deadline:'17:00',appointment_date:'2027-01-20'});
  f.resolve({request_id:'fixture-id',date:'2027-01-19',bonus_pence:345});
  await pending;
  assert.ok(f.context.state.receiptShown);
  assert.equal(f.context.bookingSubmitting,false);
  assert.deepEqual(f.confirmed,['fixture-id']);
  assert.match(f.app.innerHTML,/ZZ00AAA/);
  assert.match(f.app.innerHTML,/Example vehicle/);
  assert.match(f.app.innerHTML,/<strong>MOT<\/strong>/);
  assert.match(f.app.innerHTML,/Requested collection<\/dt><dd>15:00/);
  assert.match(f.app.innerHTML,/registration=ZZ00AAA/);
  assert.match(f.app.innerHTML,/work=MOT/);
  assert.match(f.app.innerHTML,/345:false/);
  assert.doesNotMatch(f.app.innerHTML,/ZZ00BBB|Different vehicle|Different work|17:00/);
});

test('failed submission restores normal review and existing alert, no accepted receipt',async()=>{
  const f=fixture({date:''});
  const pending=f.submit();
  assert.equal(f.controls().send.textContent,'Sending…');
  f.reject(new Error('fixture failure'));
  await pending;
  assert.equal(f.context.bookingSubmitting,false);
  assert.equal(f.context.state.receiptShown,false);
  assert.equal(f.renders(),1);
  assert.equal(f.controls().back.disabled,false);
  assert.equal(f.controls().send.disabled,false);
  assert.equal(f.alerts[0],'We could not complete your booking: fixture failure');
  assert.equal(f.calls.length,1);
  assert.deepEqual(f.confirmed,[]);
});

test('pending render exits before reconciling or replacing the review',()=>{
  const body=section('function render(){','// Reuse one request identity');
  assert.match(body,/if\(state\.receiptShown\|\|bookingSubmitting\)return;[\s\S]*reconcileServiceChoice\(\)/);
});
