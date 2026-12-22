import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../../public/js/vecta-invoice-save.js',import.meta.url),'utf8');
const job={id:'job',registration:'QA12ABC',booking_date:'2026-12-22',status:'in_progress',work_required:'Full service',customer_note:'Customer instructions\n[[VECTA_INTERNAL_NOTES:first]]\n[[VECTA_INTERNAL_NOTES:second]]'};
const paid={id:'invoice',job_id:'job',registration:'QA12ABC',invoice_number:'TEST',total:140,status:'saved',payment_method:'card',lines:[{invoice_paid_date:'2026-12-22'}],updated_at:'2026-12-22T15:00:00Z'};
const unpaid={...paid,payment_method:'',lines:[{}]};
function fixture({record=job,invoice=paid,mechanic=false,paperwork=false}={}){
 const ctx={AbortSignal,Intl,Date,console,VECTA_MECHANIC_DEPLOYMENT:mechanic};ctx.window=ctx;vm.runInNewContext(source,ctx);
 const changes=[],warnings=[];const client={from(table){return {select(){return this},eq(){return this},limit(){return this},single(){return this},abortSignal(){return Promise.resolve({data:table==='jobs'?record:[invoice]})}}}};
 const options={client,eligible:()=>true,paperwork:async()=>paperwork,isMot:j=>String(j.job_type||'').includes('MOT'),confirmMot:()=>false,complete:async(before,next)=>{changes.push({before,next});return true},notify:m=>warnings.push(m),now:()=>new Date('2026-12-22T15:30:00Z')};
 return {actions:ctx.VectaInvoiceSave,options,changes,warnings};
}
test('manager full payment completes current job but keeps outstanding paperwork as a private note',async()=>{
 const f=fixture(),before=JSON.stringify(job);assert.equal(await f.actions.completePaid(unpaid,paid,f.options),true);assert.equal(f.changes.length,1);const n=f.changes[0].next;assert.equal(n.status,'completed');assert.equal(n.archived,true);assert.equal(n.work_required,'Full service');assert.match(n.customer_note,/Customer instructions/);const note=decodeURIComponent(n.customer_note.match(/\[\[VECTA_INTERNAL_NOTES:([^\]]*)\]\]/)[1]);assert.match(note,/first\nsecond\nClosed on payment/);assert.equal(n.mot_completed,undefined);assert.deepEqual(f.warnings,[]);assert.equal(JSON.stringify(job),before);
});
test('new paid invoice uses the same manager route while unpaid issuance and mechanics still require paperwork',async()=>{
 let f=fixture();assert.equal(await f.actions.completeIssued(paid,f.options),true);assert.match(f.changes[0].next.customer_note,/VECTA_PAID_COMPLETION/);
 f=fixture({invoice:unpaid});assert.equal(await f.actions.completeIssued(unpaid,f.options),false);assert.match(f.warnings[0],/Save the required paperwork/);assert.equal(f.changes.length,0);
 f=fixture({mechanic:true});assert.equal(await f.actions.completePaid(unpaid,paid,f.options),false);assert.match(f.warnings[0],/Save the required paperwork/);
});
test('future, missing and unfinished MOT visits remain on planner, without duplicate payment or invented paperwork',async()=>{
 for(const record of [{...job,booking_date:'2026-12-23'},{...job,visit_presence:'missing',visit_presence_date:job.booking_date},{...job,job_type:'MOT',mot_completed:false,mot_completion_confirmed:true},{...job,job_type:'MOT',customer_note:'[[MOT_TIME:16:00]]'}]){const f=fixture({record});assert.equal(await f.actions.completePaid(unpaid,paid,f.options),false);assert.equal(f.changes.length,0);}
 for(const i of [{...paid,status:'part_paid'},{...paid,status:'void'},{...paid,fleet_month:'2026-12'}]){const f=fixture({invoice:i});assert.equal(await f.actions.completePaid(unpaid,i,f.options),false);assert.equal(f.changes.length,0);}
 const f=fixture();assert.equal(await f.actions.completePaid(paid,paid,f.options),false);assert.equal(f.changes.length,0);
});
