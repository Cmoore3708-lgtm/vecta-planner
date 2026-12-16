import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const html=fs.readFileSync('index.html','utf8');
const slice=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
const source=slice('function canCompleteFromInvoice','function openInvoice(id,preset)')+
             slice('async function saveInvoiceBase','/* Finalise the Vehicle Tax ledger');
function setup({status='in_progress',saved=false}={}){
 const job={id:'job',registration:'AB12CDE',status,archived:false};
 const invoice={id:'invoice',job_id:job.id,registration:'AB12 CDE',invoice_number:'TEST-8'};
 const action={disabled:false,textContent:'Save invoice only'},completeAction={disabled:false};
 const calls=[];
 let ctx;
 const read={select(fields){assert.equal(fields,'*');return this},eq(key,id){assert.equal(key,'id');assert.equal(id,job.id);return this},single(){calls.push('read-job');return {data:job}}};
 ctx={app:{jobs:[job],invoices:saved?[invoice]:[],settings:{}},window:{},navigator:{onLine:true},remoteClient:{from(table){assert.equal(table,'jobs');return read}},
   alert:m=>calls.push(m),openJobModal:id=>calls.push('open:'+id),fromRemote:x=>x,vectaAdoptRemoteJob:()=>calls.push('adopt'),
   vectaWithTimeout:v=>v,normReg:s=>s.replaceAll(' ',''),isVehicleTaxJob:j=>j.tax===true,vectaJobIsDeletedForLists:j=>j.deleted===true,
   jobCompletionEvidence:j=>j.status==='completed'||j.archived||!!j.completed_at,
   closeModals:()=>calls.push('close'),invoiceReturnAfterSave:()=>calls.push('return'),
   gatherInvoice:()=>invoice,savedInvoiceForJobId:()=>null,nextInvoiceSequence:()=>2,
   vectaSaveInvoiceRowConfirmed:async(_,isNew)=>{calls.push(isNew?'create':'edit');assert.equal(job.status,status);},
   completePaidJob:async(before,after,issued)=>{assert.ok(ctx.app.invoices.includes(after));assert.equal(issued,true);calls.push("complete-new");},
   persistInvoicePaymentMethod:async()=>true,persistMainSettings:async()=>true,saveLocal(){},financeDashboardCache:{},console:{error(){}},
   document:{getElementById(id){return {saveInvoice:action,completeInvoiceJob:completeAction,markComplete:{onclick:async(...args)=>{calls.push(args);return true}}}[id]}},
   saveInvoice:id=>ctx.saveInvoiceBase(id)};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,job,invoice,action,completeAction,calls,read};
}
test('only a linked open workshop job gets both buttons, never monthly, deleted, cancelled, tax or completed jobs',()=>{
 const {ctx,job,invoice}=setup();
 assert.equal(ctx.canCompleteFromInvoice(invoice,job),true);
 for(const item of [{...invoice,job_id:''},{...invoice,fleet_month:'2026-11'},{...invoice,source:'vehicle_tax_eom'}])assert.equal(ctx.canCompleteFromInvoice(item,job),false);
 for(const item of [{...job,status:'completed'},{...job,status:'provisional'},{...job,status:'cancelled'},{...job,deleted:true},{...job,tax:true}])assert.equal(ctx.canCompleteFromInvoice(invoice,item),false);
 assert.match(html,/id="saveInvoice">[^\n]*Save invoice only[^\n]*id="completeInvoiceJob">Save &amp; complete/);
 assert.match(html,/completeInvoiceJob\.onclick=function\(\)\{return saveInvoiceAndComplete\(inv.id\)\}/);
});
test('a new invoice attempts completion only after confirmed save',async()=>{
 const {ctx,job,invoice,calls}=setup({status:'work_complete'});
 const before={...job};
 assert.equal(await ctx.saveInvoiceBase(invoice.id),true);
 assert.deepEqual(job,before);
 assert.equal(invoice.source,'workshop_early');
 assert.deepEqual(calls,['create','complete-new','close','return']);
});
test('save & complete confirms the invoice first, then runs the existing completion flow with cloud required and without messaging',async()=>{
 const {ctx,invoice,calls}=setup({saved:true});
 assert.equal(await ctx.saveInvoiceAndComplete(invoice.id),true);
 assert.deepEqual(calls,['edit','close','return','read-job','adopt','open:job',[null,false,true]]);
 assert.match(html,/arguments\[2\]===true\?completeNmukJobAndNotify\(j.id,false,\{requireCloud:true\}\)/);
});
test('failed invoice confirmation cannot complete and both save buttons recover',async()=>{
 const {ctx,invoice,job,action,completeAction,calls}=setup();
 ctx.vectaSaveInvoiceRowConfirmed=async()=>{throw Error('offline')};
 assert.equal(await ctx.saveInvoiceBase(invoice.id),false);
 assert.equal(ctx.app.invoices.length,0);
 assert.equal(job.status,'in_progress');
 assert.equal(action.disabled,false);
 assert.equal(action.textContent,'Save invoice only');
 assert.equal(completeAction.disabled,false);
 assert.equal(calls.length,1);
 assert.match(calls[0],/invoice save could not be confirmed/i);
});
test('after a confirmed invoice, changed or blocked jobs are not treated as complete and no second invoice is created',async()=>{
 const {ctx,invoice,job,calls,read}=setup({saved:true});
 read.single=()=>({data:{...job,status:'cancelled'}});
 assert.equal(await ctx.saveInvoiceAndComplete(invoice.id),false);
 assert.equal(ctx.app.invoices.length,1);
 assert.equal(calls.includes('open:job'),false);
 assert.match(calls.at(-1),/invoice is saved.*completion was not confirmed/i);
});
