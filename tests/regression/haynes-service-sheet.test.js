import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML,DOMParser} from 'linkedom';
import {renewalDecision} from '../../public/js/vecta-haynes-renewals.js';
import {recommendationItems} from '../../public/js/vecta-recommended-work.js';
import {renderRecommendedWorkOnSheet} from '../../public/js/vecta-recommended-work-paperwork.js';
const source=readFileSync(new URL('../../public/js/haynes-service-sheet.js',import.meta.url),'utf8');
const vehicle={registration:'FX69XWU',vehicle:'NISSAN Qashqai (J11) 1.7 dCi',engineCode:'R9N-401',modelYears:'2018 - 2020',imageUrl:'https://www.haynespro-assets.com/workshop/images/123.svg'};
const data={vehicle,mileage:50000,period:'mp_1',periods:[{id:'mp_1',label:'50,000 miles/48 months'}],conditions:'Normal conditions (United Kingdom)',parts:['Oil filter','Filter, cabin air'],additional:['Renew fuel filter every 37,500 miles/36 months'],oil:[{specification:'SAE 5W-30 · ACEA C3',capacity:'Engine sump, including filter 5.9 (l)',applicability:'Engine (except North America)'}],ageMonths:84,fetchedAt:'2026-10-06T10:00:00Z'};
function setup(service){const {document,window}=parseHTML('<html><body><div class="servicePrint"><div class="ssHeader"></div><div class="ssInfo"><span class="ssMileageEntry">50000</span></div><div class="ssFluidsHorizontal"><div class="ssField"></div><div class="ssField"></div></div></div></body></html>');const context={window,document,URLSearchParams,AbortSignal,setTimeout,clearTimeout,console,fetch:async (url,options)=>({json:async()=>url.includes('supabase-config')?{haynesServiceTest:true}:url.includes('haynes-vehicle')?{status:'MATCHED',vehicle}:await service(url,options)})};vm.runInNewContext(source,context);return{document,window,sheet:document.querySelector('.servicePrint')};}
const settle=()=>new Promise(r=>setImmediate(r));
test('service sheet saves a supplier snapshot, preserves mechanic oil edits, and clears stale requirements immediately on mileage change',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'MATCHED',result:data}));
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.match(sheet.textContent,/SAE 5W-30/);assert.equal(sheet.querySelector('.ssHaynesVehicle img').getAttribute('src'),vehicle.imageUrl);
 assert.equal(sheet.querySelector('.ssField').textContent,data.oil[0].specification);
 assert.equal(sheet.querySelector('.ssHaynesConfirm'),null);assert.equal(sheet.querySelector('.ssHaynesOilReference'),null);
 const saved=sheet.outerHTML;assert.match(saved,/5.9/);assert.match(saved,/Scheduled parts/);
 sheet.querySelector('.ssField').textContent='Technician-approved alternative';
 const field=sheet.querySelector('.ssMileageEntry');field.textContent='60000';field.dispatchEvent(new window.Event('input'));
 assert.equal(sheet.querySelector('.ssHaynesData').textContent,'');assert.equal(sheet.querySelectorAll('.ssField')[1].textContent,'');assert.equal(sheet.querySelector('.ssField').textContent,'Technician-approved alternative');
 // Remove sheet before debounced refresh; a detached sheet cannot receive another vehicle's data.
 sheet.remove();await new Promise(r=>setTimeout(r,950));
});
test('late lookup response cannot populate a changed odometer reading',async()=>{
 let resolve;const response=new Promise(r=>{resolve=r;});const {window,sheet}=setup(()=>response);
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 sheet.querySelector('.ssMileageEntry').textContent='51000';resolve({status:'MATCHED',result:data});await settle();
 assert.equal(sheet.querySelector('.ssHaynesData').textContent,'');assert.equal(sheet.querySelector('.ssField').textContent,'');
});
test('changing mileage requests a fresh automatic interval and replaces the service parts',async()=>{
 const requests=[];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;requests.push({mileage:q.get('mileage'),period:q.get('period')});const miles=Number(q.get('mileage'));return {status:'MATCHED',result:{...data,mileage:miles,period:miles===50000?'mp_1':'mp_2',periods:[{id:'mp_2',label:'75,000 miles/72 months'}],parts:miles===50000?data.parts:['Oil filter','Fuel filter']}};});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 const field=sheet.querySelector('.ssMileageEntry');field.textContent='75000';field.dispatchEvent(new window.Event('input'));
 assert.equal(sheet.querySelector('.ssHaynesData').textContent,'');
 await new Promise(r=>setTimeout(r,1000));await settle();
 assert.deepEqual(requests.at(-1),{mileage:'75000',period:''});
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Fuel filter/);
 assert.doesNotMatch(sheet.querySelector('.ssHaynesParts').textContent,/cabin air/);
 assert.match(sheet.querySelector('.ssHaynesStatus').textContent,/75,000/);
 sheet.remove();
});
test('compact inspection layout moves existing fields without losing technician entries',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'MATCHED',result:data}));
 const sections=document.createElement('div');sections.innerHTML='<div class="ssHealth"></div><div class="ssMeasureGrid"><section><span contenteditable="true">6mm</span></section><div class="ssRightStack"><section>Brake pads</section><section>Brake discs</section></div></div><div class="ssLower"><section>MOT advisory</section><section><span contenteditable="true">Mechanic note</span></section></div><div class="ssBottom"><div class="ssGuide">Condition guide</div></div>';
 sheet.appendChild(sections);const fields=[...sections.querySelectorAll('[contenteditable]')];
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.equal(sheet.querySelector('.ssHealth .ssGuide').textContent,'Condition guide');
 assert.equal(sheet.querySelector('.ssHaynesLowerGrid').children.length,3);
 assert.ok(fields.every(field=>sheet.contains(field)));
 assert.equal(fields[1].textContent,'Mechanic note');sheet.remove();
});
test('Haynes marks scheduled filters as required without marking work completed and clears stale ticks',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'MATCHED',result:{...data,additional:['Renew air filter every 37,500 miles/36 months']}}));
 const table=document.createElement('table');table.className='ssOps';table.innerHTML='<tr><th>Item</th><th>Completed</th></tr>'+['Interim service','Air filter','Pollen filter','Fuel filter'].map(label=>'<tr><td>'+label+'</td><td class="ssDone"><span class="ssCheck selected">✓</span></td></tr>').join('');sheet.appendChild(table);
 const completed=[...table.querySelectorAll('.ssCheck')];
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 const rows=[...table.querySelectorAll('tr')].slice(1);
 assert.deepEqual(rows.map(row=>row.querySelector('.ssHaynesRequiredCheck').getAttribute('aria-checked')),['true','false','true','false']);
 assert.ok(completed.every(cell=>cell.classList.contains('selected')));
 const field=sheet.querySelector('.ssMileageEntry');field.textContent='60000';field.dispatchEvent(new window.Event('input'));
 assert.ok(rows.every(row=>row.querySelector('.ssHaynesRequiredCheck').getAttribute('aria-checked')==='false'));
 assert.ok(completed.every(cell=>cell.classList.contains('selected')));sheet.remove();await new Promise(r=>setTimeout(r,950));
});

