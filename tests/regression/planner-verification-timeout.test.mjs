import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const verification=html.slice(html.indexOf('async function vectaVerifyPlannerJobSaved('),html.indexOf('function plannerChangeIsCurrent('));
const job={id:'fixture',booking_date:'2026-12-22',technician:'Anyone',drop_time:'09:00',updated_at:'2026-12-22T12:00:00Z'};
const good={data:{...job,drop_time:'09:00:00'}};
function fixture(outcomes){
 const writes=[],reads=[],saves=[],syncs=[];
 let current=true;
 const ctx={navigator:{onLine:true},normaliseClock:v=>String(v||'').slice(0,5),plannerChangeIsCurrent:()=>current,
  vectaWithTimeout:async(promise,ms)=>{assert.equal(ms,12000);return promise},
  remoteClient:{from(){const q={select(){return q},eq(){return q},maybeSingle(){reads.push('read');const next=outcomes.shift();if(typeof next==='function')return next(()=>{current=false});return next instanceof Error?Promise.reject(next):Promise.resolve(next)},update(patch){writes.push(patch);return q}};return q}},
  upsertRemote:async(_t,j)=>saves.push(j.id),syncTaskFromMiniJob:j=>syncs.push(j.id)};
 ctx.window=ctx;vm.runInNewContext(fs.readFileSync(new URL('../../public/js/vecta-planner-rules.js',import.meta.url),'utf8'),ctx);
 vm.runInNewContext(verification,ctx);
 return {ctx,writes,reads,saves,syncs};
}
test('a late verification read does not reapply or discard an already-saved schedule',async()=>{
 const f=fixture([new Error('Planner save verification timed out after 12 seconds.'),good]);
 assert.equal(await f.ctx.vectaVerifyPlannerJobSaved({...job}),true);assert.equal(f.reads.length,2);assert.equal(f.writes.length,0);
});
test('a transient read error followed by confirmation still permits later jobs in a packed batch',async()=>{
 const f=fixture([{error:{message:'network'}},good,good]);
 await f.ctx.persistPlannerJobs([{...job},{...job,id:'second'}]);
 assert.deepEqual(f.saves,['fixture','second']);assert.deepEqual(f.syncs,['fixture','second']);assert.equal(f.writes.length,0);
});
test('three failed reads are never treated as confirmation and never trigger a blind rewrite',async()=>{
 const f=fixture([new Error('timeout'),{error:{message:'network'}},{data:null}]);
 await assert.rejects(f.ctx.vectaVerifyPlannerJobSaved({...job}),/could not confirm/);assert.equal(f.reads.length,3);assert.equal(f.writes.length,0);
});
test('superseded planner changes are not retried once the current edit changes',async()=>{
 const f=fixture([supersede=>{supersede();return Promise.reject(new Error('timeout'))}]);
 assert.equal(await f.ctx.vectaVerifyPlannerJobSaved({...job}),true);assert.equal(f.reads.length,1);assert.equal(f.writes.length,0);
});
test('a successful read showing an old value can still recover and confirm the original move',async()=>{
 const f=fixture([{data:{...job,drop_time:'10:00:00'}},good]);
 assert.equal(await f.ctx.vectaVerifyPlannerJobSaved({...job}),true);assert.equal(f.writes.length,1);assert.equal(f.writes[0].drop_time,'09:00');
});
test('persistent mismatch does not issue a final unverified write',async()=>{
 const stale={data:{...job,drop_time:'10:00:00'}},f=fixture([stale,stale,stale]);
 await assert.rejects(f.ctx.vectaVerifyPlannerJobSaved({...job}),/did not retain/);assert.equal(f.writes.length,2);
});

