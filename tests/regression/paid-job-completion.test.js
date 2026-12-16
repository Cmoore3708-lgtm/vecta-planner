import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentCompletionEvent,paymentCompletionStamp} from '../../lib/paid-job-completion.js';
import '../../public/js/vecta-invoice-save.js';
const {completePaid}=globalThis.VectaInvoiceSave;
const unpaid={id:'invoice',job_id:'job',registration:'QA12ABC',status:'saved',total:65,lines:[{}],updated_at:'2026-12-16T14:00:00Z'};
const paid={...unpaid,payment_method:'card',lines:[{invoice_paid_date:'2026-12-16'}],updated_at:'2026-12-16T15:00:00Z'};
const open={id:'job',booking_date:'2026-12-16',status:'booked',registration:'QA12 ABC',customer_note:'Documented work',mileage:24111};
function setup({job=open,invoices=[paid],paperwork=true,confirm=true}={}){
 const writes=[],notices=[],reads=[];
 const client={from(table){return {select(){return this},eq(){return this},limit(){return this},single(){return this},abortSignal(){reads.push(table);return Promise.resolve({data:table==='jobs'?job:invoices})}}}};
 return {writes,notices,reads,options:{client,now:()=>new Date('2026-12-16T15:30:00Z'),paperwork:async()=>paperwork,eligible:()=>true,complete:async (before,after)=>{writes.push([before,after]);return confirm;},notify:text=>notices.push(text)}};
}
test('confirmed full payment removes only the linked active job and preserves source data',async()=>{
 const case_=setup();
 assert.equal(await completePaid(unpaid,paid,case_.options),true);
 const [[before,after]]=case_.writes;
 assert.deepEqual(case_.reads,['invoices','jobs','invoices']);
 assert.equal(before.status,'booked');
 assert.equal(after.status,'completed');assert.equal(after.archived,true);
 assert.equal(after.booking_date,open.booking_date);assert.equal(after.mileage,open.mileage);
 assert.match(after.customer_note,/^Documented work/);assert.equal(paymentCompletionStamp(after),Date.parse(after.completed_at));
});
test('re-edits, partial, drafts, group invoices, conflicts and non-active jobs do not complete',async()=>{
 for(const [before,after,options] of [
  [paid,paid,{}],[unpaid,{...paid,status:'draft'},{}],[paid,unpaid,{}],[unpaid,{...paid,status:'part_paid'},{}],[unpaid,{...paid,fleet_month:'2026-12'},{}],
  [unpaid,paid,{job:{...open,registration:'QA34ABC'}}],[unpaid,paid,{job:{...open,status:'cancelled'}}],[unpaid,paid,{job:{...open,visit_presence:'collected'}}],[unpaid,paid,{job:{...open,archived:true}}],[unpaid,paid,{job:{...open,booking_date:'9999-01-01'}}],[unpaid,paid,{job:{...open,job_type:'MOT',customer_note:'[[MOT_TIME:16:30]]',drop_time:'09:00'}}],[unpaid,paid,{job:{...open,visit_presence:'missing',visit_presence_date:open.booking_date}}],[unpaid,paid,{invoices:[paid,{...unpaid,id:'duplicate'}]}],[unpaid,paid,{invoices:[unpaid]}],[unpaid,paid,{paperwork:false}]
 ]){
  const s=setup(options);assert.equal(await completePaid(before,after,s.options),false);assert.equal(s.writes.length,0);
  if(options.paperwork===false)assert.match(s.notices[0],/Payment is saved.*Do not record it again.*paperwork/);
 }
});
test('only matching payment completion notification is suppressed',()=>{
 const completed_at='2026-12-16T15:00:00Z';
 const job={...open,status:'completed',completed_at,customer_note:'[[VECTA_PAID_COMPLETION:'+completed_at+']]'}
 const event={kind:'booking_update',job_id:'job',message:'Workshop progress updated.',details:{status:'completed'},created_at:'2026-12-16T15:00:02Z'};
 assert.equal(paymentCompletionEvent(event,job),true);
 assert.equal(paymentCompletionEvent({...event,message:'Booked work updated.'},job),false);
 assert.equal(paymentCompletionEvent({...event,created_at:'2026-12-17T15:00:02Z'},job),false);
 assert.equal(paymentCompletionStamp({...job,completed_at:'2026-12-17T15:00:00Z'}),null);
});
