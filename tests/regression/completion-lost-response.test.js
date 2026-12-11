import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const sources=['vectaSameRemoteJobField','vectaCompletionResponseLost','vectaReadBackSavedJob','upsertRemote','syncSavedJobBundleInBackground'].map(name=>{
 const begin=html.indexOf('function '+name+'('),start=html.slice(begin-6,begin)==='async '?begin-6:begin;
 return html.slice(start,html.indexOf('\n}',begin)+2);
}).join('\n');
const id='81001010-1010-4010-a010-101010101010';
const base={id,registration:'QA12ABC',status:'completed',archived:true,completed_at:'2026-12-10T14:22:25.408Z',updated_at:'2026-12-10T14:22:24.641Z',created_at:'2026-12-10T14:22:24.639Z',booking_date:'2026-12-10',drop_time:'08:00',work_required:'Check rattle',customer_note:'Priced work',amount_quoted:90,technician:'Alfie'};
function setup({write='lost',rowEdit=null,missFirst=false,ledgerFails=false,already=false}={}){
 let row=already?{...base}:null;
 const effects=[];
 const read=()=>{effects.push('verify');if(missFirst&&effects.filter(x=>x==='verify').length===1)return {error:{message:'Network error'}};return {data:row?[row]:[]}};
 const ctx={app:{jobs:[]},window:{},navigator:{onLine:true},console:{warn(){},error(){}},VECTA_AUDIT_PREVIEW:false,isUuid:()=>true,vectaPendingSync:()=>[],
  vectaGuardJobUpsert:async()=>({allow:true,remote:already?row:null}),vectaStripKnownMissingColumns:(_,x)=>x,
  schemaColumnFromError:()=>'',shouldQueueRemoteFailure:()=>false,updateConnectivityUI(){},saveLocal(){},setTimeout(){},
  vectaJobHasFinancialValue:()=>true,jobCompletionEvidence:()=>true,vectaWithTimeout:async x=>x,
  vectaWriteTerminalJobState:async()=>{effects.push('ledger');if(ledgerFails)throw Error('Secondary connection lost');return true;},
  vectaProtectJobSnapshot:async()=>{effects.push('backup');return true;},rememberJobCustomer:async()=>{},persistMainSettings:async()=>{},
  remoteClient:{from(table){assert.equal(table,'jobs');return {
   select:()=>({eq:(_,key)=>{assert.equal(key,id);return {limit:async()=>read()}}}),
   upsert(data){return {select:async()=>{
    effects.push('write');
    if(write==='reject')return {status:400,error:{code:'23514',message:'Rejected by server'}};
    if(write==='noCommit')return {status:0,error:{message:'TypeError: Load failed'}};
    row={...data,job_number:45398,completed_at:data.completed_at?.replace('Z','+00:00'),updated_at:data.updated_at.replace('Z','+00:00'),created_at:data.created_at.replace('Z','+00:00'),drop_time:'08:00:00',...rowEdit};
    if(write==='throw')throw new TypeError('Load failed');
    if(write==='lost')return {status:0,error:{message:'TypeError: Load failed'}};
    return {data:[row]};
   }}}};}}};
 vm.runInNewContext(fs.readFileSync('public/js/vecta-job-rules.js','utf8'),ctx);
 vm.runInNewContext(sources,ctx);
 return {effects,ctx,run:(options)=>ctx.syncSavedJobBundleInBackground({...base},null,null,options)};
}
test('an iPhone connection drop after insert is recovered by exact same-ID read without a second write',async()=>{
 for(const write of ['lost','throw']){
  const {effects,run}=setup({write,missFirst:true});let confirmed;
  assert.equal(await run({onConfirmedCompletion:row=>confirmed=row}),true);
  assert.equal(confirmed.job_number,45398);
  assert.deepEqual(effects,['write','verify','verify','ledger','backup']);
 }
});
test('no confirmation or downstream write when the read shows wrong work, price, status or completion timestamp',async()=>{
 for(const rowEdit of [{work_required:'Different work'},{amount_quoted:91},{status:'booked'},{completed_at:'2026-12-10T14:22:25.409Z'},{updated_at:'2026-12-10T14:23:00Z'}]){
  const {effects,run}=setup({rowEdit});assert.equal(await run(),false);
  assert.deepEqual(effects,['write','verify','verify']);
 }
});
test('a server rejection or duplicate create does not get treated as a lost response',async()=>{
 for(const params of [{write:'reject'},{already:true}]){
  const {effects,run}=setup(params);assert.equal(await run(),false);
  assert.deepEqual(effects,params.already?[]:['write']);
 }
 const {effects,run,ctx}=setup({write:'noCommit'});assert.equal(await run(),false);
 assert.match(ctx.window.__vectaLastJobSaveFailure,/Keep this card open/);
 assert.deepEqual(effects,['write','verify','verify']);
});
test('a secondary failure cannot change the confirmed job outcome or skip its backup attempt',async()=>{
 const {effects,run}=setup({write:'ok',ledgerFails:true});
 assert.equal(await run(),true);assert.deepEqual(effects,['write','ledger','backup']);
});

test('an ordinary booking save verifies a lost response without publishing completion',async()=>{
 const {effects,ctx}=setup();
 const edit={...base,status:'booked',archived:false,completed_at:null};
 ctx.vectaJobHasFinancialValue=()=>false;
 assert.equal(await ctx.syncSavedJobBundleInBackground(edit,null,null),true);
 assert.deepEqual(effects,['write','verify']);
});

test('a confirmed booking is not reported as unsaved when a secondary snapshot fails',async()=>{
 const {ctx,effects}=setup({write:'ok'});
 ctx.vectaProtectJobSnapshot=async()=>{effects.push('backup');throw Error('Backup unavailable');};
 assert.equal(await ctx.syncSavedJobBundleInBackground({...base,status:'booked',archived:false,completed_at:null},null,null),true);
 assert.deepEqual(effects,['write','backup']);
});

test('completion starts independent follow-ups together after readback, then returns only when they settle',async()=>{
 const {effects,run,ctx}=setup({write:'ok'});const releases=[];
 for(const [name,step] of [['vectaWriteTerminalJobState','ledger'],['vectaProtectJobSnapshot','backup'],['rememberJobCustomer','customer'],['persistMainSettings','settings']]){
  ctx[name]=()=>{effects.push(step);return new Promise(resolve=>releases.push(resolve));};
 }
 let finished=false;const completion=run({onConfirmedCompletion:()=>effects.push('confirmed')}).then(result=>{finished=true;return result;});
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(effects,['write','confirmed','ledger','backup','customer','settings']);
 assert.equal(finished,false);releases.forEach(resolve=>resolve(true));assert.equal(await completion,true);
});
