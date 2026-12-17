import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const origin='https://workshop-touch-fixture.test';
const storeKey='vecta_workshop_pro_v41_data';
const day='2026-12-17';
const jobs=['a','b','c'].map((id,index)=>({
  id,booking_date:day,technician:index===2?'Chris':'Alfie',drop_time:index===1?'09:00':'08:00',
  status:'booked',estimated_hours:1,job_type:'Other',card_type:'job',registration:'QA12AB'+id,
  customer_account:'Staff',customer_name:'Synthetic Customer',vehicle:'Synthetic vehicle',work_required:'Check brakes'
}));

test('a short touch drag reorders and reassigns phone jobs without turning into a page scroll',{
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:90000
},async()=>{
  const {chromium,devices}=createRequire(new URL('../../workers/haynes/package.json',import.meta.url))('playwright');
  const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
  try {
    const context=await browser.newContext({...devices['iPhone 13'],serviceWorkers:'block',timezoneId:'Europe/London'});
    await context.addInitScript(({storeKey,jobs})=>{
      if(localStorage.getItem('fixture-seeded'))return;
      localStorage.setItem(storeKey,JSON.stringify({jobs,settings:{mechanics:['Alfie','Chris']}}));
      localStorage.setItem('fixture-seeded','1');
    },{storeKey,jobs});
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin||route.request().method()!=='GET')return route.abort();
      if(url.pathname==='/')return route.fulfill({path:path.resolve('index.html')});
      if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
      const file=path.resolve('public','.'+url.pathname);
      return file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile()
        ?route.fulfill({path:file}):route.fulfill({status:404,body:''});
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.clock.setFixedTime(new Date(day+'T10:20:00Z'));
    await page.goto(origin);
    const card=id=>page.locator('.mobilePlanner .mobileJob[data-open-job="'+id+'"]:visible');
    const grip=card('a').locator('[data-planner-drag-handle]');
    const row=()=>page.evaluate(storeKey=>JSON.parse(localStorage.getItem(storeKey)).jobs
      .filter(job=>['a','b','c'].includes(job.id)).map(job=>[job.id,job.technician,job.drop_time]),storeKey);
    const client=await context.newCDPSession(page);
    async function drag(to,ratio,type='touchEnd'){
      await card('a').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
      const handle=await grip.boundingBox(),target=await to.boundingBox();
      assert(handle&&target);
      const x=handle.x+handle.width/2,y=handle.y+handle.height/2;
      const endX=target.x+target.width*.4,endY=target.y+target.height*ratio;
      assert(await page.evaluate(([x,y,endX,endY])=>document.elementFromPoint(x,y)?.hasAttribute('data-planner-drag-handle')&&
        document.elementFromPoint(endX,endY)?.closest('.mobileJob'),[x,y,endX,endY]));
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let step=1;step<=8;step++)await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[
        {x:x+(endX-x)*step/8,y:y+(endY-y)*step/8}
      ]});
      await client.send('Input.dispatchTouchEvent',{type,touchPoints:[]});
    }
    await grip.waitFor();
    assert.equal(await grip.evaluate(el=>getComputedStyle(el).touchAction),'none');
    const initial=await row();
    await drag(card('b'),.75,'touchCancel');
    assert.deepEqual(await row(),initial,'cancelled gestures do not save');
    await drag(card('b'),.75);
    assert.deepEqual(await row(),[['a','Alfie','09:00'],['b','Alfie','08:00'],['c','Chris','08:00']]);
    await drag(card('c'),.25);
    assert.deepEqual(await row(),[['a','Chris','08:00'],['b','Alfie','08:00'],['c','Chris','09:00']]);
    await page.reload();
    await grip.waitFor();
    assert.equal(await grip.count(),1);
    assert.equal((await row()).find(job=>job[0]==='a')[1],'Chris');
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
