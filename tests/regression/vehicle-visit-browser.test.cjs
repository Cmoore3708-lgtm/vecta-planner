const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

test('morning checks, invoice handover and website colours survive reopening across owner and mechanics layouts',{
  skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
  const {chromium,devices}=require(require.resolve('playwright',{paths:[path.resolve('workers/haynes')]}));
  const {mechanicVariant}=await import('../../scripts/mechanic-variant.mjs');
  const browser=await chromium.launch({executablePath:process.env.VECTA_CHROME_BIN||'/usr/bin/google-chrome',args:['--no-sandbox']});
  const main=fs.readFileSync('index.html','utf8'),mechanic=mechanicVariant(main);
  const origin='https://vecta-planner-audit-system-simplification.test',key='vecta_workshop_pro_v41_data';
  // Exercise the morning handover, not whichever routine reminder is due in CI.
  const date='2026-12-16',browserTime=new Date(date+'T08:30:00Z');
  const job={id:'11111111-1111-4111-8111-111111111111',customer_account:'Staff',customer_name:'Alex Example',registration:'QA12ABC',technician:'Alfie',booking_date:date,drop_time:'09:00',status:'booked',estimated_hours:1,job_type:'Other',card_type:'job',vehicle:'Nissan Leaf',work_required:'Check brakes',source:'website booking'};
  const paid={...job,id:'11111111-1111-4111-8111-111111111112',registration:'QA12ABD',status:'completed',archived:true,visit_billing:'paid',customer_note:'[[VECTA_COLLECTION_TIME:16:30]]'};
  const backlog={...job,id:'11111111-1111-4111-8111-111111111113',registration:'QA12ABE',technician:'Unallocated',booking_date:''};
  const completed={...backlog,id:'11111111-1111-4111-8111-111111111114',registration:'QA12ABF',booking_date:date,status:'completed'};
  const early={...job,id:'11111111-1111-4111-8111-111111111115',registration:'QA12ABG',status:'in_progress',drop_time:'10:00',visit_billing:'paid'};
  const invoiced={...job,id:'11111111-1111-4111-8111-111111111116',registration:'QA12ABH',status:'work_complete',visit_billing:'due',drop_time:'11:00'};
  const pending={...invoiced,id:'11111111-1111-4111-8111-111111111117',registration:'QA12ABJ',drop_time:'12:00'};
  const draft={...invoiced,id:'11111111-1111-4111-8111-111111111118',registration:'QA12ABK',drop_time:'13:00'};
  const voided={...invoiced,id:'11111111-1111-4111-8111-111111111119',registration:'QA12ABL',drop_time:'14:00'};
  const stillOpen={...early,id:'11111111-1111-4111-8111-111111111120',registration:'QA12ABM',visit_billing:null,drop_time:'10:30'};
  const sent={...stillOpen,id:'11111111-1111-4111-8111-111111111121',registration:'QA12ABN',drop_time:'11:30'};
  const unmatched={...stillOpen,id:'11111111-1111-4111-8111-111111111122',registration:'QA12ABP',drop_time:'12:30'};
  const mot={...job,id:'11111111-1111-4111-8111-111111111123',registration:'QA12ABR',technician:'Chris',source:'manual',job_type:'MOT',work_required:'MOT test',customer_note:'[[MOT_TIME:12:30]]',drop_time:'11:00'};
  const laterMot={...mot,id:'11111111-1111-4111-8111-111111111124',registration:'QA12ABS',customer_note:'[[MOT_TIME:14:00]]'};
  const noShow={...mot,id:'11111111-1111-4111-8111-111111111125',registration:'QA12ABT',visit_presence:'missing',visit_presence_date:date};
  const mixed={...mot,id:'11111111-1111-4111-8111-111111111126',registration:'QA12ABU',job_type:'MOT || Brakes',work_required:'MOT and fit brake pads'};
  const invoice=(j,status,id)=>({id,job_id:j.id,registration:j.registration,invoice_number:'QA-'+id,status,invoice_date:date,lines:[{description:'Test work',amount:189,vat_mode:'inc_vat'}],total:189});
  const seed={settings:{mechanics:['Alfie','Chris']},jobs:[job,paid,backlog,completed,early,invoiced,pending,draft,voided,stillOpen,sent,unmatched,mot,laterMot,noShow,mixed],invoices:[
    invoice(paid,'paid','paid-collection'),invoice(invoiced,'saved','saved'),invoice(early,'paid','paid'),invoice(draft,'draft','draft'),invoice(voided,'void','void'),
    {...invoice(stillOpen,'saved','still-open'),source:'workshop_early'},
    invoice(sent,'sent','sent'),{...invoice(unmatched,'saved','unmatched'),registration:'QA12ABQ'}
  ]};
  try{
    for(const [device,owner] of [['Desktop Chrome',true],['iPhone 13',true],['iPad (gen 7)',false],['iPhone 13',false]]){
      const context=await browser.newContext({...devices[device],serviceWorkers:'block',timezoneId:'Europe/London'});
      try{
        await context.addInitScript(({key,seed})=>{if(!localStorage.getItem('visit-test')){localStorage.setItem(key,JSON.stringify(seed));localStorage.setItem('visit-test','1');}},{key,seed});
        const updates=[];
        await context.route('**/*',async route=>{
          const url=new URL(route.request().url());
          if(url.origin!==origin)return route.abort();
          if(url.pathname==='/'||url.pathname==='/mechanic.html')return route.fulfill({contentType:'text/html',body:owner?main:mechanic});
          if(url.pathname==='/api/job-progress'&&route.request().postDataJSON()?.action==='visit-status'){
            const body=route.request().postDataJSON();updates.push(body);return route.fulfill({json:{job:{id:body.job_id,status:body.visit_state==='collected'?'completed':'booked',visit_presence:body.visit_state,visit_presence_date:date}}});
          }
          if(url.pathname.startsWith('/api/'))return route.fulfill({json:url.pathname==='/api/supabase-config'?{auditPreview:true}:{}});
          const file=path.resolve('public','.'+url.pathname);
          if(file.startsWith(path.resolve('public')+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({path:file});
          return route.fulfill({status:404,body:''});
        });
        const page=await context.newPage();
        await page.clock.setFixedTime(browserTime);
        await page.goto(origin+(owner?'/':'/mechanic.html'),{waitUntil:'domcontentloaded'});
        const renderedCard=id=>page.locator('.job[data-job-id="'+id+'"]:visible,.mobileJob[data-open-job="'+id+'"]:visible').first();
        const card=renderedCard(job.id);
        await card.waitFor({timeout:20000});
        const earlyCard=renderedCard(early.id);
        await earlyCard.waitFor({timeout:20000});
        if(owner)assert.equal(await earlyCard.locator('.visitSelector').inputValue(),'underway');
        if(!owner){assert.equal(await page.locator('.visitSelector').count(),0);assert.equal(await page.locator('.readyCollectionPanel').count(),0);continue;}
        const optionsFor=id=>renderedCard(id).locator('.visitSelector option');
        await optionsFor(invoiced.id).first().waitFor({state:"attached"});
        assert.deepEqual(await optionsFor(invoiced.id).allTextContents(),['Invoiced','Open invoice…'],device);
        assert.deepEqual(await optionsFor(pending.id).allTextContents(),['Checking invoice…','Check invoices…'],device);
        assert.deepEqual(await optionsFor(draft.id).allTextContents(),['To invoice','Create invoice…'],device);
        assert.deepEqual(await optionsFor(voided.id).allTextContents(),['To invoice','Create invoice…'],device);
        assert.deepEqual(await optionsFor(early.id).allTextContents(),['Not here','Waiting','Workshop','Open invoice…'],device);
        const savedOpen=renderedCard(stillOpen.id).locator('.visitSelector');
        assert.deepEqual(await optionsFor(stillOpen.id).allTextContents(),['Not here','Waiting','Invoiced','Open invoice…'],device);
        assert.equal(await savedOpen.inputValue(),'underway',device);
        assert.match(await savedOpen.getAttribute('title'),/Work still open/);
        assert.deepEqual(await optionsFor(sent.id).allTextContents(),['Not here','Waiting','Invoice sent','Open invoice…'],device);
        assert.equal(await renderedCard(unmatched.id).locator('.visitSelector option:checked').textContent(),'Workshop',device);
        await savedOpen.selectOption('open_invoice');
        assert.match(await page.locator('#invoiceModal.open .modalHead h2').textContent(),/QA-still-open/);
        await page.locator('#invoiceModal.open [data-close-modal]').click();
        await renderedCard(invoiced.id).locator('.visitSelector').selectOption('open_invoice');
        assert.match(await page.locator('#invoiceModal.open .modalHead h2').textContent(),/QA-saved/);
        await page.locator('#invoiceModal.open [data-close-modal]').click();
        const select=card.locator('.visitSelector');
        await select.waitFor();
        assert.equal(await select.inputValue(),'waiting',device);
        assert.deepEqual(await select.locator('option').allTextContents(),['Not here','Waiting','Workshop','Done']);
        const corners=await card.evaluate(node=>{
          const box=node.getBoundingClientRect(),dot=node.querySelector('.dashboardPartsControl').getBoundingClientRect(),status=node.querySelector('.visitSelector').getBoundingClientRect();
          return Math.abs(dot.top-box.top)<10&&Math.abs(dot.right-box.right)<10&&Math.abs(status.right-box.right)<10&&Math.abs(status.bottom-box.bottom)<10;
        });
        assert.equal(corners,true,device);
        const cardsFor=id=>page.locator('[data-job-id="'+id+'"]:visible,[data-open-job="'+id+'"]:visible');
        assert.ok(await cardsFor(backlog.id).count()>0,device);
        assert.equal(await cardsFor(paid.id).count(),0,device);
        assert.equal(await cardsFor(completed.id).count(),0,device);
        const readyCollection=page.locator('.readyCollectionPanel');await readyCollection.waitFor();
        const paidCollection=readyCollection.locator('[data-collection-job-id="'+paid.id+'"]');
        assert.equal(await paidCollection.count(),1,device);assert.match(await paidCollection.textContent(),/Paid/);assert.match(await paidCollection.textContent(),/Collection 16:30/);
        assert.equal(await readyCollection.locator('[data-collection-job-id="'+early.id+'"], [data-collection-job-id="'+stillOpen.id+'"], [data-collection-job-id="'+noShow.id+'"]').count(),0,device);
        const collectionFor=j=>readyCollection.locator('[data-collection-job-id="'+j.id+'"]');
        for(const j of [completed,invoiced,pending,draft,voided])assert.equal(await collectionFor(j).count(),1,device);
        assert.match(await collectionFor(completed).textContent(),/Awaiting invoice/);
        assert.match(await collectionFor(invoiced).textContent(),/Awaiting payment/);
        assert.match(await collectionFor(invoiced).textContent(),/Work complete/);
        assert.match(await collectionFor(pending).textContent(),/Check invoice/);
        assert.match(await collectionFor(draft).textContent(),/Awaiting invoice/);
        for(const j of [completed,invoiced,pending,draft,voided])assert.equal(await collectionFor(j).getByRole('button',{name:'Mark '+j.registration+' collected'}).isDisabled(),true,device);
        assert.equal(await readyCollection.evaluate(node=>node.scrollWidth<=node.clientWidth+1&&node.getBoundingClientRect().right<=window.innerWidth+1),true,device);
        const style=await card.evaluate(node=>{const s=getComputedStyle(node),box=node.getBoundingClientRect(),control=node.querySelector('.visitSelector').getBoundingClientRect();return {border:s.borderTopColor,blue:s.backgroundColor,inside:control.top>=box.top-1&&control.bottom<=box.bottom+1&&control.left>=box.left-1&&control.right<=box.right+1};});
        assert.equal(style.inside,true,device);assert.equal(style.border,'rgb(0, 122, 128)',device);assert.equal(style.blue,'rgb(223, 240, 255)',device);
        await select.selectOption('missing');await page.waitForFunction(()=>!!document.querySelector('[data-visit-state="missing"]'));
        assert.equal(await page.locator('#jobModal').isVisible(),false,device);
        await page.reload({waitUntil:'domcontentloaded'});await select.waitFor();assert.equal(await select.inputValue(),'missing',device);
        assert.equal(await savedOpen.locator('option:checked').textContent(),'Invoiced',device);
        await page.clock.setFixedTime(new Date(date+'T12:29:56Z'));
        await page.reload({waitUntil:'domcontentloaded'});
        const motState=j=>renderedCard(j.id).locator('.visitSelector');
        await motState(mot).waitFor();
        assert.equal(await motState(mot).inputValue(),'waiting',device);
        assert.equal(await motState(noShow).inputValue(),'missing',device);
        await page.clock.setFixedTime(new Date(date+'T12:30:00Z'));
        await page.waitForFunction(()=>document.querySelector('[aria-label="Vehicle status for QA12ABR"]')?.value==='underway',{},{timeout:6500});
        assert.equal(await motState(mot).inputValue(),'underway',device);
        assert.equal(await motState(laterMot).inputValue(),'waiting',device);
        assert.equal(await motState(mixed).inputValue(),'waiting',device);
        assert.equal(updates.length,1,'automatic display must not write');
        await page.reload({waitUntil:'domcontentloaded'});
        await motState(mot).waitFor();
        assert.equal(await motState(mot).inputValue(),'underway',device);
        await motState(mot).selectOption('waiting');
        await page.waitForFunction(()=>document.querySelector('[aria-label="Vehicle status for QA12ABR"]')?.value==='waiting');
        assert.equal(updates[1].previous_state,'waiting','send recorded, not inferred status for concurrency checks');
        await paidCollection.getByRole('button',{name:'Mark '+paid.registration+' collected'}).click();
        await paidCollection.waitFor({state:'detached'});
        assert.equal(updates.length,3);assert.deepEqual(updates[2],{action:'visit-status',job_id:paid.id,booking_date:date,previous_state:'paid',visit_state:'collected'});
        assert.equal(await cardsFor(paid.id).count(),0,device);
        await page.reload({waitUntil:'domcontentloaded'});await readyCollection.waitFor();assert.equal(await paidCollection.count(),0,device);
        assert.equal(await collectionFor(invoiced).count(),1,device);assert.equal(await collectionFor(completed).count(),1,device);
        // A cross-device mechanic completion is read on the next dashboard load;
        // no invoice creation, payment recording or collection write is needed.
        await page.evaluate(({key,id})=>{const data=JSON.parse(localStorage.getItem(key));const job=data.jobs.find(j=>j.id===id);job.status='work_complete';localStorage.setItem(key,JSON.stringify(data));},{key,id:early.id});
        await page.reload({waitUntil:'domcontentloaded'});await readyCollection.waitFor();
        assert.equal(await collectionFor(early).count(),1,device);assert.match(await collectionFor(early).textContent(),/Paid/);
        assert.equal(updates.length,3,'completion display must not write a visit or invoice');
      }finally{await context.close();}
    }
  }finally{await browser.close();}
});
