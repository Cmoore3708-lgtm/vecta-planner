import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {existsSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseHTML} from 'linkedom';
import {mechanicVariant} from '../../scripts/mechanic-variant.mjs';

const main=readFileSync('index.html','utf8');
const lookup=readFileSync('public/js/haynes-job-tools.js','utf8').match(/form\.innerHTML='([^']+)'/)[1];

function fixture(entry,mechanic,viewport){
 const {document}=parseHTML(entry);
 const styles=Array.from(document.querySelectorAll('style,link[rel=stylesheet]'),node=>node.tagName==='STYLE'?node.outerHTML:
  '<style>'+readFileSync('public'+node.getAttribute('href'),'utf8')+'</style>').join('');
 const header=document.querySelector('header.top');
 header.querySelector('#viewTitle').textContent='Dashboard';
 header.querySelector('#dashboardDayName').classList.add('show');
 header.querySelector('#dashboardDayName').textContent='Wednesday 30th';
 if(header.querySelector('#dashboardBookedTodayValue'))header.querySelector('#dashboardBookedTodayValue').textContent='£2,194.16';
 header.querySelector('#nav').innerHTML=(mechanic?['Dashboard','Staff']:['Dashboard','Fleet Manager','Jobs','Financial','Invoices','Website Bookings','Reports','Staff','Settings']).map(label=>'<button>'+label+'</button>').join('');
 header.querySelector('.plannerGlobalSearchWrap')?.insertAdjacentHTML('beforebegin','<form class="haynesDashboardLookup" id="haynesDashboardLookup">'+lookup+'</form>');
 const planner='<div class="gridMetrics plannerMetrics">'+['Alfie','Chris','Anyone','Total'].map(label=>'<div class="metric techDualMetric"><small>'+label+'</small><strong>69%</strong></div>').join('')+'</div>'+
  '<div class="mobilePlanner"><section class="mobileGroup"><div class="mobileGroupHead">Alfie</div><div class="mobileJob hasHaynesDashboardImage" data-open-job="test-job" data-visit-state="waiting"><div class="mobileJobTop">Sample vehicle</div><span class="dashboardPickupBadge" title="Before end of shift 3:18">Collection 3:18</span><img class="haynesDashboardImage" alt="Vehicle" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22150%22 height=%2296%22/%3E"><b>Replace front and rear brake pads please</b><select class="visitSelector"><option>Waiting</option></select></div></section><section class="provisionalBookingsPanel">Provisional bookings</section></div>';
 return '<!doctype html><meta name="viewport" content="width=device-width">'+styles+'<div class="app"><main class="main">'+header.outerHTML+
  '<section class="content" id="content">'+planner+'</section></main></div><script>('+check.toString()+')('+mechanic+','+viewport+')</script>';
}
function check(mechanic,viewport){
 const problems=[], measurements=[];
 const verify=(ok,label)=>{if(!ok)problems.push(label)};
 const header=document.querySelector('.top'), visitors=document.querySelector('#websiteVisitorStats');
 const inspect=()=>{
  const bounds=header.getBoundingClientRect(),r=el=>el.getBoundingClientRect();
  const lookup=document.querySelector('#haynesDashboardLookup'),search=document.querySelector('.plannerGlobalSearchWrap');
  const nav=document.querySelector('#nav');
  for(const node of [...header.querySelectorAll('.workshopHeaderBrand,.workshopHeaderBrand>img,.workshopHeaderBrand>span,#websiteVisitorStats,.mobileCalendarBtn,.dateCtl,#todayBtn,#dashboardBookedToday,#nav,#newJobTop,#newTaskTop,#newQuoteTop'),lookup,search,document.querySelector('.content')].filter(Boolean)){
   const rect=r(node);
   if(rect.width)verify(rect.left>=-1&&rect.right<=viewport+1,(node.id||node.className)+' outside page '+Math.round(rect.right));
  }
  verify(document.documentElement.scrollWidth<=viewport+1,'page width '+document.documentElement.scrollWidth);
  if(viewport<=600&&lookup&&search){
   verify(r(lookup).width<=244&&r(lookup).width>=184,'registration width '+r(lookup).width);
   verify(r(search).width<=288&&r(search).width>=(mechanic?110:184),'search width '+r(search).width);
   verify(parseFloat(getComputedStyle(search.querySelector('input')).fontSize)>=16,'search focus does not require iOS auto-zoom');
   verify(r(lookup).right<bounds.right-18&&r(search).right<bounds.right-18,'both fields are shorter than the header');
   const button=lookup.querySelector('button');verify(r(button).width>=32&&r(button).right<=r(lookup).right,'registration button is reachable');
   if(!mechanic)verify(nav.scrollWidth>nav.clientWidth,'long nav scrolls independently');
  }
  if(!mechanic&&viewport<=600){
   const card=document.querySelector('.mobileJob'),badge=r(card.querySelector('.dashboardPickupBadge')),car=r(card.querySelector('img')),work=r(card.querySelector('b')),status=r(card.querySelector('select'));
   verify(badge.top>=car.bottom&&badge.right<=car.right+1&&badge.right>=car.right-8,'pickup badge under the car');
   verify(badge.bottom<=work.top&&badge.bottom<status.top,'pickup badge clears work and visit status');
   verify(badge.width<=110&&badge.height<=18,'collection is a small single-line label');
   verify(card.querySelector('.dashboardPickupBadge').scrollWidth<=Math.ceil(badge.width),'collection fits within its label');
  }
  if(viewport>=1251&&lookup)verify(Math.abs(r(lookup).width-260)<1,'desktop registration unchanged');
  measurements.push([document.documentElement.scrollWidth,Math.round(r(header).width),Math.round(lookup?r(lookup).width:0),Math.round(search?r(search).width:0)].join('/'));
 };
 inspect();
 if(!mechanic&&visitors){
  const button=document.createElement('button');button.className='visitorTrigger';
  button.innerHTML='<span class="visitorHeading">Website visitors</span><span class="visitorDay">Today<strong>9999</strong></span><span class="visitorDay">Yesterday<strong>12345</strong></span>';
  visitors.replaceChildren(button);visitors.hidden=false;inspect();
 }
 parent.postMessage({page:location.pathname.split('/').pop(),result:problems.join(', ')||'PASS',measurements},'*');
}

