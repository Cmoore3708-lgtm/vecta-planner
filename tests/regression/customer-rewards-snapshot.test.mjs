import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const read=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const src=read('public/app/garage.js');
const slice=(a,b)=>{const start=src.indexOf(a),end=src.indexOf(b,start+1);assert.ok(start>=0&&end>start,'exact portal function anchors');return src.slice(start,end);};
const apiSource=slice(' async function api(',' async function run(');
const refreshSource=slice(' async function refreshLoyalty(',' async function rewards()');
const reward=(n,available=n,email='a@example.invalid')=>({account_email:email,redemption_enabled:true,earned_bonus_pence:n,paid_spend_pence:n*20,available_pence:available,pending_bookings:[],payments:[]});
function harness(){
 const reads=[],painted=[],field={value:''};
 let context;
 const scope={reads,painted,field,AbortSignal:{timeout:()=>undefined},navigator:{onLine:true},localStorage:{removeItem(){}},fetch(url,options){const body=JSON.parse(options.body);assert.equal(url,'/api/job-progress');assert.equal(body.action,'garage-rewards');return new Promise(resolve=>reads.push({body,release(data,status=200){resolve({ok:status===200,status,json:async()=>data});}}));}};
 context=runInNewContext(`
 let session='cookie',garage={email:'a@example.invalid'},loyalty=null,loyaltyRequest=0,loyaltyAccepted=0,loyaltyGeneration=0,requestedCredit=0,signouts=0,key='fixture';
 const $=()=>field;
 function showSignedOut(){signouts++;loyaltyGeneration++;loyaltyAccepted=++loyaltyRequest;garage=null;loyalty=null;}
 const renderLoyalty=()=>painted.push(['sticky',loyalty]);
 const renderPortalHero=()=>painted.push(['hero',loyalty]);
 const renderRewards=data=>painted.push(['details',data]);
 ${apiSource}
 ${refreshSource}
 ({refresh:refreshLoyalty,get loyalty(){return loyalty;},get requestedCredit(){return requestedCredit;},get signouts(){return signouts;},setCredit(v){requestedCredit=v;field.value=String(v/100);},switchAccount(){loyaltyGeneration++;loyaltyAccepted=++loyaltyRequest;garage={email:'b@example.invalid'};loyalty=null;}});
 `,scope);
 return {...context,context,reads,painted,field};
}
test('both deployed garage script copies stay byte-identical',()=>assert.equal(src,read('website/app/garage.js')));
test('later accepted success is rendered consistently, older response cannot overwrite it',async()=>{
 const {context:c,reads,painted}=harness();
 const earlier=c.refresh(),later=c.refresh();assert.equal(reads[1].body.expected_account_email,'a@example.invalid');
 reads[1].release(reward(1025,600));await later;
 reads[0].release(reward(600,100));await earlier;
 assert.equal(c.loyalty.available_pence,600);assert.equal(painted.length,3);for(const [,data] of painted)assert.equal(data,c.loyalty);
});
test('newer failure/malformed snapshot cannot suppress a valid earlier response',async()=>{
 const {context:c,reads}=harness();const older=c.refresh(),newer=c.refresh();
 reads[1].release({account_email:'a@example.invalid',earned_bonus_pence:9999});await assert.rejects(newer,/load this/);
 reads[0].release(reward(600));await older;assert.equal(c.loyalty.available_pence,600);
});
test('genuinely lower available balance replaces prior state and clears only an over-limit draft',async()=>{
 const {context:c,reads,field}=harness();
 let p=c.refresh();reads[0].release(reward(1025,600));await p;
 c.setCredit(200);
 p=c.refresh();reads[1].release(reward(1025,300));await p;assert.equal(c.requestedCredit,200);assert.equal(field.value,'2');
 p=c.refresh();reads[2].release(reward(1025,100));await p;assert.equal(c.loyalty.available_pence,100);assert.equal(c.requestedCredit,0);assert.equal(field.value,'');
});
test('literal cookie session cannot accept another account or missing account response',async()=>{
 const {context:c,reads,painted}=harness();
 let p=c.refresh();reads[0].release(reward(9999,9999,'b@example.invalid'));await assert.rejects(p,/sign-in changed/);assert.equal(c.loyalty,null);
 p=c.refresh();const absent=reward(9999);delete absent.account_email;reads[1].release(absent);await assert.rejects(p,/sign-in changed/);assert.equal(painted.length,0);
});
test('older 401 still signs out the same session, but not a switched account with the same cookie sentinel',async()=>{
 const h=harness(),c=h.context;
 let p=c.refresh(),q=c.refresh();h.reads[1].release(reward(1025));await q;
 h.reads[0].release({error:'expired'},401);await assert.rejects(p,/expired/);assert.equal(c.signouts,1);
 const h2=harness(),c2=h2.context;p=c2.refresh();c2.switchAccount();q=c2.refresh();
 h2.reads[1].release(reward(250,250,'b@example.invalid'));await q;
 h2.reads[0].release({error:'expired'},401);await p;assert.equal(c2.signouts,0);assert.equal(c2.loyalty.available_pence,250);
});
test('server action binds account before reading rewards, preserving older clients',async()=>{
 const server=read('lib/customer-garage.js'),start=server.indexOf(" if(body.action==='garage-rewards'){"),end=server.indexOf(" if(body.action==='garage-booking-prefill'){",start);assert.ok(start>=0&&end>start);
 let calls=0;
 const exec=runInNewContext('(async (db,body,account,now)=>{'+server.slice(start,end)+'})',{garageRewards:async()=>{calls++;return {payments:[],earned_bonus_pence:250};},fail:(text,status)=>Object.assign(Error(text),{status})});
 const account={email:'a@example.invalid'},body={action:'garage-rewards'};
 await assert.rejects(exec(null,{...body,expected_account_email:'b@example.invalid'},account,0),e=>e.status===409);assert.equal(calls,0);
 assert.equal((await exec(null,body,account,0)).account_email,account.email);assert.equal((await exec(null,{...body,expected_account_email:account.email},account,0)).account_email,account.email);assert.equal(calls,2);
});
