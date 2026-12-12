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
test('Interim paperwork shares the Full Service header and stays on one A4 page',{skip:!chrome,timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'vecta-interim-print-'));
 const source=readFileSync('index.html','utf8');
 const head=source.split('</head>')[0];
 const styles=Array.from(head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
 const css=readFileSync('public/js/haynes-service-sheet.css','utf8');
 const start=source.indexOf('  var ops=inspection?',source.indexOf('async function printService('));
 const end=source.indexOf("  document.getElementById('printSheet').innerHTML=html;await openServicePreview(j)",start);
 assert.ok(start>0&&end>start);
 const render=Function('j','inspection','interimService','kind','esc','dvsaAdvisoryArray','paperworkTitle','serviceSheetSummaryHtml','emailLinkHtml','confirmedJobMileage','serviceSectionTitle',source.slice(start,end)+'return html;');
 const row={registration:'WW77 WWW',vehicle:'BMW 120d 2.0 M Sport Automatic Diesel Hatchback',id:'example-interim',job_type:'MOT || Oil & Filter Change',technician:'Test Technician',dvsa_mot_tests:[{completedDate:'2026-06-08'}],customer_name:'Sample customer with a longer name',customer_phone:'07700 900123',customer_email:'longer.name@example.invalid',booking_date:'2026-12-08',technician_notes:'Example of a longer note. Tech found the vehicle needed checks before return. Customer advised. Larger writing space should stay visible and printable.'};
 const dates=Function('serviceSheetDueData','esc','serviceSheetDate',source.slice(source.indexOf('function serviceSheetDateInput('),source.indexOf('function isRoadGoingServiceJob('))+'return serviceSheetSummaryHtml;')(
  ()=>({motDue:'2027-06-02',taxDue:'',nextServiceDue:'2027-11-24'}),String,iso=>iso.split('-').reverse().join('/'));
 const sheet=render(row,false,true,'service',String,()=>[],()=>'Service Sheet',dates,value=>value,()=>123456,(_,title)=>'<div class="ssTitle">'+title+'</div>');
 const page=join(dir,'sheet.html');
 writeFileSync(page,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}<style>${css}</style>
 <div id="printSheet" class="printSheet">${sheet}</div><script>${readFileSync('public/js/vecta-ev-service.js','utf8')}</script><script>${readFileSync('public/js/vecta-job-mot-advisories.js','utf8')}</script><script>${readFileSync('public/js/haynes-service-sheet.js','utf8')}</script>`);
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
  assert.equal(await js(`(async()=>{
   while(typeof initHaynesServiceSheet!=='function')await new Promise(resolve=>setTimeout(resolve,25));
   const sheet=document.querySelector('.servicePrint');
   prepareBookedPaperwork(sheet,${JSON.stringify(row)});
   window.app={jobs:[${JSON.stringify(row)}]};
   window.fetch=async url=>({json:async()=>String(url).includes('supabase-config')?{haynesServiceTest:true}:{status:'MATCHED',result:{registration:'WW77 WWW',selected:0,oil:[{specification:'5W-30 BMW Longlife-04',capacity:'5.2 L'}]}}});
   await initHaynesServiceSheet(sheet,'WW77 WWW','service');
   const summary=sheet.querySelector('.ssEngineOilSummary'),edit=summary.querySelector('button'),fluids=sheet.querySelector('.ssFluidsHorizontal'),mot=sheet.querySelector('.ssMotTable');
   for(let i=0;i<60&&!summary.textContent.includes('BMW Longlife-04');i++)await new Promise(resolve=>setTimeout(resolve,15));
   if(!summary.textContent.includes('5.2 L')||getComputedStyle(fluids).display!=='none'||!edit)throw Error('oil: '+summary.textContent+' / '+getComputedStyle(fluids).display);
   edit.click();if(getComputedStyle(fluids).display==='none'||edit.getAttribute('aria-expanded')!=='true')throw Error('oil editor did not open');
   edit.click();
   const first=mot.querySelector('td');
   if(!getComputedStyle(first,'::before').content.includes('Previous MOT advisories not confirmed'))throw Error('Blank history was reported as clear');
   await window.VectaJobMotAdvisories.paperworkMot(${JSON.stringify(row)},'WW77 WWW',Promise.resolve({registration:'WW77WWW',motTests:[{completedDate:'2026-06-08',defects:[]}]}));
   if(!mot.classList.contains('ssNoAdvisories')||!getComputedStyle(first,'::before').content.includes('No previous MOT advisories'))throw Error('MOT: '+mot.className+' / '+getComputedStyle(first,'::before').content);
   first.textContent='Example real advisory';first.dispatchEvent(new Event('input',{bubbles:true}));
   if(mot.classList.contains('ssNoAdvisories'))throw Error('placeholder remained with a real advisory');
   for(let i=1;i<mot.rows.length;i++)mot.rows[i].cells[0].textContent='Advisory '+i+' — tyre tread or brake component to monitor; check at the next inspection.';
   if(sheet.querySelector('.ssDocumentTitle').textContent!=='Interim service sheet'||sheet.querySelector('.ssTechnicianValue')?.textContent!=='Test Technician'||Array.from(sheet.querySelectorAll('.ssPreHead')).some(el=>el.textContent==='Work Required'))throw Error('Header: '+sheet.querySelector('.ssDocumentTitle').textContent+' / '+sheet.querySelector('.ssTechnicianValue')?.textContent);
   const logo=sheet.querySelector('.ssWebsiteLogo');
   logo.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/vecta-service-logo.webp')).href)};
   const badge=document.createElement('img');badge.className='ssManufacturerLogo';badge.alt='BMW';
   badge.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/manufacturers/bmw.svg')).href)};
   const car=sheet.querySelector('.ssHaynesVehicle'),image=document.createElement('img');
   image.src=${JSON.stringify(pathToFileURL(join(process.cwd(),'public/assets/progress/cm14kel-ready.webp')).href)};image.alt='Vehicle artwork';car.before(badge);car.appendChild(image);
   await Promise.all([logo.decode(),badge.decode(),image.decode(),document.fonts.ready]);
   document.body.classList.add('servicePreviewing');
   sizeServicePaper();
   return !sheet.querySelector('.ssWashHove')&&sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline').length===2&&sheet.querySelectorAll('.ssOps tr').length===6;
  })()`),true);
  for(const [width,media] of [[1366,'screen'],[820,'screen'],[320,'screen'],[375,'screen'],[390,'screen'],[430,'screen'],[794,'print']]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
   await command('Emulation.setEmulatedMedia',{media});
   const g=await js(`(()=>{
    const q=s=>document.querySelector(s),box=s=>q(s).getBoundingClientRect(),sheet=q('.servicePrint');
    sizeServicePaper();
    const header=box('.ssHeader'),art=box('.ssHaynesVehicle img'),plate=box('.ssPlate'),badge=box('.ssManufacturerLogo'),info=box('.ssInfo'),paper=box('#printSheet'),due=box('.ssDueSummary'),pre=box('.ssPre');
    const dateLabels=[...sheet.querySelectorAll('.ssDueSummary b')].map(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getClientRects().length;});
    const dateFields=[...sheet.querySelectorAll('.ssDueDateDisplay')].map(el=>el.getBoundingClientRect());
    const calcZoom=box('.servicePrint').width/sheet.offsetWidth;
    return {
      datesFit:dateLabels.length===3&&dateLabels.every(n=>n===1)&&dateFields.every(r=>r.left>=due.left&&r.right<=due.right&&r.width>0),
      gaps:[box('.ssLower').top-box('.ssTopGrid').bottom,box('.ssBottom').top-box('.ssLower').bottom],
      sheetScale:calcZoom,
      printSpacing:getComputedStyle(sheet).justifyContent==='space-between'&&
       getComputedStyle(q('.ssFooter')).position==='static'&&
       box('.ssFooter').top-box('.ssUnifiedNotes').bottom<45&&
       box('.servicePrint').bottom-box('.ssFooter').bottom<9&&
       box('.ssTopGrid').top-box('.ssSection:has(.ssFluidsHorizontal)').bottom>=12,

      arrangement:badge.bottom<=plate.top+3&&Math.abs((badge.left+badge.right)-(plate.left+plate.right))<8&&plate.right<=art.left+2,
      headerDetails:info.top>=header.bottom-2&&due.top>=info.bottom-2&&pre.top>=due.bottom-2,
      opsFont:parseFloat(getComputedStyle(q('.ssOps td')).fontSize),notesHeight:box('.ssNotesArea').height,
      titleVisible:getComputedStyle(q('.ssDocumentTitle')).display!=='none',
      oilHidden:getComputedStyle(q('.ssFluidsHorizontal')).display==='none',
      fits:paper.width<=innerWidth+2&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+2
    };
   })()`);
   assert.ok(g.arrangement&&g.headerDetails&&g.opsFont>=11&&g.notesHeight>0&&g.titleVisible&&g.oilHidden&&g.fits&&g.datesFit&&g.sheetScale>0&&g.gaps.every(gap=>gap>=4*g.sheetScale)&&(media!=='print'||g.printSpacing),JSON.stringify({width,media,...g}));
  }
  for(const [width,medium] of [[1366,'screen'],[820,'screen'],[390,'screen'],[794,'print']]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
   await command('Emulation.setEmulatedMedia',{media:medium});
   const battery=await js(`(()=>{
    sizeServicePaper();
    const sheet=document.querySelector('.servicePrint'),panel=sheet.querySelector('.ssConditionFindings'),q=s=>sheet.querySelector(s);
    const score=q('.ssBatteryControls input'),verdict=q('select'),check=q('.ssAlignmentControl input');
    score.value='37';score.dispatchEvent(new Event('input',{bubbles:true}));
    verdict.value='replace';verdict.dispatchEvent(new Event('change',{bubbles:true}));
    if(!check.checked)check.click();
    const pass=q('.ssAlternatorChoices input[value=pass]'),fail=q('.ssAlternatorChoices input[value=fail]');
    pass.click();fail.click();
    const [badge,summary]=['.ssBatterySummary','.ssAlignmentSummary'].map(q);
    const inside=[badge,summary].every(el=>el.getBoundingClientRect().right<=sheet.getBoundingClientRect().right+1);
    return {inside,score:badge.textContent,tone:badge.dataset.tone,visible:(matchMedia('print').matches?summary:q('.ssAlignmentControl')).offsetHeight>0,text:summary.textContent,
      underTyres:!q('.ssTyreMeasure')||q('.ssTyreMeasure').nextElementSibling===q('.ssAlignmentFinding'),
      batteryPosition:(!q('.ssRightStack')||panel.parentElement===q('.ssRightStack'))&&!!q('.ssBatteryIcon'),
      alternator:fail.checked&&!pass.checked&&q('.ssAlternatorSummary').textContent==='Alternator test result: Fail',
      singleNotes:!!q('.ssUnifiedNotes')&&sheet.querySelectorAll('.ssNotesArea,.ssBrakeNotes,.ssBoxNotes').length===1&&!!(q('.ssUnifiedNotes').compareDocumentPosition(q('.ssBottom'))&Node.DOCUMENT_POSITION_PRECEDING)};
   })()`);
   assert.ok(battery.inside&&battery.visible&&battery.underTyres&&battery.batteryPosition&&battery.alternator&&battery.singleNotes&&battery.tone==='red'&&battery.score.includes('37%')&&battery.text.includes('uneven tyre wear'),JSON.stringify({width,medium,...battery}));
  }
  const pdf=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,paperWidth:210/25.4,paperHeight:297/25.4});
  const output=(await PDFDocument.load(Buffer.from(pdf.data,'base64'))).getPages();
  assert.equal(output.length,1,'MOT advisories and long sample notes still fit a single sheet');
  assert.ok(Math.abs(output[0].getWidth()-595)<2&&Math.abs(output[0].getHeight()-842)<2);
  assert.equal(await js(`(()=>{
   document.querySelector('.servicePrint').insertAdjacentHTML('beforeend','<section class="ssSection ssHaynesRecommendations"><div class="ssTitle">Manufacturer recommendations</div><ul><li>Sample item for a separate check</li></ul></section>');
   return document.querySelector('.ssHaynesRecommendations').getBoundingClientRect().height>0;
  })()`),true,'manufacturer recommendations must stay visible in print');
  const withRecommendations=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,paperWidth:210/25.4,paperHeight:297/25.4});
  const withReverse=(await PDFDocument.load(Buffer.from(withRecommendations.data,'base64'))).getPages();
  assert.equal(withReverse.length,2,'a non-empty manufacturer recommendation still prints separately');
 }finally{socket?.close();proc.kill();await delay(150);rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
});