test('phone dashboard controls fit without page overflow, before and after visitor stats load',{
 skip:!process.env.GITHUB_ACTIONS&&!process.env.VECTA_CHROME_BIN,timeout:120000
},async()=>{
 const directory=mkdtempSync(path.join(tmpdir(),'vecta-phone-width-'));
 try{
  const frames=[];
  for(const mechanic of [false,true]){
   for(const width of [320,375,430,520,600,820,1440]){
    const name=(mechanic?'mechanic':'main')+'-'+width+'.html';
    writeFileSync(path.join(directory,name),fixture(mechanic?mechanicVariant(main):main,mechanic,width));
    frames.push('<iframe width="'+width+'" height="850" src="'+name+'"></iframe>');
   }
  }
  const report=path.join(directory,'report.html');
  writeFileSync(report,'<!doctype html><pre id="results"></pre><script>onmessage=e=>{const d=e.data;results.textContent+=d.page+" "+d.measurements.join(",")+" "+d.result+"\\n"}</script>'+frames.join(''));
  const profile=path.join(directory,'profile');
  const chrome=spawn(process.env.VECTA_CHROME_BIN||'google-chrome',['--headless','--no-sandbox','--disable-gpu','--disable-background-networking','--no-first-run','--user-data-dir='+profile,'--remote-debugging-port=0',pathToFileURL(report).href],{stdio:'ignore'});
  let socket,results=[];
  try{
   const portFile=path.join(profile,'DevToolsActivePort');
   for(let i=0;i<200&&!existsSync(portFile);i++)await delay(50);
   assert.ok(existsSync(portFile),'Chromium did not start');
   const port=readFileSync(portFile,'utf8').split('\n')[0];
   const pages=await fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
   const page=pages.find(p=>p.type==='page'&&p.url.endsWith('/report.html'));
   assert.ok(page,'test page not found');
   socket=new WebSocket(page.webSocketDebuggerUrl);
   await new Promise((resolve,reject)=>{socket.onopen=resolve;socket.onerror=reject});
   let seq=0;
   for(let i=0;i<100;i++){
    const id=++seq;
    const report=await new Promise((resolve,reject)=>{
     const timer=setTimeout(()=>reject(Error('Browser response timed out')),5000);
     socket.onmessage=e=>{const d=JSON.parse(e.data);if(d.id===id){clearTimeout(timer);resolve(d.result?.result?.value||'')}};
     socket.send(JSON.stringify({id,method:'Runtime.evaluate',params:{expression:"document.querySelector('#results')?.textContent"}}));
    });
    results=report.trim().split('\n').filter(Boolean);
    if(results.length===frames.length)break;
    await delay(100);
   }
  }finally{socket?.close();chrome.kill();}
  assert.equal(results.length,frames.length,results.join('\n'));
  for(const result of results)assert.match(result,/ PASS$/,results.join('\n'));
 }finally{rmSync(directory,{force:true,recursive:true})}
});
