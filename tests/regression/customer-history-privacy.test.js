import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/customer-history.js';
import progressHandler from '../../lib/job-progress-handler.js';
import {garageHash} from '../../lib/customer-garage-auth.js';
function res(){return {statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.statusCode=n;return this},json(v){this.body=v;return this}}}
test('legacy returning customer lookup requires verified cookie, even with exact contact and plate',async()=>{
 const oldFetch=global.fetch,oldEnv={...process.env};Object.assign(process.env,{SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test',VERCEL_ENV:'production'});delete process.env.VITE_SUPABASE_URL;
 const token='s'.repeat(43),account={id:'11111111-1111-4111-8111-111111111111',email:'test@example.com',name:'Customer',phone:'07700900123'};
 const calls=[];global.fetch=async url=>{
  calls.push(url);const u=new URL(url),table=u.pathname.split('/').pop();
  let rows=[];
  if(table==='customer_garage_sessions'&&u.searchParams.get('token_hash')==='eq.'+garageHash(token))rows=[{account_id:account.id,expires_at:'2099-01-01T00:00:00Z'}];
  if(table==='customer_garage_accounts')rows=[account];
  return new Response(JSON.stringify(rows));
 };
 const call=async({cookie='',contact='test@example.com',registration='AB12 CDE',origin='https://www.vectamotors.co.uk'}={})=>{const r=res();await handler({method:'POST',headers:{origin,host:'www.vectamotors.co.uk',cookie},body:{registration,contact}},r);return r;};
 try{
  const anonymous=await call();assert.equal(anonymous.statusCode,401);assert.equal(calls.length,0);assert.deepEqual(anonymous.body,{found:false});
  const cross=await call({cookie:'__Host-vecta-customer='+token,origin:'https://bad.example'});assert.equal(cross.statusCode,403);assert.equal(calls.length,0);
  const valid=await call({cookie:'__Host-vecta-customer='+token});assert.equal(valid.statusCode,200);assert.deepEqual(valid.body.customer,{name:account.name,phone:account.phone,email:account.email});assert.equal(valid.headers['Cache-Control'],'no-store');assert.equal('recentJobs' in valid.body,false);
  const wrong=await call({cookie:'__Host-vecta-customer='+token,contact:'other@example.com'});assert.equal(wrong.statusCode,404);assert.deepEqual(wrong.body,{found:false});
  const bad=await call({cookie:'__Host-vecta-customer='+token,contact:'abc'});assert.equal(bad.statusCode,400);
  const direct=async cookie=>{const r=res();await progressHandler({method:'POST',headers:{origin:'https://www.vectamotors.co.uk',host:'www.vectamotors.co.uk','content-type':'application/json',cookie},body:{action:'garage-booking-details',session:'cookie',registration:'ZZ99ZZZ',email:'other@example.com'}},r);return r;};
  const noSession=await direct('');assert.equal(noSession.statusCode,401);assert.equal('profile' in noSession.body,false);
  const ownSession=await direct('__Host-vecta-customer='+token);assert.equal(ownSession.statusCode,200);assert.equal(ownSession.body.profile.email,account.email);assert.equal(ownSession.body.registration,'ZZ99ZZZ');assert.equal(ownSession.headers['Cache-Control'],'no-store');

 }finally{global.fetch=oldFetch;process.env=oldEnv}
});
