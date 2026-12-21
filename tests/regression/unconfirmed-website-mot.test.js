import test from 'node:test';
import assert from 'node:assert/strict';
import {londonDay,outstandingWebsiteMots} from '../../public/js/vecta-unconfirmed-mot.js';
import {motBookingStatus} from '../../public/js/vecta-mot-confirmations.js';
const now=Date.parse('2026-12-21T08:00Z');
const request=(override={})=>({id:'req1',registration:'ZZ00ABC',created_at:'2026-12-20T19:00:00Z',status:'awaiting_review',source:'Website booking',job_types:['Full Service','MOT'],preferred_date_1:'2026-12-22',...override});
const job=(override={})=>({id:'job1',website_request_id:'req1',status:'provisional',registration:'ZZ00ABC',booking_date:'2026-12-22',job_type:'Full Service || MOT',...override});
const candidates=(jobs=[],requests=[],events=[],time=now)=>outstandingWebsiteMots({jobs,requests,confirmation:j=>motBookingStatus(j,events,jobs)},time);

test('next London calendar day, not 24 hours; retains unresolved future work if app was closed',()=>{
 assert.equal(londonDay('2026-07-01T23:05:00Z'),'2026-07-02');
 const r=request({created_at:'2026-12-20T23:58:00Z'});
 assert.equal(candidates([], [r], [],Date.parse('2026-12-20T23:59Z')).length,0);
 assert.equal(candidates([], [r], [],Date.parse('2026-12-21T00:01Z'))[0].requestId,'req1');
 assert.equal(candidates([job()], [r], [],Date.parse('2026-12-22T08:00Z')).length,1);
 assert.equal(candidates([job()], [r], [],Date.parse('2026-12-23T08:00Z')).length,0);
});
test('combined MOT, provisional and already accepted bookings use the actual website timestamp',()=>{
 assert.equal(candidates([job()], [request()])[0].jobId,'job1');
 assert.equal(candidates([job({status:'booked',created_at:'2026-12-21T07:00Z'})],[request({status:'booked',job_id:'job1'})]).length,1);
 assert.equal(candidates([job({website_request_id:'',customer_note:'Website request ID: req1 || Website booking made: 2026-12-20T11:00:00Z ||'})]).length,1);
 assert.equal(candidates([job({website_request_id:'',created_at:'2026-12-20T11:00:00Z'})]).length,0);
 assert.equal(candidates([job({job_type:'Full Service',work_required:'MOT?'} )],[request()]).length,0);
});
test('regular planner time or internal customer confirmation is not MOT test-centre evidence',()=>{
 const j=job({status:'booked',technician:'Chris',drop_time:'10:00:00',customer_note:'[[MOT_TIME:10:00]]'});
 const r=request({confirmed_at:'2026-12-20T12:00:00Z',status:'booked',job_id:j.id});
 const e={job_id:j.id,registration:j.registration,date:j.booking_date,time:'10:00',reference:'ref',email_id:'email',received_at:'2026-12-20T21:00:00Z',state:'confirmed',allocation_status:'allocated'};
 assert.equal(candidates([j],[r]).length,1);
 assert.equal(candidates([j],[r],[e]).length,0);
 assert.equal(candidates([j],[r],[{...e,time:'10:30'}])[0].review,true);
 assert.equal(candidates([j],[r],[e,{...e,state:'cancelled',received_at:'2026-12-21T06:00:00Z'}])[0].review,true);
});
test('non-MOT, closed, deleted, terminal-linked and stale-date rows do not nag',()=>{
 for(const st of ['cancelled','canceled','declined','archived','deleted'])assert.equal(candidates([job()],[request({status:st})]).length,0,st);
 for(const st of ['quote','ready_to_invoice','completed','cancelled','deleted'])assert.equal(candidates([job({status:st})],[request()]).length,0,st);
 assert.equal(candidates([job({archived:true})],[request()]).length,0);
 assert.equal(candidates([job({customer_note:'[[VECTA_SOFT_DELETE:test]]'})],[request()]).length,0);
 assert.equal(candidates([], [request({job_id:'missing'})]).length,0);
 assert.equal(candidates([], [request({job_types:['Tyres']})]).length,0);
 assert.equal(candidates([], [request({source:'phone'})]).length,0);
 assert.equal(candidates([], [request({created_at:'unknown'})]).length,0);
});
