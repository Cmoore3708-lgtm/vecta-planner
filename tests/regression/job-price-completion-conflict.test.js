import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const start=html.indexOf('function vectaSameRemoteJobField(');
const end=html.indexOf('\nvar VECTA_MISSING_COLUMNS_KEY',start);
assert.ok(start>0&&end>start);
const source=html.slice(start,end);
const id='4e60846a-957d-4d61-a2f6-013b08fca0f4';

async function check(previous,remote,draft){
  let adopted=0;
  const context={console,remoteClient:{from(){return {select(){return {eq(){return {limit:async()=>({data:[remote]})}}}}}}},
    fromRemote:x=>x,isUuid:()=>true,jobCompletionEvidence:x=>x.status==='completed',
    vectaJobHasFinancialValue:x=>Number(x.amount_quoted||0)>0,vectaUndoStamp:()=>'',
    vectaAdoptRemoteJob:()=>{adopted++}};
  vm.runInNewContext(source,context);
  const result=await context.vectaGuardJobUpsert(draft,{expectedRemoteUpdatedAt:previous.updated_at,expectedRemoteRow:previous});
  return {allow:result.allow,adopted};
}

function rebase(previous,remote,draft){
  const context={jobCompletionEvidence:x=>x.status==='completed'||!!x.archived||!!x.completed_at,vectaUndoStamp:()=>0};
  context.window=context;vm.runInNewContext(fs.readFileSync(new URL('../../public/js/vecta-job-rules.js',import.meta.url),'utf8'),context);
  vm.runInNewContext(source,context);
  return context.vectaRebaseJobDraft(draft,previous,remote);
}

test('a newer timestamp alone does not prevent completing the confirmed card',async()=>{
  const previous={id,status:'work_complete',amount_quoted:30,updated_at:'2026-09-29T10:28:59Z'};
  const remote={...previous,updated_at:'2026-09-29T10:40:00Z'};
  assert.deepEqual(await check(previous,remote,{...previous,status:'completed',completed_at:'2026-09-29T10:41:00Z',updated_at:'2026-09-29T10:41:00Z'}),{allow:true,adopted:0});
});

test('an amended £238 invoice price is accepted against the unchanged £160 cloud card',async()=>{
  const previous={id,status:'booked',amount_quoted:160,updated_at:'2026-09-29T10:28:15Z'};
  const remote={...previous,updated_at:'2026-09-29T10:28:18Z'};
  const draft={...previous,amount_quoted:238,status:'ready_to_invoice',updated_at:'2026-09-29T12:28:00Z'};
  assert.deepEqual(await check(previous,remote,draft),{allow:true,adopted:0});
  assert.deepEqual(await check(draft,remote,draft),{allow:false,adopted:1});
});

test('a price already saved on the server can be completed from the same draft',async()=>{
  const previous={id,status:'work_complete',amount_quoted:30,updated_at:'2026-09-29T10:28:59Z'};
  const remote={...previous,amount_quoted:35,updated_at:'2026-09-29T10:40:00Z'};
  assert.deepEqual(await check(previous,remote,{...previous,amount_quoted:35,status:'completed',updated_at:'2026-09-29T10:41:00Z'}),{allow:true,adopted:0});
});

test('a different server price still blocks completion and adopts the cloud row',async()=>{
  const previous={id,status:'work_complete',amount_quoted:30,updated_at:'2026-09-29T10:28:59Z'};
  const remote={...previous,amount_quoted:40,updated_at:'2026-09-29T10:40:00Z'};
  assert.deepEqual(await check(previous,remote,{...previous,amount_quoted:35,status:'completed',updated_at:'2026-09-29T10:41:00Z'}),{allow:false,adopted:1});
});

test('a server edit to another persisted field cannot be overwritten',async()=>{
  const previous={id,status:'work_complete',amount_quoted:30,technician_notes:'',updated_at:'2026-09-29T10:28:59Z'};
  const remote={...previous,technician_notes:'Mechanic added a finding',updated_at:'2026-09-29T10:40:00Z'};
  assert.deepEqual(await check(previous,remote,{...previous,status:'completed',updated_at:'2026-09-29T10:41:00Z'}),{allow:false,adopted:1});
});

test('completion keeps a newer unrelated server field without changing the price',()=>{
  const previous={id,status:'work_complete',amount_quoted:30,technician_notes:'',updated_at:'2026-09-29T10:28:59Z'};
  const remote={...previous,technician_notes:'Mechanic finding',updated_at:'2026-09-29T10:40:00Z'};
  const draft={...previous,status:'completed',archived:true,completed_at:'2026-09-29T10:41:00Z',updated_at:'2026-09-29T10:41:00Z'};
  const merged=rebase(previous,remote,draft);
  assert.equal(merged.technician_notes,'Mechanic finding');
  assert.equal(merged.amount_quoted,30);
  assert.equal(merged.status,'completed');
});