test('recommendations move to a separate saved page and clear when mileage changes',async()=>{
 const {window,sheet}=setup(async()=>({status:'MATCHED',result:data}));
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 const page=sheet.querySelector('.ssHaynesRecommendations');
 assert.ok(page);assert.equal(page.parentNode,sheet);
 assert.match(page.textContent,/FX69XWU.*50,000/);
 assert.match(page.textContent,/Renew fuel filter/);
 assert.doesNotMatch(sheet.querySelector('.ssHaynesData').textContent,/Renew fuel filter/);
 assert.match(sheet.outerHTML,/ssHaynesRecommendations/);
 sheet.querySelector('.ssMileageEntry').dispatchEvent(new window.Event('input'));
 assert.equal(sheet.querySelector('.ssHaynesRecommendations'),null);sheet.remove();
});

test('service image carries registration and job colour through the shared renderer even when schedule fails',async()=>{
 const {window,sheet}=setup(async()=>({status:'LOGIN_REQUIRED'}));
 window.app={jobs:[{id:'job-1',registration:'FX69XWU',vehicle_colour:'Blue'}]};sheet.setAttribute('data-job-id','job-1');
 const calls=[];
 window.VectaHaynesJobTools={snapshot:()=>vehicle,remember(){},dashboardColour:j=>j.vehicle_colour,lookupDashboardColour:async()=>{}};
 window.VectaVehicleImage={mount:scope=>{const img=scope.querySelector('img');if(img)calls.push({reg:img.dataset.registration,colour:img.dataset.colour,source:img.dataset.haynesSource});}};
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.ok(calls.length);assert.ok(calls.every(c=>c.reg==='FX69XWU'&&c.colour==='Blue'&&c.source===vehicle.imageUrl));
 assert.match(sheet.querySelector('.ssHaynesStatus').textContent,/Sign in to HaynesPro/);
 assert.equal(sheet.querySelector('.ssHaynesParts'),null);
 sheet.remove();
});

for(const [status,message] of [['OFFLINE',/worker is offline/],['WORKER_UPDATE_REQUIRED',/Update the Workshop PC/],['SCHEDULE_REQUIRED',/No supported UK service schedule/],['NOT_CONFIGURED',/not configured/]])test('service failure explains '+status,async()=>{
 const {window,sheet}=setup(async()=>({status}));await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();assert.match(sheet.querySelector('.ssHaynesStatus').textContent,message);assert.ok(sheet.querySelector('.ssHaynesRefresh'));sheet.remove();
});

test('required checkboxes are supplier-selected and do not change completed work',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'MATCHED',result:data}));const table=document.createElement('table');table.className='ssOps';table.innerHTML='<tr><th>Item</th><th>Completed</th></tr><tr><td>Air filter</td><td><span class="ssCheck selected">✓</span></td></tr><tr><td>Pollen filter</td><td><span class="ssCheck"></span></td></tr>';sheet.append(table);
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 const required=table.querySelectorAll('.ssHaynesRequiredCheck');assert.equal(required[0].getAttribute('aria-checked'),'false');assert.equal(required[1].getAttribute('aria-checked'),'true');assert.equal(required[1].getAttribute('aria-disabled'),null);assert.equal(table.querySelectorAll('td:last-child .ssCheck.selected').length,1);sheet.remove();
});

test('mileage selection corrects an older worker age-selected schedule before displaying parts',async()=>{
 const requests=[];const periods=[{id:'mp_126',label:'126,000 miles/84 months'},{id:'mp_162',label:'162,000 miles/108 months'}];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;requests.push(q.get('period'));return {status:'MATCHED',result:{...data,mileage:121023,period:q.get('period')||'mp_162',periods}};});
 sheet.querySelector('.ssMileageEntry').textContent='121023';
 // Return the exact requested odometer, rather than the generic fixture mileage.
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();await settle();assert.deepEqual(requests,['','mp_126']);assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);sheet.remove();
});

test('All Green marks the three top-ups without marking replacements or completed operations',()=>{
 const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');const source=html.slice(html.indexOf('function tickAllServiceGreen()'),html.indexOf('\n',html.indexOf('function tickAllServiceGreen()')));
 const {document,window}=parseHTML('<div id="printSheet"><div class="servicePrint" data-sheet-type="service"><span class="ssRagDot red selected" data-group="brakes"></span><span class="ssRagDot green" data-group="brakes"></span>'+['Brake Fluid','Coolant','Screenwash'].map(x=>'<span class="ssHaynesTopUp" aria-label="'+x+' topped up"></span><span class="ssHaynesTopUp ssHaynesReplaced"></span>').join('')+'<span class="ssCheck"></span></div></div>');
 let drafts=0;const context={document,updateServiceHealthScore(){},persistServiceSheetDraft(){drafts++;}};vm.runInNewContext(source,context);context.tickAllServiceGreen();assert.equal(drafts,1);assert.equal(document.querySelectorAll('.ssHaynesTopUp.selected').length,3);assert.equal(document.querySelectorAll('.ssHaynesReplaced.selected,.ssCheck.selected').length,0);assert.equal(document.querySelectorAll('.ssRagDot.green.selected').length,1);
});

