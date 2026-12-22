import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const root=path.resolve('public'),origin='https://portal-fixture.example';
const fixture={email:'alex@example.invalid',vehicles:[],suggestions:[],profile:{name:'Alex'},current:[]};
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

test('portal sign-in recovery preserves the correct access step, verified session and unchanged account boundaries',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:90000
},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 async function boot(width,url='/app/home?account=1',change={},height=844){
  const context=await browser.newContext({...devices['iPhone 13'],viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block'});
  const calls=[],state={statusFailures:0,...change};
  const page=await context.newPage();
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname==='/api/job-progress'&&req.method()==='POST'){
    const data=req.postDataJSON(),action=data.action;calls.push(data);
    let code=200,body={ok:true};
    if(action==='garage-sign-in')body={challenge:'fixture-'+data.email,message:'Code sent'};
    else if(action==='garage-verify'){
     if(state.verifyWait)await state.verifyWait;
     if(data.code!=='123456'){code=401;body={error:'Incorrect code'};}
     else body={session:'fixture-verified-session'};
    }else if(action==='garage-status'){
     if(state.statusFailures){state.statusFailures--;code=state.failureCode||503;body={error:'Temporary read failure'};}
     else body=fixture;
    }else if(action==='garage-rewards')body={active:true,earned_bonus_pence:1250,paid_spend_pence:25000,payments:[],pending_bookings:[],terms:'5%'};
    else if(action==='garage-profile-save'){if(state.profileFailure){state.profileFailure=false;code=503;body={error:'Temporary profile failure'};}}
    else if(action==='garage-push-config')body={enabled:false};
    else if(action!=='garage-add'&&action!=='garage-sign-out')return route.abort();
    return route.fulfill({status:code,contentType:'application/json',body:JSON.stringify(body)});
   }
   if(req.method()!=='GET')return route.abort();
   const pathname=u.pathname==='/app/home'?'/app/home.html':u.pathname;
   const asset=path.resolve(root,'.'+pathname);
   if(!asset.startsWith(root+path.sep)||!fs.existsSync(asset)||!fs.statSync(asset).isFile())return route.abort();
   return route.fulfill({contentType:types[path.extname(asset)]||'application/octet-stream',body:fs.readFileSync(asset)});
  });
  await page.goto(origin+url);
  await page.locator('#viewLoyalty').waitFor();
  return {context,page,calls,state};
 }
 const active=page=>page.evaluate(()=>document.activeElement?.id);
 const count=(calls,action)=>calls.filter(x=>x.action===action).length;
 const send=async page=>{
  await page.locator('#email').fill('alex@example.invalid');
  await page.locator('#emailForm button[type=submit]').click();
  await page.locator('#codeForm').waitFor();
 };
 const verify=async (page,code='123456')=>{
  await page.locator('#code').fill(code);
  await page.locator('#codeForm button[type=submit]').click();
 };
 try{
  for(const [width,height] of [[320,700],[390,844],[412,915],[844,390],[1363,936]]){
   const b=await boot(width,'/app/home?register=1',{},height);
   try{
    await b.page.locator('#registerName').fill('Alex Fixture');
    await b.page.locator('#viewLoyalty').click();
    await b.page.waitForFunction(()=>document.activeElement?.id==='email');
    assert.equal(await active(b.page),'email');
    assert.equal(await b.page.locator('#registerName').inputValue(),'Alex Fixture');
    assert.ok(await b.page.locator('#email').isVisible());
    // A focused input must remain below the sticky navigation and inside the screen.
    const bounds=await b.page.locator('#email').evaluate(el=>({top:el.getBoundingClientRect().top,bottom:el.getBoundingClientRect().bottom,sticky:document.querySelector('.portalSticky').getBoundingClientRect().bottom,viewport:innerHeight}));
    assert.ok(bounds.top>=bounds.sticky-1&&bounds.bottom<=bounds.viewport+1,JSON.stringify({width,bounds}));
    assert.equal(b.calls.length,0);
   }finally{await b.context.close();}
  }
  const b=await boot(390,'/app/home?account=1',{statusFailures:1});
  try{
   await send(b.page);await b.page.locator('#code').fill('123');
   await b.page.locator('#viewLoyalty').click();
   assert.equal(await active(b.page),'code');assert.equal(await b.page.locator('#code').inputValue(),'123');assert.equal(count(b.calls,'garage-sign-in'),1);
   await verify(b.page);await b.page.getByText('Temporary read failure').waitFor();
   await b.page.locator('#codeForm button[type=submit]').click();
   await b.page.locator('#signin').waitFor({state:'hidden'});
   assert.equal(count(b.calls,'garage-verify'),1);
   assert.equal(count(b.calls,'garage-status'),2);
   assert.ok(b.calls.filter(x=>x.action==='garage-status').every(x=>x.session==='fixture-verified-session'));
  }finally{await b.context.close();}
  const expired=await boot(390,'/app/home?account=1',{statusFailures:1,failureCode:401});
  try{
   await send(expired.page);await verify(expired.page);
   await expired.page.getByText('Temporary read failure').waitFor();
   await expired.page.locator('#emailForm').waitFor();
   assert.equal(await expired.page.evaluate(()=>localStorage.getItem('vecta.garage.session.v1')),null);
   await send(expired.page);await verify(expired.page);await expired.page.locator('#signin').waitFor({state:'hidden'});
   assert.equal(count(expired.calls,'garage-verify'),2);
  }finally{await expired.context.close();}
  const registering=await boot(390,'/app/home?register=1',{profileFailure:true});
  try{
   await registering.page.locator('#registerName').fill('Alex Fixture');
   await registering.page.locator('#registerEmail').fill('alex@example.invalid');
   await registering.page.locator('#registerPhone').fill('07700000000');
   await registering.page.locator('#registerPlate').fill('QA12 ABC');
   await registering.page.locator('#registerSubmit').click();
   await registering.page.locator('#codeForm').waitFor();
   await verify(registering.page);
   await registering.page.getByText('Temporary profile failure').waitFor();
   await registering.page.locator('#registerForm').waitFor();
   await registering.page.locator('#viewLoyalty').click();
   assert.equal(await active(registering.page),'registerName');
   assert.equal(await registering.page.locator('#registerEmail').getAttribute('readonly'),'');
   await registering.page.locator('#registerSubmit').click();
   await registering.page.locator('#signin').waitFor({state:'hidden'});
   assert.equal(count(registering.calls,'garage-verify'),1);
   assert.equal(count(registering.calls,'garage-profile-save'),2);
   assert.equal(count(registering.calls,'garage-add'),1);
  }finally{await registering.context.close();}
  let allowVerify;
  const stale=await boot(390,'/app/home?account=1',{verifyWait:new Promise(resolve=>{allowVerify=resolve;})});
  try{
   await send(stale.page);await verify(stale.page);
   await stale.page.waitForFunction(()=>document.querySelector('#codeForm button[type=submit]').disabled);
   await stale.page.locator('#changeEmail').click();await stale.page.locator('#emailForm').waitFor();
   allowVerify();await stale.page.waitForFunction(()=>!document.querySelector('#codeForm button[type=submit]').disabled);
   assert.equal(count(stale.calls,'garage-status'),0);assert.equal(await stale.page.evaluate(()=>localStorage.getItem('vecta.garage.session.v1')),null);
   await send(stale.page);await verify(stale.page);await stale.page.locator('#signin').waitFor({state:'hidden'});
   assert.equal(count(stale.calls,'garage-verify'),2);
  }finally{allowVerify();await stale.context.close();}
 }finally{await browser.close();}
});
