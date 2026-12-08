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
test('Interim paperwork has bigger details, car and lower areas on screen and stays on one A4 page',{skip:!chrome,timeout:30000},async()=>{
 const dir=mkdtempSync(join(tmpdir(),'vecta-interim-print-'));
 const source=readFileSync('index.html','utf8');
 const head=source.split('</head>')[0];
 const styles=Array.from(head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
 const css=readFileSync('public/js/haynes-service-sheet.css','utf8');
 const start=source.indexOf('  var ops=inspection?',source.indexOf('async function printService('));
 const end=source.indexOf("  document.getElementById('printSheet').innerHTML=html;await openServicePreview(j)",start);
 assert.ok(start>0&&end>start);
 const render=Function('j','inspection','interimService','kind','esc','dvsaAdvisoryArray','paperworkTitle','serviceSheetSummaryHtml','emailLinkHtml','confirmedJobMileage','serviceSectionTitle',source.slice(start,end)+'return html;');
 const row={registration:'WW77 WWW',vehicle:'BMW 120d 2.0 M Sport Automatic Diesel Hatchback',id:'example-interim',job_type:'MOT || Oil & Filter Change',customer_name:'Sample customer with a longer name',customer_phone:'07700 900123',customer_email:'longer.name@example.invalid',booking_date:'2026-12-08',technician_notes:'Example of a longer note. Tech found the vehicle needed checks before return. Customer advised. Larger writing space should stay visible and printable.'};
 const sheet=render(row,false,true,'service',String,()=>Array.from({length:6},(_,i)=>'Advisory '+(i+1)+' — tyre tread or brake component to monitor; check at the next inspection.'),()=>'Service Sheet',()=>'<div class="ssDueSummary"><div><b>MOT due</b><span>02/06/2027</span></div><div><b>Tax due</b><span>DD/MM/YYYY</span></div><div><b>Next service due</b><span>24/11/2027</span></div></div>',value=>value,()=>123456,(_,title)=>'<div class="ssTitle">'+title+'</div>');
 const page=join(dir,'sheet.html');
 writeFileSync(page,`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${styles}<style>${css}</style>
 <div id="printSheet" class="printSheet">${sheet}</div><script>${readFileSync('public/js/vecta-ev-service.js','utf8')}</script><script>${readFileSync('public/js/haynes-service-sheet.js','utf8')}</script>`);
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
  for(const [width,media] of [[1366,'screen'],[820,'screen'],[375,'screen'],[390,'screen'],[430,'screen'],[794,'print']]){
   await command('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
   await command('Emulation.setEmulatedMedia',{media});
   const g=await js(`(()=>{
    const q=s=>document.querySelector(s),box=s=>q(s).getBoundingClientRect(),sheet=q('.servicePrint');
    sizeServicePaper();
    const header=box('.ssHeader'),title=box('.ssDocumentTitle'),art=box('.ssHaynesVehicle img'),plate=box('.ssPlate'),badge=box('.ssManufacturerLogo'),vehicle=box('.ssHaynesHeaderInfo'), customer=box('.ssInfo'),paper=box('#printSheet');
    const notes=box('.ssNotesArea'),advs=box('.ssMotTable');
    const enlarged=[q('.ssHaynesHeaderInfo'),q('.ssInfo .ssInfoRow')].every(el=>parseFloat(getComputedStyle(el).fontSize)>=13);
    sheet.classList.remove('ssInterimLayout');
    const oldArt=box('.ssHaynesVehicle img'),oldNotes=box('.ssNotesArea'),oldAdvs=box('.ssMotTable');
    sheet.classList.add('ssInterimLayout');
    return {enlarged,newNotes:notes.height,oldNotes:oldNotes.height,newAdvs:advs.height,oldAdvs:oldAdvs.height,art:art.width,plate:plate.right,logo:badge.right,noOverlap:plate.right<=art.left+1&&badge.right<=art.left+1&&vehicle.right<=art.left+1,artBigger:art.width>=oldArt.width*1.1&&art.height>=oldArt.height*1.1,notesBigger:notes.height>oldNotes.height+15*paper.width/794,advsBigger:advs.height>oldAdvs.height+1, titleBelow:title.top>=header.bottom-1,customerBelow:customer.top>=title.bottom, fits:paper.width<=innerWidth+2&&document.documentElement.scrollWidth<=document.documentElement.clientWidth+2};
   })()`);
   assert.ok(g.enlarged&&g.noOverlap&&g.artBigger&&g.notesBigger&&g.advsBigger&&g.titleBelow&&g.customerBelow&&g.fits,JSON.stringify({width,media,...g}));
  }
  const pdf=await command('Page.printToPDF',{preferCSSPageSize:true,printBackground:true,paperWidth:210/25.4,paperHeight:297/25.4});
  const output=(await PDFDocument.load(Buffer.from(pdf.data,'base64'))).getPages();
  assert.equal(output.length,1,'six MOT advisories and long sample notes still fit a single sheet');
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