test('Save closes paperwork and returns to its linked job only after successful persistence',async()=>{
 const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8'),start=html.indexOf('async function returnToServiceJob('),source=html.slice(start,html.indexOf('function printAndSaveServiceSheet()',start));
 for(const success of [false,true]){const actions=[];const context={activeServiceJobId:'job-1',app:{jobs:[{id:'job-1'}]},saveServiceSheet:async()=>{actions.push('save');return success;},closeServicePreview:()=>actions.push('close'),openJobModal:id=>actions.push(id)};vm.runInNewContext(source,context);await context.saveServiceSheetAndClose();assert.deepEqual(actions,success?['save','close','job-1']:['save']);}
});

test('print freezes the personalised image at high resolution and restores its source afterwards',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'OFFLINE'}));const picture=document.createElement('div');picture.className='ssHaynesVehicle';const img=document.createElement('img');img.src='data:image/svg+xml;charset=utf-8,%3Csvg%2F%3E';picture.append(img);sheet.append(picture);Object.defineProperty(img,'naturalWidth',{value:299});Object.defineProperty(img,'naturalHeight',{value:220});img.decode=async()=>{};
 let draws=0,canvas;const create=document.createElement.bind(document);document.createElement=name=>{if(name!=='canvas')return create(name);canvas={getContext:()=>({drawImage:()=>draws++}),toDataURL:()=>'data:image/png;base64,test'};return canvas;};
 const original=img.src;await window.prepareHaynesServicePrint(sheet);assert.equal(draws,1);assert.ok(canvas.width>=1200);assert.match(img.src,/^data:image\/png/);window.dispatchEvent(new window.Event('afterprint'));assert.equal(img.src,original);assert.equal(img.dataset.printSnapshot,undefined);sheet.remove();
});

test('service sheet displays cached artwork without calling the vehicle loader',async()=>{
 const {window,sheet}=setup(async()=>({status:'OFFLINE'}));let calls=0;
 const saved={...vehicle,make:'Nissan',model:'Qashqai'};window.VectaVehicleImage={resolveColour:()=>'',mount:()=>{}};
 window.VectaHaynesJobTools={snapshot:()=>saved,remember:()=>{},lookup:async()=>{calls++;return saved;},dashboardColour:()=>'',lookupDashboardColour:async()=>{}};
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.equal(calls,0);assert.equal(sheet.querySelector('.ssHaynesVehicle img').getAttribute('src'),vehicle.imageUrl);
 sheet.remove();
});

test('mechanic chooses between schedules before any parts or oil are applied, and can switch',async()=>{
 const schedules=[{id:'ms_10',label:'Time/distance dependent service, (- 2018) (United Kingdom)'},{id:'ms_11',label:'Longlife service, (- 2018) (United Kingdom)'}];
 const requests=[];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;requests.push({system:q.get('system'),period:q.get('period'),mode:q.get('scheduleMode')});const system=q.get('system');return {status:'MATCHED',result:system?{...data,system,schedules,conditions:schedules.find(s=>s.id===system).label,parts:system==='ms_10'?['Oil filter']:['Fuel filter'],oil:[{specification:system==='ms_10'?'Fixed oil':'Longlife oil',capacity:'5 L'}]}:{kind:'schedule_choices',vehicle,mileage:50000,schedules}};});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 let select=sheet.querySelector('[data-schedule]');assert.equal(select.querySelectorAll('option').length,3);
 assert.equal(sheet.querySelector('.ssField').textContent,'');assert.equal(sheet.querySelector('.ssHaynesParts'),null);
 await select.onchange({target:{value:'ms_10'}});await settle();
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);assert.equal(sheet.querySelector('.ssField').textContent,'Fixed oil');
 select=sheet.querySelector('[data-schedule]');await select.onchange({target:{value:'ms_11'}});await settle();
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Fuel filter/);assert.equal(sheet.querySelector('.ssField').textContent,'Longlife oil');
 assert.deepEqual(requests.map(r=>r.system),['','ms_10','ms_11']);assert.ok(requests.every(r=>r.mode==='choose'&&r.period===''));
 sheet.remove();
});

test('named service choice loads requirements only after the second mechanic selection',async()=>{
 const schedules=[{id:'ms_11',label:'Longlife service (- 2018) (United Kingdom)'},{id:'ms_12',label:'Longlife service (2019 -) (United Kingdom)'}];
 const periods=[{id:'mp_101',label:'Oil service (service indicator)'},{id:'mp_102',label:'Inspection service (service indicator)'},{id:'mp_103',label:'Oil service + Inspection service'}];
 const requests=[];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;requests.push(q);const result=!q.get('system')?{kind:'schedule_choices',vehicle,mileage:50000,schedules}:!q.get('period')?{kind:'period_choices',vehicle,mileage:50000,period:'',system:'ms_11',schedules,periods}:{...data,system:'ms_11',schedules,period:'mp_103',periods,schedule:periods[2].label,parts:['Oil filter','Combined inspection']};return {status:'MATCHED',result};});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 sheet.querySelector('[data-schedule]').onchange({target:{value:'ms_11'}});await settle();
 assert.equal(sheet.querySelector('.ssHaynesParts'),null);assert.equal(sheet.querySelector('[data-period]').querySelectorAll('option').length,4);
 sheet.querySelector('[data-period]').onchange({target:{value:'mp_103'}});await settle();
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Combined inspection/);
 assert.equal(requests.at(-1).get('period'),'mp_103');assert.equal(requests.at(-1).get('system'),'ms_11');sheet.remove();
});

test('service sheet renders generic questions, retains selections and applies data only at the end',async()=>{
 const menu={id:'hm_'+'a'.repeat(24),label:'An unfamiliar maintenance question',options:[{id:'ho_'+'a'.repeat(24),label:'Manufacturer answer'}]};
 const requests=[];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;const choices=JSON.parse(q.get('menuChoices'));requests.push(choices);return {status:'MATCHED',result:choices.length?{...data,menuFlow:'guided',system:'ms_1',schedules:[]}:{kind:'menu_choice',menuFlow:'guided',vehicle,mileage:50000,menu,resetFrom:0}};});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.match(sheet.textContent,/An unfamiliar maintenance question/);assert.equal(sheet.querySelector('.ssHaynesParts'),null);
 sheet.querySelector('[data-next-menu]').onchange({target:{value:menu.options[0].id}});await settle();
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);assert.equal(requests.at(-1)[0].menu,menu.id);
 const reset=Array.from(sheet.querySelectorAll('button')).find(b=>b.textContent==='Change Haynes choices');assert.ok(reset);reset.onclick();await settle();
 assert.match(sheet.textContent,/An unfamiliar maintenance question/);assert.equal(sheet.querySelector('.ssHaynesParts'),null);sheet.remove();
});

