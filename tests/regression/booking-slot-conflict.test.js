import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const html=fs.readFileSync('website/booking/index.html','utf8');
const fn=name=>{const start=html.indexOf('function '+name+'('),end=html.indexOf('\nfunction ',start);return html.slice(start,end).replace(/\nasync $/,'');};
test('only an unavailable date returns a booking to fresh dates; contact, collection and work survive',async()=>{
 const state={step:5,form:{appointment_date:'2027-01-05',appointment_time:'08:00',technician:'Chris',customer_name:'Test',completion_deadline:'15:30',job_types:['MOT']}},b={};
 let refreshed=0, focused=0, alertText='';
 let body={code:'BOOKING_DATE_UNAVAILABLE',error:'That date has gone.'};
 const ctx={state,bookingSubmitting:false,document:{getElementById:id=>id==='send'?b:{focus(){focused++;}}},valid:()=>true,fullServiceSelected:()=>false,estimateHours:()=>1,bookingTotal:()=>({pence:6900}),crypto,AbortSignal,fetch:async()=>Response.json(body,{status:409}),fetchAvailability:async()=>{refreshed++;},render(){},alert:t=>alertText=t,liveServiceQuote(){},serviceExtraSelection(){},serviceExtraKind(){},brakeFluidChoice(){},estimateCost(){},serviceEngineSize(){},hasTyreAdvisory(){},isNevosEligibleVehicle(){},motOnlyBooking:()=>true};
 ctx.state.form.work_required='';
 vm.createContext(ctx);
 // The actual page functions are evaluated without timers, telemetry or an external backend.
 vm.runInContext('let bookingSubmission;async '+fn('sendBookingRequest')+'\n'+fn('clearBookingDate').split('\n')[0]+'\nasync '+fn('submit'),ctx);
 await ctx.submit();
 assert.equal(state.step,3);
 assert.equal(state.form.appointment_date,'');assert.equal(state.form.appointment_time,'');assert.equal(state.form.technician,'');
 assert.equal(state.form.customer_name,'Test');assert.equal(state.form.completion_deadline,'15:30');assert.deepEqual(state.form.job_types,['MOT']);
 assert.equal(refreshed,1);assert.equal(focused,1);assert.equal(alertText,'');
 body={error:'Your service price has expired or the service details have changed. Please review the service price and try again.'};state.step=5;
 await ctx.submit();
 assert.equal(state.step,5);assert.equal(refreshed,1);assert.match(alertText,/service price has expired/);
});