test('completion retains the server price-revision audit marker',()=>{
  const note='[[VECTA_PRIVATE_PRICING:example]]';
  const previous={id,status:'work_complete',amount_quoted:30,customer_note:note};
  const remote={...previous,customer_note:note+'\n[[VECTA_PRICE_REVISED:2026-09-29T10:28:58Z]]'};
  const draft={...previous,status:'completed',customer_note:note+'\n[[VECTA_WORK_COMPLETED:2026-09-29T10:41:00Z]]'};
  const merged=rebase(previous,remote,draft);
  assert.match(merged.customer_note,/VECTA_PRICE_REVISED/);
  assert.match(merged.customer_note,/VECTA_WORK_COMPLETED/);
});

test('completion never rebases a different server price or a competing local note edit',()=>{
  const previous={id,status:'work_complete',amount_quoted:30,customer_note:'original'};
  const draft={...previous,status:'completed',customer_note:'original\n[[VECTA_WORK_COMPLETED:2026-09-29T10:41:00Z]]'};
  assert.equal(rebase(previous,{...previous,amount_quoted:40},draft),null);
  assert.equal(rebase(previous,{...previous,customer_note:'changed instructions'},{...draft,customer_note:'edited locally\n[[VECTA_WORK_COMPLETED:2026-09-29T10:41:00Z]]'}),null);
});

test('MTC 3 completion preserves newer cloud parts and time despite editor marker reordering',()=>{
  const price='[[VECTA_PRIVATE_PRICING:price70]]';
  const partsOld='[[JOB_PARTS_URI:ordered]]',partsNew='[[JOB_PARTS_URI:arrived]]';
  const previous={id,status:'booked',amount_quoted:70,drop_time:'12:45',customer_note:`${price}\n${partsOld}\n[[PARTS_STATUS:Awaiting parts]]`};
  const remote={...previous,drop_time:'13:00:00',customer_note:`${price}\n${partsNew}\n[[PARTS_STATUS:Parts here]]`};
  const draft={...previous,status:'completed',drop_time:'12:45',customer_note:`${partsOld} ${price}\n[[PARTS_STATUS:Awaiting parts]]\n[[VECTA_WORK_COMPLETED:2026-09-29T13:29:00Z]]`};
  const merged=rebase(previous,remote,draft);
  assert.equal(merged.status,'completed');
  assert.equal(merged.amount_quoted,70);
  assert.equal(merged.drop_time,'13:00:00');
  assert.match(merged.customer_note,/JOB_PARTS_URI:arrived/);
  assert.match(merged.customer_note,/PARTS_STATUS:Parts here/);
  assert.match(merged.customer_note,/VECTA_WORK_COMPLETED:2026-09-29T13:29:00Z/);
});

test('ready to invoice keeps an untouched newer cloud note and time',()=>{
  const previous={id,status:'booked',amount_quoted:70,drop_time:'12:45',customer_note:'[[PARTS_STATUS:Awaiting parts]]'};
  const remote={...previous,drop_time:'13:00:00',customer_note:'[[PARTS_STATUS:Parts here]]'};
  const draft={...previous,status:'ready_to_invoice',updated_at:'2026-09-29T14:00:00Z'};
  const merged=rebase(previous,remote,draft);
  assert.equal(merged.status,'ready_to_invoice');
  assert.equal(merged.drop_time,'13:00:00');
  assert.equal(merged.customer_note,remote.customer_note);
  assert.equal(rebase(previous,{...remote,amount_quoted:80},draft),null);
  assert.equal(rebase(previous,{...remote,status:'completed',archived:true},draft),null);
});


test('completion reconciles independent note markers and immutable portal snapshot',()=>{
 const note='Previous customer instruction\n[[PARTS_STATUS:Awaiting parts]]\n[[VECTA_PRIVATE_PRICING:example]]';
 const previous={id,status:'booked',amount_quoted:169,customer_note:note,portal_original:null};
 const remote={...previous,customer_note:note+'\n[[VECTA_PORTAL_PREFERENCES:{"parts":"mid_range"}]]',portal_original:{work_required:'original'}};
 const draft={...previous,status:'completed',customer_note:note+'\n[[VECTA_BOOKING_TIME:next]]\n[[VECTA_WORK_COMPLETED:2026-12-22T15:00:00Z]]',portal_original:{work_required:'local stale'}};
 const merged=rebase(previous,remote,draft);assert.equal(merged.status,'completed');assert.equal(merged.portal_original.work_required,'original');assert.match(merged.customer_note,/VECTA_PORTAL_PREFERENCES/);assert.match(merged.customer_note,/VECTA_BOOKING_TIME:next/);assert.match(merged.customer_note,/VECTA_WORK_COMPLETED:2026-12-22T15:00:00Z/);assert.match(merged.customer_note,/Previous customer instruction/);
 assert.equal(rebase(previous,{...remote,amount_quoted:180},draft),null);
 assert.equal(rebase(previous,{...remote,status:'cancelled'},draft),null);
 assert.equal(rebase(previous,{...remote,status:'completed',archived:true},draft),null);
 assert.equal(rebase(previous,remote,{...draft,status:'booked'}),null);
 assert.equal(rebase(previous,remote,{...draft,customer_note:'Different customer note\n'+draft.customer_note}),null);
 assert.equal(rebase(previous,{...remote,customer_note:remote.customer_note.replace('Awaiting parts','Parts here')},{...draft,customer_note:draft.customer_note+'\n[[JOB_PARTS_URI:changed]]'}),null);
});