test('service sheet automatically chooses the unique Normal conditions option',async()=>{
 const menu={id:'hm_'+'a'.repeat(24),label:'An unfamiliar maintenance question',options:[{id:'ho_'+'a'.repeat(24),label:'Normal conditions (United Kingdom)'}]};
 const requests=[];
 const {window,sheet}=setup(async url=>{const q=new URL(url,'https://example.test').searchParams;const choices=JSON.parse(q.get('menuChoices'));requests.push(choices);return {status:'MATCHED',result:choices.length?{...data,menuFlow:'guided',system:'ms_1',schedules:[]}:{kind:'menu_choice',menuFlow:'guided',vehicle,mileage:50000,menu,resetFrom:0}};});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 assert.match(sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);assert.equal(requests.at(-1)[0].menu,menu.id);
 sheet.remove();
});

test('service sheets recolour the stored same-origin image using the actual shared renderer',async()=>{
 const {window,sheet}=setup(async()=>({status:'LOGIN_REQUIRED'}));const saved={...vehicle,make:'NISSAN',model:'Qashqai'};
 window.Element.prototype.getBBox=function(){return this.id==='windows'?{x:20,y:10,width:40,height:20}:{x:0,y:0,width:100,height:80};};window.DOMParser=DOMParser;window.XMLSerializer=class{serializeToString(node){return node.outerHTML;}};window.AbortSignal=AbortSignal;
 window.fetch=async()=>({ok:true,json:async()=>({svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g id="transparant_colour"><path fill="#ffffff" d="M0 0h100v80z"/></g><g id="windows"><path fill="#222222" d="M20 10h40v20z"/></g></svg>'})});
 window.VectaHaynesJobTools={snapshot:()=>saved,dashboardColour:()=> 'Blue',artworkUrl:()=>'/api/haynes-image?asset=123.svg&format=svg'};
 vm.runInNewContext(readFileSync(new URL('../../public/js/vecta-vehicle-image.js',import.meta.url),'utf8'),{window,setTimeout,clearTimeout});
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');for(let i=0;i<12;i++)await settle();
 const img=sheet.querySelector('.ssHaynesVehicle img');assert.equal(img.dataset.vehicleSource,vehicle.imageUrl);assert.match(img.src,/^data:image\/svg/);assert.match(decodeURIComponent(img.src),/#1c4778/);sheet.remove();
});

test('every operation has a manual Required checkbox when Haynes is offline',async()=>{
 const {document,window,sheet}=setup(async()=>({status:'OFFLINE'}));
 const table=document.createElement('table');table.className='ssOps';table.innerHTML='<tr><th>Item</th><th>Done</th></tr><tr><td>Air filter</td><td class="ssDone"><span class="ssCheck"></span></td></tr><tr><td>Brake fluid check</td><td class="ssDone"><span class="ssCheck"></span></td></tr>';sheet.appendChild(table);
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');await settle();
 const ticks=[...table.querySelectorAll('.ssHaynesRequiredCheck')];assert.equal(ticks.length,2);
 for(const tick of ticks){assert.equal(tick.getAttribute('aria-disabled'),null);assert.equal(tick.getAttribute('aria-checked'),'false');vm.runInNewContext('(function(){'+tick.getAttribute('onclick')+'}).call(tick)',{tick});assert.equal(tick.getAttribute('aria-checked'),'true');assert.equal(tick.dataset.manual,'true');}
 assert.equal(table.querySelectorAll('.ssDone .selected').length,0);sheet.remove();
});

test('oil chosen on an unsaved job is available on its service sheet and after reopening without mileage',async()=>{
 const oil=[data.oil[0],{applicability:'Alternative',specification:'SAE 0W-30 · VW 504 00',capacity:'Engine sump, including filter 5.9 (l)'}];
 let selected=null;
 const {document,window,sheet}=setup(async(url,options)=>{
  const query=new URL(url,'https://example.test').searchParams;
  assert.equal(query.get('haynes'),'oil');assert.equal(query.has('mileage'),false);assert.equal(query.get('job'),'visit-a');
  if(options?.method==='POST')selected=JSON.parse(options.body).selected;
  return {status:'MATCHED',result:{registration:vehicle.registration,oil,selected,version:'1'}};
 });
 sheet.setAttribute('data-job-id','visit-a');sheet.querySelector('.ssMileageEntry').textContent='';
 const job={id:'visit-a',registration:vehicle.registration,job_type:'general'};
 window.isRoadGoingServiceJob=j=>/service/i.test(j.job_type);
 const modal=document.createElement('div');
 modal.innerHTML='<input id="job_registration" value="FX69XWU"><input id="job_job_type" value="general"><button data-template="Full Service"></button><div class="controls"></div>';
 document.body.appendChild(modal);
 const mount=async()=>{const controls=modal.querySelector('.controls');controls.replaceChildren();window.mountJobEngineOil(modal,controls,job);await settle();return controls;};
 const controls=await mount();assert.ok(controls.firstChild.hidden);
 modal.querySelector('#job_job_type').value='Full Service';modal.querySelector('button').dispatchEvent(new window.Event('click',{bubbles:true}));await settle();
 const select=controls.querySelector('select');assert.match(select.textContent,/Alternative/);select.options[2].selected=true;await select.onchange();
 await settle();assert.equal(controls.querySelectorAll('select').length,0);
 assert.ok(controls.querySelector('.jobEngineOilIcon svg'));
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
 const summary=sheet.querySelector('.ssEngineOilSummary');
 assert.ok(summary.querySelector('svg'));
 assert.ok(summary.nextElementSibling.classList.contains('ssJobOilLookup'));
 assert.equal(summary.nextElementSibling.nextElementSibling.className,'ssFluidsHorizontal');
 assert.equal(sheet.querySelector('.ssJobOilLookup select'),null);
 assert.match(summary.textContent,/0W-30.*VW 504 00.*5.9 L/);
 assert.match((await mount()).textContent,/0W-30.*VW 504 00.*5.9 L/);assert.equal(sheet.querySelector('.ssMileageEntry').textContent,'');
});

test('Full and Interim sheets omit the approval note but still show oil details and missing fields',async()=>{
 for(const full of [false,true]){
  for(const oil of [[],[{specification:'SAE 5W-30',capacity:'4 L'}],data.oil]){
   const {window,sheet}=setup(async()=>({status:'MATCHED',result:{...data,oil}}));
   if(full)sheet.classList.add('ssFullLayout');
   await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
   const summary=sheet.querySelector('.ssEngineOilSummary');
   assert.doesNotMatch(summary.textContent,/Oil approval or quality standard not confirmed/);
   if(!oil.length)assert.match(summary.textContent,/Oil specification needs checking/);
   else{
    assert.ok(summary.textContent.includes(oil[0].specification));
    assert.match(summary.textContent,oil===data.oil?/5\.9 L/:/4 L/);
    const quantity=sheet.querySelectorAll('.ssField')[1];quantity.textContent='';
    quantity.dispatchEvent(new window.Event('input',{bubbles:true}));
    assert.match(summary.textContent,/Refill quantity needs checking/);
   }
   sheet.remove();
  }
 }
});

test('a combined Full Service and MOT card looks up oil immediately with no mileage',async()=>{
 let requests=0,schedules=0;
 const {window,document}=setup(async url=>{
  const q=new URL(url,'https://example.test').searchParams;
  if(q.get('haynes')==='service'){schedules++;return {status:'OFFLINE'};}
  requests++;assert.doesNotMatch(url,/mileage=/);return {status:'MATCHED',result:{registration:vehicle.registration,selected:0,oil:data.oil}};
 });
 const job={id:'service-with-mot',registration:vehicle.registration,job_type:'Full Service || MOT',work_required:'Full Service\nMOT test'};
 window.__vectaJobEditorBaseline={job};
 const planner=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
 const names=['normaliseJobTypeKey','jobTypeValues','serviceTypeFromValue','isSixMonthSafetyCheck','isOnSiteService','isRoadGoingServiceJob'];
 const defs=names.map(name=>planner.slice(planner.indexOf('function '+name+'(')).split(/\n(?=(?:async )?function )/)[0]).join('\n');
 const context={window,JOB_TYPE_SEPARATOR:' || ',normReg:v=>v};vm.runInNewContext(defs,context);
 window.isRoadGoingServiceJob=context.isRoadGoingServiceJob;
 const modal=document.createElement('div');
 modal.innerHTML='<input id="job_registration" value="FX69XWU"><input id="job_current_mileage"><div class="controls"></div>';document.body.appendChild(modal);
 const controls=modal.querySelector('.controls');window.mountJobEngineOil(modal,controls);await settle();
 assert.equal(controls.querySelector('.jobEngineOil').hidden,false);
 assert.match(controls.textContent,/ACEA C3/);assert.equal(requests,1);
 const mileageField=modal.querySelector('#job_current_mileage');mileageField.value='50000';mileageField.dispatchEvent(new window.Event('input'));
 await new Promise(resolve=>setTimeout(resolve,720));
 assert.match(controls.textContent,/ACEA C3/);assert.equal(requests,1);assert.equal(schedules,0);
});
test('Reset Guide inserts matched instructions once and preserves them in saved sheet HTML',async()=>{
 let calls=0;
 const {document,window,sheet}=setup(async url=>{
  if(!url.includes('purpose=indicator-reset'))return {status:'OFFLINE'};
  calls++;
  return {status:'MATCHED',result:{kind:'indicator-reset',vehicle,steps:['First fixture step','Second fixture step']}};
 });
 const print=document.createElement('div');print.id='printSheet';document.body.appendChild(print);print.appendChild(sheet);
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');
 await window.openServiceResetProcedure();await window.openServiceResetProcedure();
 assert.equal(calls,1);assert.deepEqual(Array.from(sheet.querySelectorAll('.ssResetInstructions li'),li=>li.textContent),['First fixture step','Second fixture step']);
 assert.match(sheet.outerHTML,/Second fixture step/);
});

test('service sheet and printable job card retain the complete grade and manufacturer oil wording',async()=>{
 const specification='SAE 5W-30 Stellantis FPW9.55535/03 / SAE 0W-30 PSA B71 2312';
 const oil=[{specification,capacity:'Engine sump, including filter 3.25 (l)'}];
 const requests=[];
 const {document,window,sheet}=setup(async url=>{
  requests.push(new URL(url,'https://example.test').searchParams);
  return {status:'MATCHED',result:{registration:vehicle.registration,selected:0,oil}};
 });
 window.isRoadGoingServiceJob=j=>/service/i.test(j.job_type);
 sheet.dataset.jobId='oil-example';sheet.querySelector('.ssMileageEntry').textContent='';
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
 assert.equal(sheet.querySelector('.ssEngineOilSummary strong').textContent,specification);
 assert.match(sheet.querySelector('.ssEngineOilSummary').textContent,/3.25 L/);
 const root=document.createElement('div');root.id='printSheet';document.body.appendChild(root);
 const job={id:'oil-example',registration:vehicle.registration,job_type:'Full Service'};
 const src=readFileSync('index.html','utf8'),start=src.indexOf('function printJob(j)'),end=src.indexOf('\nfunction ',start);
 let printed;
 const context={window,document,app:{websiteRequests:[]},esc:String,BRAND_LOGO_SRC:'fixture',jobVehicleLabel:j=>j.registration,jobPartsRangeWorkHtml:()=>'',printWhenImagesReady:()=>{printed=root.querySelector('.printJobOil')?.textContent;}};
 vm.createContext(context);
 vm.runInContext(readFileSync('public/js/vecta-pickup-deadline.js','utf8'),context);
 vm.runInContext(src.match(/^function jobPickupDeadlineHtml.*$/m)[0]+'\n'+src.slice(start,end),context);await context.printJob(job);
 assert.ok(printed.includes(specification));
 assert.match(printed,/3.25 L \(inc. filter\)/);
 assert.equal(requests.at(-1).get('saved_only'),'1');
 assert.equal(requests.at(-1).get('job'),job.id);
 await context.printJob({...job,fuel_type:'Electric'});assert.equal(root.querySelector('.printJobOil'),null);
 await context.printJob({...job,job_type:'MOT'});assert.equal(root.querySelector('.printJobOil'),null);
});

test('GSF fallback keeps the full oil description on all surfaces and source on the service heading',async()=>{
 const calls=[],specification='5W30 Stellantis FPW9.55535/03';
 const {document,window,sheet}=setup(async url=>{
  const query=new URL(url,'https://example.test').searchParams;calls.push(query);
  if(query.get('haynes')==='service')return {status:'NOT_FOUND'};
  return {status:'MATCHED',result:{registration:vehicle.registration,selected:0,source:'GSF',oil:[{specification,capacity:'4.25 L'}]}};
 });
 window.isRoadGoingServiceJob=j=>/service/i.test(j.job_type);
 const job={id:'gsf-oil-example',registration:vehicle.registration,job_type:'Full Service'};
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="FX69XWU"><div class="controls"></div>';document.body.appendChild(modal);
 const controls=modal.querySelector('.controls');window.mountJobEngineOil(modal,controls,job);await settle();
 assert.equal(controls.querySelector('.jobEngineOilDetails').textContent,specification+' · 4.25 L');
 sheet.dataset.jobId=job.id;sheet.querySelector('.ssMileageEntry').textContent='';
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
 const summary=sheet.querySelector('.ssEngineOilSummary');
 assert.match(summary.textContent,/Engine oil · GSF.*5W30 Stellantis.*4\.25 L/);
 assert.doesNotMatch(summary.textContent,/HaynesPro|not confirmed/);
 assert.equal(sheet.querySelector('.ssJobOilLookup').textContent,specification+' · 4.25 L');
 const root=document.createElement('div');root.innerHTML='<div></div><div data-print-job-work></div>';document.body.appendChild(root);
 await window.printJobWithOil(root,job,()=>{});
 assert.match(root.querySelector('.printJobOil').textContent,/Engine oil: 5W30 Stellantis.*4\.25 L/);
 assert.equal(calls.at(-1).get('saved_only'),'1');
 assert.ok(calls.every(q=>!q.has('mileage')));
});

test('the compact oil row keeps a genuine oil specification and flags missing quantities',async()=>{
 const specification='5W-30 Stellantis FPW9.55535/03';
 const {document,window}=setup(async()=>({status:'MATCHED',result:{registration:vehicle.registration,selected:0,source:'GSF',oil:[{specification,capacity:''}]}}));
 window.isRoadGoingServiceJob=()=>true;
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="FX69XWU"><div class="controls"></div>';document.body.appendChild(modal);
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),{id:'partial-oil-example',job_type:'Full Service'});
 await settle();
 assert.equal(modal.querySelector('.jobEngineOilDetails').textContent,specification+' · Refill quantity needs checking');
});

test('manual Open Lubricants uses the full Haynes Repair Data link for that vehicle',async()=>{
 const {document,window}=setup(async()=>({status:'MATCHED',result:{registration:vehicle.registration,typeId:'t_318011912',workerUpdateRequired:true}}));
 const job={id:'manual-oil-example',registration:vehicle.registration,job_type:'Full Service'};
 window.isRoadGoingServiceJob=()=>true;
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="FX69XWU"><div class="controls"></div>';document.body.appendChild(modal);
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),job);await settle();
 const link=modal.querySelector('.jobEngineOil a');
 assert.equal(link.textContent,'Open Lubricants');
 assert.equal(link.href,'https://www.workshopdata.com/touch/site/layout/lubricants?typeId=t_318011912&currentSubject=REPAIR_DATA&currentPage=QUICKGUIDES&groupId=QUICKGUIDES');
});

test('editing job mileage and fuel does not trigger hidden renewal lookups',async()=>{
 const requests=[];
 const {document,window}=setup(async url=>{requests.push(url);return {status:'OFFLINE'};});
 window.isRoadGoingServiceJob=()=>false;
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="FX69XWU"><input id="job_mileage" value="37500"><input id="job_current_mileage"><input id="job_fuel_type" value="Diesel"><div class="controls"></div>';document.body.appendChild(modal);
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),{id:'fuel-example',registration:vehicle.registration,job_type:'General'});
 await settle();
 const mileage=modal.querySelector('#job_current_mileage'),fuel=modal.querySelector('#job_fuel_type');
 mileage.value='37,500';mileage.dispatchEvent(new window.Event('change'));
 for(const type of ['Petrol Hybrid','Electric']){
  fuel.value=type;fuel.dispatchEvent(new window.Event('change'));await settle();
 }
 assert.equal(modal.querySelector('.jobHaynesRenewals, .jobRecommendedWork'),null);
 assert.deepEqual(requests,[]);
});
test('timing belt interval appears at the bottom of the service sheet and clears when mileage is changed',async()=>{
 const {document,window,sheet}=setup(async url=>{
  const q=new URL(url,'https://example.test').searchParams;
  if(q.get('haynes')==='oil')return {status:'OFFLINE'};
  return {status:'MATCHED',result:{...data,source:'HaynesPro',mileage:Number(q.get('mileage')),additional:['Renew timing belt at 90,000 miles']}};
 });
 window.VectaHaynesRenewalRules={renewalDecision};
 sheet.dataset.jobId='belt-example';
 const footer=document.createElement('div');footer.className='ssFooter';sheet.appendChild(footer);
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
 const belt=sheet.querySelector('.ssTimingRenewal');
 assert.equal(footer.previousElementSibling,belt);assert.equal(belt.dataset.evidence,'true');
 assert.match(belt.textContent,/Timing belt renewal: No, by mileage.*90,000 miles/);
 const field=sheet.querySelector('.ssMileageEntry');field.textContent='';field.dispatchEvent(new window.Event('input'));
 assert.equal(belt.dataset.evidence,undefined);assert.doesNotMatch(belt.textContent,/90,000/);assert.match(belt.textContent,/Enter current mileage/);
 sheet.remove();
});

