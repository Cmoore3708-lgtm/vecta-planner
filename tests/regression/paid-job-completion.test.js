import test from 'node:test';
import assert from 'node:assert/strict';
import {paymentCompletionEvent,paymentCompletionStamp} from '../../lib/paid-job-completion.js';
import '../../public/js/vecta-invoice-save.js';
const {completePaid,completeIssued}=globalThis.VectaInvoiceSave;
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
  [unpaid,paid,{job:{...open,registration:'QA34ABC'}}],[unpaid,paid,{job:{...open,status:'cancelled'}}],[unpaid,paid,{job:{...open,visit_presence:'collected'}}],[unpaid,paid,{job:{...open,archived:true}}],[unpaid,paid,{job:{...open,booking_date:'9999-01-01'}}],[unpaid,paid,{job:{...open,job_type:'MOT',customer_note:'[[MOT_TIME:16:30]]',drop_time:'09:00'}}],[unpaid,paid,{job:{...open,visit_presence:'missing',visit_presence_date:open.booking_date}}],[unpaid,paid,{invoices:[paid,{...unpaid,id:'duplicate'}]}],[unpaid,paid,{invoices:[unpaid]}]
 ]){
  const s=setup(options);assert.equal(await completePaid(before,after,s.options),false);assert.equal(s.writes.length,0);
 }
});
test('same-day MOT payment never substitutes for completed work',async()=>{
 const base={...open,job_type:'MOT',customer_note:'[[MOT_TIME:14:30]]'};
 for(const status of ['booked','arrived','in_progress']){
  for(const [time,asks] of [['14:29',0],['14:30',1],['15:15',1]]){
   const s=setup({job:{...base,status}}),prompts=[];
   s.options.now=()=>new Date('2026-12-16T'+time+':00Z');
   s.options.confirmMot=job=>{prompts.push(job);return false;};
   assert.equal(await completePaid(unpaid,paid,s.options),false,status+' at '+time);
   assert.equal(s.writes.length,0);
   assert.equal(prompts.length,asks);
   assert.equal(s.notices.length,asks?0:1);
  }
 }
 const oldMorningSlot=setup({job:{...base,status:'arrived',customer_note:'[[MOT_TIME:9:30]]'}});
 oldMorningSlot.options.now=()=>new Date('2026-12-16T09:29:00Z');
 oldMorningSlot.options.confirmMot=()=>assert.fail('An unfinished legacy slot must not prompt early');
 assert.equal(await completePaid(unpaid,paid,oldMorningSlot.options),false);
 const verified=setup({job:{...base,mot_completion_confirmed:true,mot_completed:true}});
 verified.options.confirmMot=()=>assert.fail('Recorded test completion must not prompt again');
 assert.equal(await completePaid(unpaid,paid,verified.options),true);
 const handover=setup({job:{...base,status:'in_progress'}});
 handover.options.confirmMot=job=>job.id===paid.job_id;
 assert.equal(await completePaid(unpaid,paid,handover.options),true);
 const noPaperwork=setup({job:base,paperwork:false});
 let confirms=0;noPaperwork.options.confirmMot=()=>{confirms++;return false;};
 assert.equal(await completePaid(unpaid,paid,noPaperwork.options),false);assert.equal(confirms,1);assert.equal(noPaperwork.writes.length,0);
 const manager=setup({job:base,paperwork:false});manager.options.confirmMot=()=>true;
 assert.equal(await completePaid(unpaid,paid,manager.options),true);assert.match(decodeURIComponent(manager.writes[0][1].customer_note),/Closed on payment before required paperwork was verified/);
});

test('creating a verified invoice completes an eligible job without recording payment',async()=>{
 const issued={...unpaid,invoice_number:'QA-8891',payment_method:'',source:'workshop_early'};
 const good=setup({invoices:[issued]});
 assert.equal(await completeIssued(issued,good.options),true);
 const after=good.writes[0][1];
 assert.equal(after.status,'completed');
 assert.equal(paymentCompletionStamp(after),Date.parse(after.completed_at));
 assert.match(after.customer_note,/VECTA_INVOICE_COMPLETION/);
 assert.equal(issued.payment_method,'');
 for(const options of [
  {job:{...open,booking_date:'2026-12-17'}},{job:{...open,status:'cancelled'}},
  {job:{...open,visit_presence:'missing',visit_presence_date:open.booking_date}},
  {job:{...open,job_type:'MOT',customer_note:'[[MOT_TIME:16:30]]'}},{paperwork:false}
 ]){
  const s=setup({invoices:[issued],...options});
  assert.equal(await completeIssued(issued,s.options),false);
  assert.equal(s.writes.length,0);
 }
 for(const inv of [{...issued,status:'draft'},{...issued,status:'void'}, {...issued,invoice_number:''},{...issued,fleet_job_ids:['group']} ]){
  const s=setup({invoices:[inv]});
  assert.equal(await completeIssued(inv,s.options),false);
  assert.equal(s.writes.length,0);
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
