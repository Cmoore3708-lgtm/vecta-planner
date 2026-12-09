import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const source=readFileSync('public/js/vecta-job-rules.js','utf8');
const html=readFileSync('index.html','utf8');
const old='old@example.invalid',fresh='new@example.invalid';
const car=(registration,contactEmail=fresh,fleetGroup='Nissan Pool Cars')=>({registration,contactEmail,fleetGroup});
function fixture({account='NMUK',type='Pool',mechanic=false,connected=true}={}){
 const requests=[],alerts=[];
 const window={VECTA_MECHANIC_DEPLOYMENT:mechanic,queueMicrotask,alert:m=>alerts.push(m)};
 vm.runInNewContext(source,{window,Event,AbortSignal});
 const fields={customer_account:account,nmuk_vehicle_type:type,registration:'QA00 AAA',customer_email:old,customer_email_link:'',pool_service_email:''};
 const nodes=Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,Object.assign(new EventTarget(),{value,isConnected:true})]));
 let link=old;
 nodes.customer_email.addEventListener('input',()=>{link=nodes.customer_email.value;});
 const client={from(table){assert.equal(table,'workshop_settings');return{
  select(columns){assert.equal(columns,'vehicles:value->vehicles');return this;},
  eq(column,id){assert.equal(column,'id');assert.equal(id,'fleet_state_v77');return this;},
  abortSignal(signal){assert.ok(signal instanceof AbortSignal);return this;},
  maybeSingle(){return new Promise(resolve=>requests.push(resolve));}
 };}};
 window.VectaJobRules.bindFleetContact({querySelector:selector=>nodes[selector.slice(5)]},()=>connected?client:null);
 function click(key){return nodes[key].dispatchEvent(new Event('click',{cancelable:true}));}
 function edit(key,value,event){nodes[key].value=value;nodes[key].dispatchEvent(new Event(event));}
 async function finish(rows,i=0){requests[i]({data:{vehicles:rows}});await new Promise(setImmediate);}
 return {nodes,requests,alerts,click,edit,finish,recipient:()=>link};
}

test('pool card and email link switch from stale cache to current fleet contact, without saving the job',async()=>{
 const f=fixture();assert.equal(f.nodes.customer_email.value,old);
 assert.equal(f.click('customer_email_link'),false);assert.equal(f.click('pool_service_email'),false);
 await f.finish([car('OTHER','other@example.invalid'),car('QA00AAA')]);
 assert.equal(f.nodes.customer_email.value,fresh);assert.equal(f.recipient(),fresh);
 assert.equal(f.click('customer_email_link'),true);assert.equal(f.click('pool_service_email'),true);
 f.nodes.customer_email.value=old; // A late local hydration must not revive the stale recipient.
 assert.equal(f.click('pool_service_email'),true);assert.equal(f.nodes.customer_email.value,fresh);
 assert.match(html,/bindFleetContact\?\.\(m,\(\)=>remoteClient\)/);
});

test('late lookup does not overwrite manual input, reused cards, or a different registration',async()=>{
 const manual=fixture();manual.edit('customer_email','typed@example.invalid','input');await manual.finish([car('QA00AAA')]);assert.equal(manual.recipient(),'typed@example.invalid');
 const changed=fixture();changed.edit('registration','QA00BBB','change');await Promise.resolve();
 await changed.finish([car('QA00AAA')]);assert.equal(changed.recipient(),old);
 await changed.finish([car('QA00BBB','second@example.invalid')],1);assert.equal(changed.recipient(),'second@example.invalid');
 const reused=fixture();reused.nodes.customer_email.isConnected=false;await reused.finish([car('QA00AAA')]);assert.equal(reused.recipient(),old);
});

test('failed, ambiguous and offline lookups do not open mail using a stale address',async()=>{
 const missing=fixture();await missing.finish([car('QA00BBB')]);assert.equal(missing.click('pool_service_email'),false);
 const differentGroup=fixture();await differentGroup.finish([car('QA00AAA',fresh,'Nissan Internal')]);assert.equal(differentGroup.click('customer_email_link'),false);
 const ambiguous=fixture();await ambiguous.finish([car('QA00AAA'),car('QA00AAA')]);assert.equal(ambiguous.click('customer_email_link'),false);
 const failed=fixture();failed.requests[0]({error:{code:'unavailable'}});await Promise.resolve();assert.equal(failed.click('customer_email_link'),false);
 const offline=fixture({connected:false});assert.equal(offline.click('customer_email_link'),false);
 offline.edit('customer_email',fresh,'input');assert.equal(offline.click('customer_email_link'),true);
});

test('no new contact lookup for staff, fleet tax, or mechanics',()=>{
 for(const options of [{account:'Staff'},{type:'POOL CAR TAX'},{mechanic:true}]){
  const f=fixture(options);assert.equal(f.requests.length,0);assert.equal(f.click('customer_email_link'),true);
 }
});

test('the current visible email repairs a stale mail link even when the input already matches',async()=>{
 const f=fixture();
 f.nodes.customer_email.value=fresh;
 assert.equal(f.recipient(),old);
 await f.finish([car('QA00AAA')]);
 assert.equal(f.recipient(),fresh);
});