test('job cards and printed job cards omit renewal and recommendation panels',async()=>{
 const calls=[];
 const {document,window}=setup(async url=>{calls.push(url);return {status:'OFFLINE'};});
 window.isRoadGoingServiceJob=()=>false;
 window.VectaHaynesRenewalRules={renewalDecision};
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="FX69XWU"><input id="job_current_mileage" value="37500"><div class="controls"></div>';document.body.appendChild(modal);
 const job={id:'brake-print-job',registration:vehicle.registration,job_type:'General',fuel_type:'Diesel',customer_note:'[[VECTA_CURRENT_MILEAGE:37500]]'};
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),job);
 await settle();
 assert.equal(modal.querySelector('.jobHaynesRenewals, .jobRecommendedWork'),null);
 const sheet=document.createElement('div');sheet.innerHTML='<div></div><div data-print-job-work></div>';document.body.appendChild(sheet);
 let prints=0;
 await window.printJobWithOil(sheet,job,()=>{prints++;});
 assert.equal(prints,1);
 assert.equal(sheet.querySelector('.printJobRenewals, .jobRecommendedWork'),null);
 assert.equal(calls.length,0);
});

test('recommendations follow the approved job to its service sheet without leaking staff notes',async()=>{
 let status='approved',writes=0;
 const {document,window,sheet}=setup(async url=>{
  if(url.includes('haynes=oil'))return {status:'OFFLINE'};
  return {status:'MATCHED',result:{...data,source:'HaynesPro',additional:['Renew brake fluid at 45,000 miles']}};
 });
 window.VectaHaynesRenewalRules={renewalDecision};
 window.VectaRecommendedWorkPaperwork={renderRecommendedWorkOnSheet};
 window.VectaRecommendedWork={recommendationItems,getRecommendedWork:async (id,reg,body)=>{
  assert.equal(id,'proof-service');assert.equal(reg,vehicle.registration);
  if(body){assert.deepEqual(JSON.parse(JSON.stringify(body)),{version:1,key:'brake-fluid',action:'complete',mileage:50000});status='completed';writes++;}
  return {version:1,items:[{key:'brake-fluid',state:status,reason:'private staff note to omit'},{key:'fuel-filter',state:'deferred',reason:'private deferred context'}],history:{}};
 }};
 window.confirm=()=>true;sheet.dataset.jobId='proof-service';
 const footer=document.createElement('div');footer.className='ssFooter';sheet.append(footer);
 const wait=()=>new Promise(r=>setImmediate(r));
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await wait();
 let group=sheet.querySelector('.ssRecommendedWork');
 assert.match(group.textContent,/Work to carry out.*Brake fluid.*Approved.*Advisories.*Diesel fuel filter.*Deferred/);
 assert.doesNotMatch(group.textContent,/private staff|private deferred/);
 await group.querySelector('button').onclick();await wait();
 group=sheet.querySelector('.ssRecommendedWork');
 assert.match(group.textContent,/Brake fluid.*Completed/);assert.equal(writes,1);
 assert.equal(group.querySelector('button'),null);
});

