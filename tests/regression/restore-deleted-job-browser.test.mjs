import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const origin='https://deleted-jobs.test',key='vecta_workshop_pro_v41_data';
const day='2026-12-17', id='431279bc-1d10-49c4-bcf4-b00bc15ce650';
const deletedAt=day+'T09:30:00.000Z';
const meta={deleted_at:deletedAt,archived:false,booking_date:day,technician:'Alfie',ramp:'',status:'in_progress',financial_record:false};
const job={id,registration:'QA12ABC',vehicle:'Peugeot 2008',booking_date:day,drop_time:'10:00',technician:'Alfie',ramp:'',status:'in_progress',
 archived:true,source:'manual',card_type:'job',work_required:'Check brakes',job_type:'Brakes',estimated_hours:1,
 customer_note:'[[PARTS_STATUS:Not required]]\n[[VECTA_SOFT_DELETE:'+encodeURIComponent(JSON.stringify(meta))+']]',updated_at:deletedAt};
test('Restore button uses the connected client across lazy script and workshop bundle boundaries',{skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000},async()=>{
 const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
 const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
 const built=process.env.VECTA_RESTORE_BUILT==='1', html=fs.readFileSync(built?'dist/index.html':'index.html','utf8'),assetRoot=path.resolve(built?'dist':'public');
 try{
 for(const device of ['Desktop Chrome','iPhone 13']){
  const ctx=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
  const page=await ctx.newPage(),errors=[],dialogs=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>{dialogs.push([d.type(),d.message()]);return d.accept()});
  await ctx.addInitScript(({key,job})=>localStorage.setItem(key,JSON.stringify({settings:{mechanics:['Alfie','Chris']},jobs:[job]})),{key,job});
  await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.origin!==origin||req.method()!=='GET')return route.abort();
   if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
   const f=path.resolve(assetRoot,'.'+u.pathname);
   if(f.startsWith(assetRoot+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile())return route.fulfill({path:f});
   return route.fulfill({status:404,body:''});
  });
  await page.clock.setFixedTime(new Date(day+'T09:55:00Z'));
  await page.goto(origin);await page.waitForFunction(()=>typeof window.__vectaWorkshopClient==='function');
  await page.evaluate(job=>{
   let row={...job};window.restoreWrites=[];
   window.__vectaWorkshopClient=()=>({from(table){
    if(table!=='jobs')throw Error('Unexpected mock table');
    return {select(){return {eq(k,v){if(k!=='id'||v!==row.id)throw Error('Wrong job');return {limit:async()=>({data:[row]})}}}},
     update(patch){const predicates=[];return {eq(k,v){predicates.push([k,v]);return this},
      select:async()=>{if(!predicates.some(([k,v])=>k==='id'&&v===row.id)||!predicates.some(([k,v])=>k==='updated_at'&&v===row.updated_at))throw Error('Missing restore guard');
       window.restoreWrites.push({patch,predicates});row={...row,...patch};return {data:[row]};}}}};
   }});
  },job);
  const nav=page.locator('button[data-view=jobs]').first();
  if(await nav.isVisible())await nav.click();else await nav.evaluate(b=>b.click());
  await page.getByRole('button',{name:'Deleted Jobs',exact:true}).click();
  await page.getByRole('button',{name:'Restore',exact:true}).click();
  await page.waitForFunction(()=>window.restoreWrites.length===1,null,{timeout:5000}).catch(()=>{});
  assert.deepEqual(errors,[]);
  assert.deepEqual(dialogs.map(([type])=>type),['confirm']);
  assert.equal(await page.getByRole('button',{name:'Restore',exact:true}).count(),0);
  const proof=await page.evaluate(({key,id})=>({writes:window.restoreWrites,rows:JSON.parse(localStorage.getItem(key)).jobs.filter(x=>x.id===id)}),{key,id});
  assert.equal(proof.writes.length,1);assert.equal(proof.rows.length,1);
  assert.equal(proof.rows[0].archived,false);assert.equal(proof.rows[0].drop_time,'10:00');
  assert.equal(proof.rows[0].technician,'Alfie');assert.equal(proof.rows[0].status,'in_progress');
  assert.match(proof.rows[0].customer_note,/VECTA_RESTORE_JOB/);
  assert.doesNotMatch(proof.rows[0].customer_note,/VECTA_SOFT_DELETE/);
  await ctx.close();
 }
 }finally{await browser.close();}
});
