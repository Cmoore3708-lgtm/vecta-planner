import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const origin='https://parts-queue-fixture.test',key='vecta_workshop_pro_v41_data',date='2026-12-16';
const arrived={id:'test-filter',description:'Oil filter',quantity:1,ordered:true,arrived:true};
const make=(n,reg,status,parts)=>({id:'54c12951-734d-4091-b513-d9d56338c7'+String(n).padStart(2,'0'),
  registration:reg,vehicle:'QA car',booking_date:date,drop_time:'08:00',technician:'Alfie',status:'booked',job_type:'General',
  card_type:'job',work_required:'Inspect brakes',estimated_hours:1,customer_account:'Staff',parts_status:status,
  customer_note:'[[PARTS_STATUS:'+status+']]\n[[JOB_PARTS_URI:'+encodeURIComponent(JSON.stringify(parts))+']]'});
const jobs=[make(1,'QA12ABC','Parts here',[arrived]),make(2,'QA13ABC','Parts here',[arrived]),make(3,'QA14ABC','Not required',[]),make(4,'QA15ABC','Parts here',[arrived])];
test('new job parts enter the queue without undoing existing arrivals or an explicit bulk selection',{
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
  const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
  const html=process.env.VECTA_TEST_BUILT==='1'?'dist/index.html':'index.html',assets=html.startsWith('dist/')?'dist':'public';
  for(const profile of ['Desktop Chrome','iPhone 13']){
    const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
    try{
      const c=await browser.newContext({...devices[profile],serviceWorkers:'block',timezoneId:'Europe/London'});
      await c.addInitScript(({origin,key,jobs})=>{if(location.origin===origin&&!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({settings:{mechanics:['Alfie']},jobs}));},{origin,key,jobs});
      await c.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin!==origin||route.request().method()!=='GET')return route.abort();
        if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:fs.readFileSync(html,'utf8')});
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:u.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
        const p=path.resolve(assets,'.'+u.pathname);
        return p.startsWith(path.resolve(assets)+path.sep)&&fs.existsSync(p)&&fs.statSync(p).isFile()?route.fulfill({path:p}):route.fulfill({status:404,body:''});
      });
      const p=await c.newPage();p.setDefaultTimeout(12000);
      await p.clock.install({time:new Date(date+'T10:00:00Z')});
      await p.goto(origin,{waitUntil:'load'});await p.waitForFunction(()=>typeof window.openJobModal==='function');
      const results=[];
      for(const [i,job] of jobs.entries()){
        await p.evaluate(id=>window.openJobModal(id),job.id);
        const select=p.locator('#job_parts_status');
        assert.equal(await select.inputValue(),job.parts_status);
        await p.locator('#addJobPart').click();
        const row=p.locator('#jobPartsEditor [data-job-part]').last();
        await row.locator('[data-part-description]').fill('Brake pads');
        assert.equal(await row.locator('[data-part-arrived-edit]').isChecked(),false);
        if(i===1)await select.selectOption('Parts need ordering');
        if(i===3){await select.press('ArrowUp');await select.press('End');assert.equal(await select.inputValue(),'Parts here');}
        await p.locator('#saveJob').click();
        await p.waitForFunction(({key,id})=>{const j=JSON.parse(localStorage.getItem(key)).jobs.find(r=>r.id===id);return decodeURIComponent(j.customer_note).includes('Brake pads');},{key,id:job.id});
        await p.locator('#jobModal').waitFor({state:'hidden'});
        const saved=await p.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key)).jobs.find(j=>j.id===id),{key,id:job.id});
        const parts=JSON.parse(decodeURIComponent(saved.customer_note.match(/\[\[JOB_PARTS_URI:([^\]]*)\]\]/i)[1]));
        await p.evaluate(id=>window.openJobModal(id),job.id);
        const reopened=await p.locator('#jobPartsEditor [data-job-part]').last().locator('[data-part-arrived-edit]').isChecked();
        await p.locator('#cancelJob').click();
        results.push([job.registration,saved.parts_status,parts.map(x=>[x.description,x.ordered,x.arrived]),reopened]);
      }
      await p.locator('#nav [data-view="parts"]').click();
      await p.waitForFunction(()=>document.querySelector('#content')?.innerText.includes('Brake pads'));
      const queue=await p.locator('#content').innerText();
      assert.equal(results[0][1],'Parts need ordering',profile);
      assert.deepEqual(results[0][2],[['Oil filter',true,true],['Brake pads',false,false]],profile);
      assert.equal(results[0][3],false,profile);
      assert.deepEqual(results[1][2],[['Oil filter',true,true],['Brake pads',false,false]],profile);
      assert.equal(results[2][1],'Parts need ordering',profile);
      assert.deepEqual(results[3][2],[['Oil filter',true,true],['Brake pads',true,true]],profile);
      assert.deepEqual(jobs.map(j=>queue.includes(j.registration)),[true,true,true,false],profile);
      if(profile==='iPhone 13'){
        await c.setOffline(true);
        await p.reload({waitUntil:'load'});
        await p.locator('#nav [data-view="parts"]').click();
        await p.waitForFunction(()=>document.querySelector('#content')?.innerText.includes('Brake pads'));
        assert.match(await p.locator('#content').innerText(),/QA12ABC/);
        await c.setOffline(false);
        await p.reload({waitUntil:'load'});
        await p.locator('#nav [data-view="parts"]').click();
        await p.waitForFunction(()=>document.querySelector('#content')?.innerText.includes('Brake pads'));
        assert.match(await p.locator('#content').innerText(),/QA12ABC/);
      }
    }finally{await browser.close()}
  }
});