test('a confirmed EV never requests oil on opening the job or printing',async()=>{
 const calls=[];
 const {document,window}=setup(async url=>{calls.push(new URL(url,'https://example.test').searchParams);return {status:'NOT_FOUND'};});
 window.isRoadGoingServiceJob=()=>true;
 window.isBatteryElectricFuel=fuel=>fuel==='Battery Electric';
 window.isBatteryElectricService=job=>window.isBatteryElectricFuel(job?.fuel_type);
 const job={id:'ev-job-example',registration:vehicle.registration,job_type:'MOT || Full Service',fuel_type:'Battery Electric'};
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="'+vehicle.registration+'"><input id="job_fuel_type" value="Battery Electric"><div class="controls"></div>';document.body.appendChild(modal);
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),job);
 await settle();
 assert.equal(modal.querySelector('.jobEngineOil').hidden,true);
 assert.equal(modal.querySelector('.jobHaynesRenewals, .jobRecommendedWork'),null);
 await window.printJobWithOil(modal,job,()=>{});
 assert.equal(calls.some(q=>q.get('haynes')==='oil'),false);
});

test('confirmed job oil and parts reopen without a supplier check and remain present when the mileage changes',async()=>{
 const storage=new Map(),calls=[],selected={registration:vehicle.registration,selected:0,source:'HaynesPro',oil:data.oil};
 let failRefresh=false;
 const backend=async url=>{
  const q=new URL(url,'https://example.test').searchParams;calls.push(q);
  if(q.get('haynes')==='oil')return {status:'MATCHED',result:selected};
  if(failRefresh)return {status:'OFFLINE'};
  return {status:'MATCHED',pinned:true,result:{...data,menuFlow:'guided',schedule:'Normal service'}};
 };
 async function open(id='same-job',previous='',shared=storage){
  const f=setup(backend);
  f.window.localStorage={getItem:key=>shared.get(key),setItem:(key,value)=>shared.set(key,value)};
  if(previous)f.sheet.outerHTML=previous;
  f.sheet=f.document.querySelector('.servicePrint');f.sheet.dataset.jobId=id;
  await f.window.initHaynesServiceSheet(f.sheet,vehicle.registration,'service');await settle();
  return f;
 }
 const first=await open();
 assert.match(first.sheet.querySelector('.ssEngineOilSummary').textContent,/SAE 5W-30.*5\.9 L/);
 assert.match(first.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);
 assert.equal(calls.length,2);
 const second=await open();
 assert.match(second.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);
 assert.match(second.sheet.querySelector('.ssEngineOilSummary').textContent,/SAE 5W-30.*5\.9 L/);
 assert.equal(calls.length,4);assert.ok(calls.slice(2).every(q=>q.get('saved_only')==='1'),'warm reopen checks only existing server records');
 const field=second.sheet.querySelector('.ssMileageEntry');field.textContent='59000';field.dispatchEvent(new second.window.Event('input'));await settle();
 assert.match(second.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);
 assert.match(second.sheet.querySelector('.ssHaynesStatus').textContent,/Saved Haynes parts checked at 50,000 miles/);
 assert.doesNotMatch(second.sheet.textContent,/Renew fuel filter every/);
 assert.equal(calls.length,4);
 failRefresh=true;second.sheet.querySelector('[data-refresh-job-parts]').onclick();await settle();
 assert.match(second.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);assert.match(second.sheet.querySelector('.ssHaynesStatus').textContent,/saved parts were kept/);
 assert.equal(calls.at(-1).get('refresh'),'1');
 failRefresh=false;
 const priorCount=calls.length;
 first.sheet.dataset.mechanicSigned='true';
 const saved=await open('same-job',first.sheet.outerHTML,new Map());
 assert.equal(calls.length,priorCount,'saved paperwork does not re-query oil or parts even without browser cache');
 assert.match(saved.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);assert.match(saved.sheet.querySelector('.ssEngineOilSummary').textContent,/5W-30/);
 const other=await open('other-job');
 assert.match(other.sheet.querySelector('.ssHaynesParts').textContent,/Oil filter/);
 assert.equal(calls.length,priorCount+2,'another visit does not inherit these lookup locks');
});


