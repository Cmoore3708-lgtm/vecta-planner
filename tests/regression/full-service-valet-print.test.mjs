import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {existsSync,readFileSync,mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';

const chrome=[process.env.CHROME_BIN,'/usr/bin/google-chrome','/usr/bin/chromium'].find(p=>p&&existsSync(p));
test('Full Service Mini Valet and road/advisory ticks align on screen and on one A4 primary sheet',{skip:!chrome,timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'vecta-full-valet-print-'));
 const source=readFileSync('index.html','utf8');
 const head=source.split('</head>')[0];
 const styles=Array.from(head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
 const css=readFileSync('public/js/haynes-service-sheet.css','utf8').replaceAll('/assets/full-service/',pathToFileURL(join(process.cwd(),'public/assets/full-service/')).href+'/');
 const start=source.indexOf('  var ops=inspection?',source.indexOf('async function printService('));
 const end=source.indexOf("  document.getElementById('printSheet').innerHTML=html;await openServicePreview(j)",start);
 assert.ok(start>0&&end>start);
 const render=Function('j','inspection','interimService','kind','esc','dvsaAdvisoryArray','paperworkTitle','serviceSheetSummaryHtml','emailLinkHtml','confirmedJobMileage','serviceSectionTitle',source.slice(start,end)+'return html;');
 const row={registration:'WW77 WWW',vehicle:'BMW 120d 2.0 M Sport Automatic Diesel Hatchback',id:'example-full',job_type:'MOT || Full Service',technician:'Alfie',customer_name:'Sample customer with a longer name',customer_phone:'07700 900123',customer_email:'longer.name@example.invalid',booking_date:'2026-12-08',technician_notes:'Example of a longer note. Tech found the vehicle needed checks before return. Customer advised. Larger writing space should stay visible and printable.'};
 const titles=Function(source.slice(source.indexOf('function serviceSectionIcon('),source.indexOf('function serviceSheetDraftKey('))+'return serviceSectionTitle;')();
 const dateInput=Function('esc',source.slice(source.indexOf('function serviceSheetDate(value)'),source.indexOf('function serviceSheetDueData('))+source.slice(source.indexOf('function serviceSheetDateInput('),source.indexOf('function serviceSheetSummaryHtml('))+'return serviceSheetDateInput;')(String);
 const due=()=>'<div class="ssDueSummary">'+[['MOT due','2027-06-02','mot'],['Tax due','2027-06-01','tax'],['Next service due','2027-11-24','service']].map(([label,date,field])=>'<div><b>'+label+'</b>'+dateInput(date,label,field)+'</div>').join('')+'</div>';
 const sheet=render(row,false,false,'service',String,()=>Array.from({length:4},(_,i)=>'Advisory '+(i+1)+' — tyre tread or brake component to monitor; check at the next inspection.'),()=>'Service Sheet',due,value=>value,()=>123456,titles);
 const scoreSource=source.slice(source.indexOf('function updateServiceHealthScore(){'),source.indexOf('function selectServiceRag('));
 const page=join(dir,'sheet.html');
 writeFileSync(page,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}<style>${css}</style>
 <div id="printSheet" class="printSheet">${sheet}</div><script>${scoreSource}</script><script>${readFileSync('public/js/vecta-ev-service.js','utf8')}</script><script>${readFileSync('public/js/vecta-haynes-renewals.js','utf8').replace('export function','function')}window.VectaHaynesRenewalRules={renewalDecision};</script><script>${readFileSync('public/js/vecta-job-mot-advisories.js','utf8')}</script><script>${readFileSync('public/js/haynes-service-sheet.js','utf8')}</script>`);
 const proc=spawn(chrome,['--headless','--no-sandbox','--disable-dev-shm-usage','--remote-debugging-port=0','--user-data-dir='+dir,pathToFileURL(page).href],{stdio:'ignore'});
 let socket;
 try{
  const portFile=join(dir,'DevToolsActivePort');
  for(let i=0;!existsSync(portFile)&&i<150;i++)await delay(50);
  const port=readFileSync(portFile,'utf8').split('\n')[0];
  const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  socket=new WebSocket(pages.find(p=>p.type==='page').webSocketDebuggerUrl);
  await new Promise((ok,fail)=>{socket.onopen=ok;socket.onerror=fail;});
  let sequence=0;
  async function command(method,params){
   const id=++sequence;
   const result=new Promise((ok,fail)=>{const listener=e=>{const m=JSON.parse(e.data);if(m.id!==id)return;socket.removeEventListener('message',listener);if(m.error)fail(Error(m.error.message));else ok(m.result);};socket.addEventListener('message',listener);});
   socket.send(JSON.stringify({id,method,params}));return result;
  }
  const js=async expression=>{const {result,exceptionDetails}=await command('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});assert.ok(!exceptionDetails,JSON.stringify(exceptionDetails));return result.value;};
  // Wait for the file navigation before starting work in its execution context.
  for(let i=0;i<100;i++){
   if(await js("document.readyState==='complete' && typeof initHaynesServiceSheet==='function'").catch(()=>false))break;
   await delay(50);
  }
  assert.equal(await js(`(async()=>{
   while(typeof initHaynesServiceSheet!=='function')await new Promise(resolve=>setTimeout(resolve,25));
   const sheet=document.querySelector('.servicePrint');
   window.toggleServiceCheck=${source.match(/^function toggleServiceCheck[^\n]+/m)[0]};
   const originalValet=sheet.querySelector('.ssWashHove .ssTickBox'),originalYes=sheet.querySelector('.ssRoadMain>.ssTickBox');
   originalValet.classList.add('selected');originalValet.setAttribute('aria-checked','true');
   prepareBookedPaperwork(sheet,${JSON.stringify(row)});
   if(originalValet!==sheet.querySelector('.ssWashHove .ssTickBox')||originalYes!==sheet.querySelector('.ssFullRoadAnswer .ssTickBox'))return false;
   window.app={jobs:[${JSON.stringify(row)}]};
   const reg='WW77 WWW';
   const schedule={vehicle:{registration:reg,vehicle:'BMW 120d M Sport'},mileage:123456,menuFlow:'guided',period:'mp_1',periods:[{id:'mp_1',label:'120,000 miles'}],parts:['Oil filter','Air filter','Fuel filter'],conditions:'Normal',additional:['Check manufacturer replacement history','Renew timing belt at 130,000 miles'],oil:[]};
   window.fetch=async url=>({json:async()=>String(url).includes('supabase-config')?{haynesServiceTest:true}:{status:'MATCHED',result:String(url).includes('haynes=service')?schedule:{registration:reg,selected:0,oil:[{specification:'5W-30 BMW Longlife-04',capacity:'5.2 L'}]},service_interval_miles:18000,service_interval_mileage:123456,service_interval_registration:reg,service_interval_job:'example-full'}});
   await initHaynesServiceSheet(sheet,'WW77 WWW','service');
   for(let i=0;i<40&&(!sheet.querySelector('.ssHaynesParts')||!sheet.querySelector('.ssTimingRenewal[data-evidence]'));i++)await new Promise(r=>setTimeout(r,10));
   if(!sheet.querySelector('.ssTimingRenewal')?.textContent.includes('130,000 miles')||sheet.querySelector('.ssFooter')?.previousElementSibling!==sheet.querySelector('.ssTimingRenewal')||!sheet.querySelector('.ssHaynesParts')?.textContent.includes('Fuel filter')||!sheet.querySelector('.ssEngineOilSummary')?.textContent.includes('5.2 L'))return false;
   if(sheet.querySelector('.ssDueMileage span')?.textContent!=='141,456 miles')return false;
   const steering=sheet.querySelector('.ssPowerSteeringFluid button');
   if(!steering||steering.getAttribute('aria-checked')!=='false')return false;
   steering.click();
   if(steering.getAttribute('aria-checked')!=='true')return false;
   const fuel=[...sheet.querySelectorAll('.ssOps tr')].find(row=>row.cells[0]?.textContent==='Fuel filter');
   if(!fuel?.querySelector('.ssHaynesRequiredCheck.selected'))return false;
   const logo=sheet.querySelector('.ssWebsiteLogo');
   logo.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/vecta-service-logo.webp')).href)};
   const badge=document.createElement('img');badge.className='ssManufacturerLogo';badge.alt='BMW';
   badge.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/manufacturers/bmw.svg')).href)};
   const car=sheet.querySelector('.ssHaynesVehicle'),image=document.createElement('img');
   image.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/progress/cm14kel-ready.webp')).href)};image.alt='Vehicle artwork';car.before(badge);car.appendChild(image);
   await Promise.all([logo.decode(),badge.decode(),image.decode(),document.fonts.ready]);
   document.body.classList.add('servicePreviewing');
   sizeServicePaper();
   return sheet.querySelector('.ssWashHove b').textContent==='Mini Valet'&&originalValet.classList.contains('selected')&&sheet.querySelectorAll('.ssFullRoadAnswer').length===2;
  })()`),true);
  assert.equal(await js(`(()=>{
   const sheet=document.querySelector('.servicePrint'),depth=sheet.querySelector('.ssTreadDepth'),pressure=sheet.querySelector('.ssPressure');
   const value=cell=>cell.querySelector('.ssMeasureValue').textContent;
   const oil=sheet.querySelector('.oilRange');oil.value=65;oil.dispatchEvent(new Event('input',{bubbles:true}));
   if(Number(sheet.querySelector('#oilLevelFill').getAttribute('width'))<79)return false;
   if(value(depth)!=='6'||value(pressure)!=='35')return false;
   for(const cell of [depth,pressure])cell.querySelector('[data-step="-1"]').click();
   if(value(depth)!=='5'||value(pressure)!=='34')return false;
   for(const cell of [depth,pressure])cell.querySelector('[data-step="1"]').click();
   return value(depth)==='6'&&value(pressure)==='35'&&sheet.querySelector('.ssTechnicianValue').textContent==='Alfie'&&!!sheet.querySelector('.ssWaterContent input')&&!!sheet.querySelector('.oilRange');
  })()`),true);
  for(const [width,media] of [[1366,'screen'],[820,'screen'],[375,'screen'],[390,'screen'],[430,'screen'],[794,'print']]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
   await command('Emulation.setEmulatedMedia',{media});
   const g=await js(`(()=>{
    const q=s=>document.querySelector(s),box=s=>q(s).getBoundingClientRect(),sheet=q('.servicePrint');
    sizeServicePaper();
    const valet=box('.ssWashHove .ssTickBox'),yes=box('.ssFullRoadAnswer .ssTickBox'),no=box('.ssFullRoadAnswer:nth-child(2) .ssTickBox'),paper=box('#printSheet');
    const finalBoxes=[...q('.ssRoad').querySelectorAll('.ssTickBox')].map(el=>el.getBoundingClientRect());
    const score=q('.ssScore'),health=q('.ssHealth'),dots=[...sheet.querySelectorAll('.ssRagDot')];
    const selected=dots.filter(dot=>dot.classList.contains('selected'));
    const groupList=[...new Set(dots.map(dot=>dot.dataset.group))];
    const colours=[[0,0,'—%','rgb(37, 32, 37)'],[1,0,'100%','rgb(36, 119, 78)'],
     [9,1,'90%','rgb(36, 119, 78)'],[8,1,'89%','rgb(128, 87, 23)'],
     [3,2,'60%','rgb(128, 87, 23)'],[10,7,'59%','rgb(173, 48, 65)'],[0,1,'0%','rgb(173, 48, 65)']];
    const scoreColours=colours.every(([green,red,value,colour])=>{
     dots.forEach(dot=>dot.classList.remove('selected'));
     groupList.slice(0,green+red).forEach((group,i)=>dots.find(dot=>dot.dataset.group===group
      &&dot.dataset.score===(i<green?'100':'0')).classList.add('selected'));
     updateServiceHealthScore();
     return score.textContent===value&&getComputedStyle(score).color===colour
      &&getComputedStyle(q('.ssHealthHead')).color==='rgb(37, 32, 37)'
      &&getComputedStyle(health).backgroundColor==='rgb(222, 222, 222)';
    });
    dots.forEach(dot=>dot.classList.remove('selected'));
    selected.forEach(dot=>dot.classList.add('selected'));updateServiceHealthScore();
    const finalChecks=q('.ssRoad').previousElementSibling.textContent.trim()==='Final checks'&&finalBoxes.length===5&&finalBoxes.every(r=>Math.abs(r.width-yes.width)<.1&&Math.abs(r.height-yes.width)<.1);
    const spacedGroups=[...sheet.querySelectorAll('td:has(>.ssRagDot)')].every(cell=>{
     const [g,a,r]=[...cell.children].map(dot=>dot.getBoundingClientRect());
     return matchMedia('print').matches||(a.left-g.right>=3&&r.left-a.right>=3&&g.left>=cell.getBoundingClientRect().left-1&&r.right<=cell.getBoundingClientRect().right+1);
    });
    const complete=[...document.querySelectorAll('.ssMotTable .ssCompleteCol')].map(cell=>[cell.getBoundingClientRect(),cell.querySelector('.ssCheck').getBoundingClientRect()]);
    const row=q('.ssWashHove'),label=row.querySelector('b');
    const labelStyle=getComputedStyle(label),rowStyle=getComputedStyle(row),roadLabelStyle=getComputedStyle(q('.ssFullRoadRow>b'));
    const plainBold=rowStyle.backgroundColor==='rgba(0, 0, 0, 0)'&&rowStyle.borderTopColor==='rgba(0, 0, 0, 0)'&&Number(labelStyle.fontWeight)===900&&parseFloat(labelStyle.fontSize)>parseFloat(roadLabelStyle.fontSize);
    const tyre=box('.ssTyreMeasure'),brakes=box('.ssHaynesLowerGrid>.ssRightStack'),position=box('.ssTyreMeasure tr>th:first-child'),last=box('.ssTyreMeasure tr:nth-child(2)>td:last-child');
    const rag=[...q('.ssTyreMeasure .ssCondition').children].map(dot=>dot.getBoundingClientRect());
    const compact=tyre.width<paper.width*.5&&position.width<tyre.width*.4&&brakes.left>=tyre.right&&brakes.top<=tyre.top&&rag.every(dot=>dot.left>=last.left-1&&dot.right<=last.right+1);
    const loweredWatermarks=[q('.ssTyreMeasure'),...sheet.querySelectorAll('.ssRightStack table')].every(table=>{
     const style=getComputedStyle(table),height=table.getBoundingClientRect().height;
     const size=parseFloat(style.backgroundSize.split(',')[1].trim().split(' ')[1])/100;
     const position=parseFloat(style.backgroundPositionY.split(',')[1])/100;
     const imageTop=height*(1-size)*position;
     return style.backgroundImage.includes(table.matches('.ssTyreMeasure')?'tyre.webp':'brake.webp')
      && imageTop>=table.rows[0].getBoundingClientRect().height && imageTop+height*size<=height;
    });
    const datesAligned=Math.abs(box('.ssDueSummary').left-box('.ssDueSummary>div:first-child').left)<=2&&box('.ssDueSummary>div:nth-child(3)').right<box('.ssDueSummary').right-20&&box('.ssDueMileage').left>=box('.ssDueSummary>div:nth-child(3)').right-1&&box('.ssDueMileage').right<=box('.ssDueSummary').right+1&&q('.ssDueMileage span').textContent==='141,456 miles'&&q('.ssDueMileage').scrollWidth<=q('.ssDueMileage').clientWidth+1;
    const bands=[...sheet.querySelectorAll('.ssHealthBand')].map(el=>el.getBoundingClientRect());
    const scoreRows=bands.every((rect,i)=>!i||(rect.top>=bands[i-1].bottom-1&&Math.abs(rect.left-bands[0].left)<1));
    const tyreTitle=q('.ssTyreMeasure').previousElementSibling;
    const headings=tyreTitle.innerText.trim()==='Tyres'&&q('.ssTyreMeasure th:nth-child(2)').textContent==='Tread depth (mm)'
     &&q('.ssMotTable').previousElementSibling.innerText.trim()==='Previous MOT advisories';
    const fluids=[...sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline')];
    const oilWidth=fluids[0].getBoundingClientRect().width/q('.ssFluidsHorizontal').getBoundingClientRect().width;
    const oilValues=sheet.querySelectorAll('.ssOilReference .ssField');
    const readableOil=oilValues.length===2&&[...oilValues].every(el=>parseFloat(getComputedStyle(el).fontSize)>=16&&Number(getComputedStyle(el).fontWeight)>=700);
    const noDuplicateBattery=!/Battery condition/.test(q('.ssOps').textContent);
    const fluidLayout=noDuplicateBattery&&readableOil&&oilValues[0].textContent.includes('5W-30 BMW Longlife-04')&&oilWidth<.28&&fluids.some(cell=>cell.textContent.includes('Coolant')&&cell.querySelector('label')?.textContent.trim()==='Tested');
    const filter=getComputedStyle(q('.ssOps').previousElementSibling,'::before').backgroundImage.includes('black-oil-filter.webp');
    const entry=q('.ssMileageEntry'),stored=entry.textContent;
    entry.textContent='';
    const mileageVisible=matchMedia('print').matches||getComputedStyle(entry,'::before').content.includes('Enter mileage')&&getComputedStyle(entry).borderTopStyle==='solid';
    entry.textContent=stored;
    const work=[...sheet.querySelectorAll('.ssPreHead')].find(el=>el.textContent==='Work Required').nextElementSibling;
    const header=box('.ssHeader'),logo=box('.ssWebsiteLogo');
    const largerLowerLogo=logo.width>header.width*(matchMedia("print").matches?.28:.30)&&logo.top>header.top+header.height*.22
     &&logo.bottom<=header.bottom-2&&logo.right<box('.ssPlate').left;
    const singleServiceLabel=getComputedStyle(q('.ssDocumentTitle')).display==='none'
     &&work.textContent==='Full Service'&&parseFloat(getComputedStyle(work).fontSize)>=18;
    const design=mileageVisible&&singleServiceLabel&&largerLowerLogo&&headings&&fluidLayout&&filter&&scoreRows&&box('.ssGuide').bottom<=box('.ssFullScore').top+1
     &&!q('.ssFluidsHorizontal').parentElement.contains(q('.ssHaynes'))
     &&sheet.querySelectorAll('.ssPre>div').length===4&&getComputedStyle(q('.ssRagDot.green')).backgroundColor==='rgb(255, 255, 255)'
     &&box('.ssOps').left<box('.ssHealthChecks').left;
    const ops=q('.ssOps'),opsCell=ops.rows[1].cells[0],healthCell=q('.ssHealthChecks td');
    const opsRoom=Math.max(0,box('.ssHealthChecks').bottom-box('.ssFilterNote').bottom);
    const readableOperations=ops.rows.length===11
     &&parseFloat(getComputedStyle(opsCell).fontSize)>parseFloat(getComputedStyle(healthCell).fontSize)
     &&opsRoom<=12&&box('.ssFilterNote').bottom<tyre.top
     &&[...ops.rows].slice(1).every(row=>row.cells.length===3
      &&row.getBoundingClientRect().height>=ops.rows[1].getBoundingClientRect().height-.5);
    return {readableOperations,opsRoom,scoreColours,finalChecks,spacedGroups,design,largerLowerLogo,logoGeometry:[logo.width/header.width,(logo.top-header.top)/header.height,header.bottom-logo.bottom,box(".ssPlate").left-logo.right],singleServiceLabel,loweredWatermarks,datesAligned,plainBold,align:valet.left>box('.ssRoadChecks').right-1&&Math.abs(yes.top-no.top)<=1,advisories:complete.every(([cell,tick])=>Math.abs(cell.left+cell.width/2-tick.left-tick.width/2)<=1),compact,fits:paper.width<=innerWidth+2&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+2};
   })()`);
   assert.ok(g.readableOperations&&g.scoreColours&&g.finalChecks&&g.spacedGroups&&g.design&&g.loweredWatermarks&&g.datesAligned&&g.plainBold&&g.align&&g.advisories&&g.compact&&g.fits,JSON.stringify({width,media,...g}));
  }
  assert.ok(await js(`(()=>{
   const sheet=document.querySelector('.servicePrint'),footer=sheet.querySelector('.ssFooter');
   const bounds=sheet.getBoundingClientRect();
   return getComputedStyle(sheet).justifyContent==='space-between'&&bounds.height>=273*96/25.4&&
    getComputedStyle(footer).position==='static'&&bounds.bottom-footer.getBoundingClientRect().bottom<8;
  })()`),'Full Service uses the printable height and keeps the footer in flow');
  for(const [width,medium] of [[1366,'screen'],[820,'screen'],[390,'screen'],[794,'print']]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
   await command('Emulation.setEmulatedMedia',{media:medium});
   const battery=await js(`(()=>{
    sizeServicePaper();
    const sheet=document.querySelector('.servicePrint'),panel=sheet.querySelector('.ssConditionFindings'),q=s=>sheet.querySelector(s);
    const score=q('.ssBatteryControls input'),verdict=q('.ssBatteryResult'),check=q('.ssAlignmentControl input');
    score.value='37';score.dispatchEvent(new Event('input',{bubbles:true}));
    if(!check.checked)check.click();
    const pass=q('.ssAlternatorChoices input[value=pass]'),fail=q('.ssAlternatorChoices input[value=fail]');
    pass.click();fail.click();
    const [badge,summary]=['.ssBatterySummary','.ssAlignmentSummary'].map(q);
    const inside=[badge,summary].every(el=>el.getBoundingClientRect().right<=sheet.getBoundingClientRect().right+1);
    return {inside,verdict:verdict.textContent,score:badge.textContent,tone:badge.dataset.tone,visible:(matchMedia('print').matches?summary:q('.ssAlignmentControl')).offsetHeight>0,text:summary.textContent,
      underTyres:!q('.ssTyreMeasure')||q('.ssTyreMeasure').nextElementSibling===q('.ssAlignmentFinding'),
      batteryPosition:(!q('.ssRightStack')||panel.parentElement===q('.ssRightStack'))&&!!q('.ssBatteryIcon'),
      alternator:fail.checked&&!pass.checked&&q('.ssAlternatorSummary').textContent==='Alternator test result: Fail',
      singleNotes:!!q('.ssUnifiedNotes')&&sheet.querySelectorAll('.ssNotesArea,.ssBrakeNotes,.ssBoxNotes').length===1&&!!q('.ssLower .ssUnifiedNotes')};
   })()`);
   assert.ok(battery.inside&&battery.visible&&battery.underTyres&&battery.batteryPosition&&battery.alternator&&battery.singleNotes&&battery.tone==='red'&&battery.verdict==='Replace'&&battery.score.includes('37%')&&battery.text.includes('uneven tyre wear'),JSON.stringify({width,medium,...battery}));
  }
  assert.equal(await js(`(()=>{
   const spec=document.querySelector('.ssOilReference:first-child .ssField'),existing=spec.textContent;
   const example='5W-30 BMW Longlife-04 · ACEA C3 · MB 229.51 approval';
   const set=value=>{spec.textContent=value;spec.dispatchEvent(new Event('input',{bubbles:true}));};
   set(example);const range=document.createRange();range.selectNodeContents(spec);
   const fits=spec.textContent===example&&range.getClientRects().length===1&&spec.scrollWidth<=spec.clientWidth+1;
   set(existing);return fits;
  })()`),true,'long oil approvals fit on one line without shortening the wording');
  const pdf=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,paperWidth:210/25.4,paperHeight:297/25.4});
  const output=(await PDFDocument.load(Buffer.from(pdf.data,'base64'))).getPages();
  assert.equal(output.length,1,'four MOT advisories and long sample notes still fit a single sheet');
  assert.ok(Math.abs(output[0].getWidth()-595)<2&&Math.abs(output[0].getHeight()-842)<2);
  const paperRenderer=readFileSync('public/js/vecta-recommended-work-paperwork.js','utf8').replace('export function','function');
  assert.equal(await js(`(()=>{
   ${paperRenderer}
   const sheet=document.querySelector('.servicePrint');
   const block=renderRecommendedWorkOnSheet(sheet,{items:[
    {key:'brake-fluid',label:'Brake fluid',state:'approved',reason:'Haynes: every 24 months.'},
    {key:'fuel-filter',label:'Diesel fuel filter',state:'deferred',reason:'Discuss at the next service.'}
   ]});
   return !!block&&block.textContent.includes('Work to carry out')&&block.textContent.includes('Advisories');
  })()`),true);
  const withWork=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,paperWidth:210/25.4,paperHeight:297/25.4});
  assert.equal((await PDFDocument.load(Buffer.from(withWork.data,'base64'))).getPageCount(),1,'approved work and an advisory stay on one A4');
  await js("document.querySelector('.ssRecommendedWork').remove()");

  assert.equal(await js("document.querySelector('.ssHaynesRecommendations').getBoundingClientRect().height"),0,'reference material stays outside the one-page print');
  await command('Emulation.setEmulatedMedia',{media:'screen'});
  assert.ok(await js("document.querySelector('.ssHaynesRecommendations').getBoundingClientRect().height>0"),'Haynes recommendations remain available to the mechanic');
  assert.ok(await js(`(async()=>{
   const saved=document.querySelector('.servicePrint'),loaded=saved.cloneNode(true);
   delete loaded.dataset.newMeasurements;
   loaded.querySelector('.ssDocumentTitle').textContent='Full Service';
   loaded.querySelector('.ssFullWorkRequired').textContent='Full Service and inspect rear brakes';
   const old=loaded.querySelector('.ssTreadDepth');old.textContent='4.8';old.setAttribute('contenteditable','true');
   const spare=loaded.querySelector('.ssTyreMeasure tr:last-child .ssPressure');spare.textContent='';
   saved.replaceWith(loaded);
   await initHaynesServiceSheet(loaded,'WW77 WWW','service');
   if(getComputedStyle(loaded.querySelector('.ssDocumentTitle')).display!=='none'||loaded.querySelector('.ssFullWorkRequired').textContent!=='Full Service')return false;
   if(loaded.querySelectorAll('.ssPowerSteeringFluid').length!==1||!loaded.querySelector('.ssPowerSteeringFluid .selected'))return false;
   const mot=loaded.querySelector('.ssMotTable'),cells=[...mot.querySelectorAll('td:first-child')];
   if(mot.classList.contains('ssNoAdvisories'))return false;
   for(const cell of cells)cell.textContent='';
   cells[0].dispatchEvent(new Event('input',{bubbles:true}));
   if(!getComputedStyle(cells[0],'::before').content.includes('Previous MOT advisories not confirmed'))return false;
   cells[1].textContent='Tyre worn';cells[1].dispatchEvent(new Event('input',{bubbles:true}));
   if(mot.classList.contains('ssNoAdvisories'))return false;
   const pressure=loaded.querySelector('.ssPressure'),plus=pressure.querySelector('[data-step="1"]');
   plus.dataset.step='0.1';plus.click();
   if(pressure.querySelector('.ssMeasureValue').textContent!=='36')return false;
   return old.querySelector('.ssMeasureValue').textContent==='4.8'&&spare.querySelector('.ssMeasureValue').textContent===''&&loaded.querySelectorAll('.ssFullScore').length===1;
  })()`),'reopening displays only the service type, retains existing readings and leaves an unmeasured historical spare blank');
  await command('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
  const chooser=await js(`(async()=>{
   const select=chooseWorkshopServiceSheet();
   const dialog=document.querySelector('dialog[open]');
   const width=dialog.getBoundingClientRect().width;
   dialog.querySelector('[value="full"]').click();
   const chosen=await select;
   const cancel=chooseWorkshopServiceSheet();
   document.querySelector('dialog[open] [value=""]').click();
   return {width,chosen,removed:!dialog.isConnected,cancel:await cancel};
  })()`);
  assert.ok(chooser.width>0&&chooser.width<=390&&chooser.chosen==='full'&&chooser.removed&&chooser.cancel==='',JSON.stringify(chooser));
 }finally{socket?.close();proc.kill();await delay(150);rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
});
