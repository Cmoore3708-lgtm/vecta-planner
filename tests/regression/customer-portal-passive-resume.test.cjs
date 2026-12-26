const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=process.env.VECTA_TEST_ROOT||path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'public/app/garage.js'),'utf8');
const website=fs.readFileSync(path.join(root,'website/app/garage.js'),'utf8');
const handler=source.slice(source.indexOf(' async function passiveResume(){'),source.indexOf(" document.addEventListener('visibilitychange',"));
assert.ok(handler.includes("api('garage-status')"));
const fixture=()=>({email:'fixture@example.invalid',profile:{name:'Saved fixture'},vehicles:[],current:[]});
function harness(overrides={}){
 const calls=[],state={session:'fixture',garage:fixture(),currentTab:'profile',modal:false,standalone:true,...overrides};
 let resolve,reject;
 const read=new Promise((a,b)=>{resolve=a;reject=b});
 const create=new Function('state','calls','read',`
 let {session,garage,currentTab}=state,loyalty=null,passiveRefreshPending=false,passiveRefreshGeneration=0;
 const key='fixture',localStorage={removeItem:()=>calls.push('remove-session')};
 const standalone=()=>state.standalone,$=()=>({open:state.modal});
 const api=async action=>{calls.push(action);return read};
 const showSignedOut=()=>{calls.push('signout');garage=null;passiveRefreshPending=false;passiveRefreshGeneration++};
 const render=()=>calls.push('render'),renderLoyalty=()=>calls.push('loyalty'),refreshLoyalty=async()=>calls.push('reward-read'),message=e=>calls.push(e);
 ${handler}
 return {start:passiveResume,setTab:v=>currentTab=v,setGarage:v=>garage=v,setSession:v=>session=v,state:()=>({session,garage,pending:passiveRefreshPending})};
 `);
 const driver=create(state,calls,read);
 return {driver,calls,resolve,reject,state};
}
test('both customer portal copies match; foreground and online are distinct from notification',()=>{
 assert.equal(source,website);
 assert.match(source,/visibilityState==='visible'\)void passiveResume\(\)/);
 assert.match(source,/standalone\(\)&&garage\)void passiveResume\(\);else run\(null,refresh\)/);
 assert.match(source,/if\(name==='current'&&passiveRefreshPending\)await passiveResume\(\)/);
 assert.match(source,/vecta-customer-update.*resumeCurrentBooking\(\)/);
});
for(const tab of ['profile','garage','documents','book','rewards','history']){
 test('passive return keeps '+tab+' without rerendering while checking auth',async()=>{
  const f=harness({currentTab:tab}),p=f.driver.start();f.resolve(fixture());await p;
  assert.deepEqual(f.calls,['garage-status']);assert.equal(f.driver.state().pending,true);
 });
}
test('current receives fresh status and rewards only when safe',async()=>{
 const f=harness({currentTab:'current'}),p=f.driver.start(),fresh=fixture();fresh.profile.name='Cloud fixture';f.resolve(fresh);await p;
 assert.deepEqual(f.calls,['garage-status','render','loyalty','reward-read']);assert.equal(f.driver.state().garage,fresh);assert.equal(f.driver.state().pending,false);
});
test('open modal and navigation during delayed Current refresh preserve active screen',async()=>{
 for(const change of [f=>f.state.modal=true,f=>f.driver.setTab('profile')]){
  const f=harness({currentTab:'current'}),p=f.driver.start();change(f);f.resolve(fixture());await p;assert.deepEqual(f.calls,['garage-status']);assert.equal(f.driver.state().pending,true);
 }
});
test('late response after save/new account does not overwrite newer garage',async()=>{
 const f=harness({currentTab:'current'}),p=f.driver.start(),saved=fixture();saved.profile.name='Newly saved';f.driver.setGarage(saved);f.resolve(fixture());await p;
 assert.deepEqual(f.calls,['garage-status']);assert.equal(f.driver.state().garage,saved);
});
test('late response after session change is ignored and mismatch fails closed',async()=>{
 const old=harness(),p=old.driver.start();old.driver.setSession('changed');old.resolve({email:'other@example.invalid'});await p;assert.deepEqual(old.calls,['garage-status']);
 const mismatch=harness(),q=mismatch.driver.start();mismatch.resolve({email:'other@example.invalid'});await q;assert.deepEqual(mismatch.calls,['garage-status','remove-session','signout']);assert.equal(mismatch.driver.state().session,'');
});
test('ordinary browser, signed-out and offline return do not overwrite the draft',async()=>{
 for(const options of [{standalone:false},{session:''},{garage:null}]){
  const f=harness(options);await f.driver.start();assert.deepEqual(f.calls,[]);
 }
 const f=harness(),p=f.driver.start();f.reject(Error('offline'));await p;assert.deepEqual(f.calls,['garage-status']);assert.equal(f.driver.state().pending,true);
});