test('office corrections replace warm automatic values on open and print, not manual cells or signed sheets',async()=>{
 const storage=new Map(),queries=[];
 const primary={registration:vehicle.registration,selected:0,source:'HaynesPro',oil:data.oil};
 const original={...data,schedule:'Normal service',menuFlow:'guided',parts:['Oil filter']};
 let oil=primary,parts=original;
 const backend=async url=>{
  const q=new URL(url,'https://example.test').searchParams;queries.push(q);
  return q.get('haynes')==='oil'?{status:'MATCHED',result:oil}:{status:'MATCHED',pinned:true,result:parts};
 };
 const {document,window,sheet}=setup(backend);
 window.localStorage={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value)};
 window.isRoadGoingServiceJob=()=>true;
 sheet.dataset.jobId='correction-visit';
 const operations=document.createElement('table');operations.className='ssOps';
 operations.innerHTML='<tr><th>Check</th><th>Completed</th></tr><tr><td>Oil &amp; filter change</td><td></td></tr><tr><td>Air filter</td><td></td></tr><tr><td>Fuel filter</td><td></td></tr>';
 sheet.append(operations);
 await window.initHaynesServiceSheet(sheet,vehicle.registration,'service');await settle();
 const snapshot=sheet.outerHTML;
 sheet.remove();
 parts={...parts,parts:['Air filter']};
 oil={...oil,oil:[{specification:'0W-30 corrected C2',capacity:'5.8 L'}]};
 const active=document.createElement('div');active.innerHTML=snapshot;document.body.append(active);
 const reopened=active.firstElementChild,fields=reopened.querySelectorAll('.ssFluidsHorizontal .ssField');
 fields[1].textContent='5.7 L'; // technician-entered quantity must not be changed
 const lastCheck=reopened.querySelectorAll('.ssHaynesRequiredCheck')[2];
 lastCheck.dataset.manual='true';lastCheck.classList.add('selected');lastCheck.setAttribute('aria-checked','true');
 const baseline=queries.length;
 await window.initHaynesServiceSheet(reopened,vehicle.registration,'service');await settle();
 assert.equal(reopened.querySelector('.ssHaynesParts').textContent,'Air filter');
 assert.match(reopened.querySelector('.ssEngineOilSummary').textContent,/0W-30 corrected C2.*5\.7 L/);
 assert.equal(fields[1].textContent,'5.7 L');
 assert.deepEqual(Array.from(reopened.querySelectorAll('.ssHaynesRequiredCheck'),e=>e.getAttribute('aria-checked')),['false','true','true']);
 const job={id:'correction-visit',registration:vehicle.registration,job_type:'Full Service'};
 const modal=document.createElement('div');modal.innerHTML='<input id="job_registration" value="'+vehicle.registration+'"><div class="controls"></div>';document.body.append(modal);
 oil={...oil,oil:[{specification:'5W-40 corrected again',capacity:'5.6 L'}]};
 window.mountJobEngineOil(modal,modal.querySelector('.controls'),job);await settle();
 assert.match(modal.querySelector('.jobEngineOilDetails').textContent,/5W-40 corrected again.*5\.6 L/);
 oil={...oil,oil:[{specification:'0W-40 last correction',capacity:'5.5 L'}]};
 const print=document.createElement('div');print.innerHTML='<div></div><div data-print-job-work></div>';document.body.append(print);
 await window.printJobWithOil(print,job,()=>{});
 assert.match(print.querySelector('.printJobOil').textContent,/0W-40 last correction.*5\.5 L/);
 assert.equal(queries.length,baseline+4);assert.ok(queries.slice(baseline).every(q=>q.get('saved_only')==='1'));
 const historic=document.createElement('div');historic.innerHTML=snapshot;document.body.append(historic);historic.firstElementChild.dataset.mechanicSigned='true';
 await window.initHaynesServiceSheet(historic.firstElementChild,vehicle.registration,'service');await settle();
 assert.equal(historic.querySelector('.ssHaynesParts').textContent,'Oil filter');assert.match(historic.querySelector('.ssEngineOilSummary').textContent,/SAE 5W-30/);
 assert.equal(queries.length,baseline+4,'signed paperwork is a historical snapshot');
});

test('Full Service follows the real normal UK and country menus automatically, without selecting service parts',async()=>{
 const recorded=JSON.parse(readFileSync('tests/fixtures/haynes/uk-9000-mile-guided-menu.json','utf8')),requests=[];
 const {window,sheet}=setup(async url=>{
  const q=new URL(url,'https://example.test').searchParams;
  if(q.get('saved_only'))return {status:'NOT_FOUND'};
  if(q.get('haynes')!=='service'||!q.has('menuChoices'))return {status:'UNAVAILABLE'};
  const choices=JSON.parse(q.get('menuChoices'));requests.push(choices);
  const row=recorded.find(item=>JSON.stringify(item.request.menuChoices)===JSON.stringify(choices));
  assert.ok(row,'only exact advertised choices may be submitted');
  return {status:'MATCHED',result:{...row.result,vehicle,mileage:15000},...(choices.length===3?{service_interval_miles:9000,service_interval_mileage:15000,service_interval_registration:vehicle.registration,service_interval_job:'fixture-service'}:{})};
 });
 sheet.classList.add('ssFullLayout');sheet.setAttribute('data-job-id','fixture-service');sheet.querySelector('.ssMileageEntry').textContent='15000';
 sheet.querySelector('.ssInfo').insertAdjacentHTML('afterend','<div class="ssDueSummary"><div><b>Next service due</b><span>15/11/2027</span></div></div>');
 await window.initHaynesServiceSheet(sheet,'FX69XWU','service');for(let i=0;i<8;i++)await settle();
 assert.equal(requests.length,4);assert.deepEqual(requests.at(-1),recorded[3].request.menuChoices);
 assert.equal(sheet.querySelector('[data-next-menu]').getAttribute('aria-label'),'Service type / interval');
 assert.match(sheet.querySelector('[data-next-menu]').textContent,/9,000 miles\/12 months/);assert.equal(sheet.querySelector('.ssHaynesParts'),null);
 assert.equal(sheet.querySelector('.ssDueMileage span').textContent,'24,000 miles');
 assert.equal(sheet.querySelector('.ssDueMileage').dataset.serviceIntervalSource,'HaynesPro');
 sheet.querySelector('.ssMileageEntry').textContent='16000';sheet.querySelector('.ssMileageEntry').dispatchEvent(new window.Event('input'));
 assert.equal(sheet.querySelector('.ssDueMileage span').textContent,'28,000 miles (default)');
 sheet.remove();
});
