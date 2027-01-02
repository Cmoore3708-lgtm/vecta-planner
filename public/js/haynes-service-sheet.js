(function(root){
'use strict';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const mileage=sheet=>{const value=String(sheet.querySelector('.ssMileageEntry')?.textContent||'').replace(/[\s,]/g,'');return /^\d+$/.test(value)&&Number(value)>0&&Number(value)<=2000000?Number(value):0;};
const compactCapacity=value=>{const text=String(value||''),match=text.match(/including filter\s+(\d+(?:[.,]\d+)?)\s*\(l\)/i);return match?match[1]+' L (inc. filter)':text;};
const oilWarning='Oil specification needs checking';
function oilCheckMessage(specification,capacity){
 const spec=String(specification||'').trim();
 if(!spec)return oilWarning;
 if(!/\b(?:SAE\s*)?\d{1,2}\s*W\s*[-–/]?\s*\d{2}\b/i.test(spec))return 'Oil viscosity grade missing';
 return capacity?'':'Refill quantity needs checking';
}
function oilSummary(specification,capacity){
 return [specification,compactCapacity(capacity),oilCheckMessage(specification,capacity)].filter(Boolean).join(' · ');
}
const serviceRequests=new Map();
function serviceReply(jobId,query){
 const key=jobId&&JSON.stringify([jobId,query.toString()]);
 if(key&&serviceRequests.has(key))return serviceRequests.get(key);
 const pending=(async()=>{
  const params=new URLSearchParams(query);
  if(jobId)params.set('job',jobId);
  const until=Date.now()+(params.get('haynes')==='oil'?290000:95000);
  let reply;
  do{
   reply=await fetch('/api/availability?'+params,{cache:'no-store'}).then(r=>r.json());
   if(reply.status!=='PENDING')break;
   params.delete('retry');
   if(reply.id)params.set('id',reply.id);
   await new Promise(r=>setTimeout(r,reply.source==='GSF'?2500:1000));
  }while(Date.now()<until);
  return reply;
 })();
 if(key){
  if(serviceRequests.size>=64)serviceRequests.delete(serviceRequests.keys().next().value);
  serviceRequests.set(key,pending);
  const forget=()=>{if(serviceRequests.get(key)===pending)serviceRequests.delete(key);};
  pending.then(reply=>{if(reply.status!=='MATCHED')forget();},forget);
 }
 return pending;
}
// Advance only the unambiguous UK normal-service and country controls.
// A range is a navigation choice, not a country selection: the following
// menu must actually contain the exact United Kingdom option. Leave service
// type, fixed/Longlife, special usage and unknown choices to the mechanic.
function automaticServiceMenuChoice(menu,scope){
 const options=Array.isArray(menu?.options)?menu.options:[],label=String(menu?.label||'').trim();
 const normal=options.filter(o=>/^Normal conditions(?:\s*\(United Kingdom\))?$/i.test(o.label.trim())||scope==='full'&&/^Standard interval,\s*Normal conditions\s*\(United Kingdom\)$/i.test(o.label.trim()));
 if(normal.length===1)return normal[0];
 if(scope!=='full')return null;
 if(/^Service options$/i.test(label)){
  const uk=options.filter(o=>/^United Kingdom$/i.test(o.label.trim()));return uk.length===1?uk[0]:null;
 }
 if(/^Service options\s*—\s*choose an option range$/i.test(label)){
  const groups=options.map(o=>({option:o,match:o.label.match(/^(\d+)\s*[–-]\s*(\d+):\s*([A-Za-z].*?)\s+…\s+.+$/)}));
  if(groups.length<2||groups.some(g=>!g.match))return null;
  const compare=(a,b)=>a.localeCompare(b,'en-GB',{sensitivity:'base'});
  if(groups.some((g,i)=>Number(g.match[2])<Number(g.match[1])||i===0&&Number(g.match[1])!==1||i>0&&(Number(g.match[1])!==Number(groups[i-1].match[2])+1||compare(groups[i-1].match[3],g.match[3])>=0)))return null;
  const candidates=groups.filter(g=>compare(g.match[3],'United Kingdom')<=0);
  return candidates.at(-1)?.option||null;
 }
 return null;
}
const serviceQuery=(registration,current,period='',system='',guided=true,choices=[])=>new URLSearchParams({haynes:'service',reg:registration,mileage:String(current),period:guided?'':period,system:guided?'':system,scheduleMode:'choose',menuFlow:guided?'guided':'',menuChoices:JSON.stringify(choices)});

// Service sheets retain their own schedule and recommendation rules.
let renewalRules;
function getRenewalRules(){
 if(root.VectaHaynesRenewalRules)return Promise.resolve(root.VectaHaynesRenewalRules);
 return renewalRules||=(import('/js/vecta-haynes-renewals.js').catch(error=>{renewalRules=null;throw error;}));
}
let recommendedTools,recommendedPaperwork;
function getRecommendedTools(){
 if(root.VectaRecommendedWork)return Promise.resolve(root.VectaRecommendedWork);
 return recommendedTools||=(import('/js/vecta-recommended-work.js').catch(error=>{recommendedTools=null;throw error;}));
}
function getRecommendedPaperwork(){
 if(root.VectaRecommendedWorkPaperwork)return Promise.resolve(root.VectaRecommendedWorkPaperwork);
 return recommendedPaperwork||=(import('/js/vecta-recommended-work-paperwork.js').catch(error=>{recommendedPaperwork=null;throw error;}));
}
const renewalMiles=value=>Number(value).toLocaleString('en-GB')+' miles';
function renewalText(answer){
 if(!answer)return 'Not confirmed by Haynes';
 const threshold=answer.status==='unknown'&&answer.intervalMileage?' · Every '+renewalMiles(answer.intervalMileage):answer.dueMileage?' · Scheduled at '+renewalMiles(answer.dueMileage):'';
 const age=answer.dueMonths?(threshold?' / ':' · ')+answer.dueMonths+' months':'';
 if(answer.dueMileage===null&&answer.dueMonths){
  const schedule=answer.intervalMonths===answer.firstDueMonths?'Every '+answer.intervalMonths+' months':
   'At '+answer.firstDueMonths+' months'+(answer.intervalMonths?', then every '+answer.intervalMonths+' months':'');
  if(answer.status==='yes')return 'Yes, by schedule · '+schedule+' · Check service history';
  if(answer.status==='no')return 'No, by age · '+schedule;
  return (answer.historyNeeded?'Check replacement history':'Check age')+' · '+schedule;
 }
 if(answer.status==='yes')return 'Yes, by schedule'+threshold+age+' · Check service history';
 if(answer.status==='no')return 'No, by mileage'+threshold+age;
 return answer.historyNeeded?'Check replacement history'+threshold+age:threshold?'Check schedule'+threshold+age:'Not confirmed by Haynes';
}
// Shared saved-only reads never enqueue Haynes. Share only overlapping reads
// so a later reopen still sees a correction saved from another device.
const oilRequests=new Map(),savedJobRequests=new Map();
function readSharedJobSnapshot(query){
 const params=new URLSearchParams(query);params.set('saved_only','1');
 const key=params.toString();
 if(root.navigator?.onLine===false)return Promise.resolve(null);
 if(!savedJobRequests.has(key)){
  const request=fetch('/api/availability?'+key,{cache:'no-store',signal:AbortSignal.timeout(2200)})
   .then(r=>r.json()).catch(()=>null).finally(()=>savedJobRequests.delete(key));
  savedJobRequests.set(key,request);
 }
 return savedJobRequests.get(key);
}
function readJobSnapshot(key){
 try{return JSON.parse(root.localStorage?.getItem(key)||'null');}catch{return null;}
}
function rememberJobSnapshot(key,value){
 try{root.localStorage?.setItem(key,JSON.stringify(value));}catch{}
}
function confirmedJobOil(data,reg){
 const row=Number.isInteger(data?.selected)?data.oil?.[data.selected]:null;
  const capacity=String(row?.capacity||'');
 const quantities=[...capacity.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:\(l\)|l(?:itres?|iters?)?\b)/gi)].map(m=>Number(m[1].replace(',','.')));
 return data?.registration===reg&&row&&!oilCheckMessage(row.specification,capacity)&&
  !/\b(?:without|excluding|pack)\b/i.test(capacity)&&quantities[0]>0&&quantities[0]<=30&&quantities.every(n=>n===quantities[0])?row:null;
}
function jobOilReply(query){
 const key=query.toString();
 if(!oilRequests.has(key))oilRequests.set(key,serviceReply(null,query).finally(()=>oilRequests.delete(key)));
 return oilRequests.get(key);
}
function mountOilLookup(host,jobId,reg,onOil,savedOnly=false){
 const summary=row=>oilSummary(row.specification,row.capacity);
 const url=new URLSearchParams({haynes:'oil',job:String(jobId),reg});
 let generation=0;
 const text=document.createElement('span'),actions=document.createElement('span');
 host.replaceChildren(text,actions);
 const active=run=>run===generation&&text.isConnected;
 const cacheKey='vecta:job-oil:'+jobId+':'+reg;
 function choose(label,rows,onchange,selected){
  const select=document.createElement('select');select.className='ssOilChoice';select.setAttribute('aria-label',label);
  select.innerHTML='<option value="">'+esc(label)+'</option>'+rows.map((row,i)=>'<option value="'+i+'">'+esc(row)+'</option>').join('');
  if(Number.isInteger(selected)&&select.options[selected+1])select.options[selected+1].selected=true;
  select.onchange=()=>{if(select.value!=='')onchange(Number(select.value));};actions.replaceChildren(select);
 }
 function render(data){
  const row=data.oil[data.selected];actions.replaceChildren();host.classList.toggle('oilResolved',!!row);
  text.textContent=row?summary(row):'Choose the applicable engine oil';
  if(row)onOil?.(row,data.source==='GSF'?'GSF':'HaynesPro');
  if(data.oil.length>1&&!row)choose('Choose oil',data.oil.map(r=>[r.applicability,summary(r)].filter(Boolean).join(' · ')),async selected=>{
   const run=++generation;actions.firstChild.disabled=true;
   try{
    const reply=await fetch('/api/availability?'+url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:data.version,selected})}).then(r=>r.json());
    if(!active(run))return;
    if(reply.status==='RELOAD'){load();return;}
    if(reply.status!=='MATCHED')throw Error();
    remember(reply.result);render(reply.result);
   }catch{if(active(run)){render(data);text.textContent+=' · Selection could not be saved. Please retry.';}}
  },data.selected);
 }
 const remember=data=>rememberJobSnapshot(cacheKey,data);
 function fail(message){
  text.textContent=message||oilWarning;
  const retry=document.createElement('button');retry.type='button';retry.textContent='Retry oil lookup';retry.onclick=()=>load(true);actions.replaceChildren(retry);
 }
 async function load(retry=false){
  const run=++generation;
   host.classList.remove('oilResolved');
  actions.replaceChildren();text.textContent='Loading job oil details…';
  const cached=readJobSnapshot(cacheKey);
  if(!retry&&cached?.registration===reg&&cached.oil?.length){
   render(cached);
  }
  if(!retry&&(savedOnly||confirmedJobOil(cached,reg))){
   const shared=await readSharedJobSnapshot(url);
   if(!active(run))return;
   if(shared?.status==='MATCHED'&&confirmedJobOil(shared.result,reg)){
    if(JSON.stringify(shared.result)!==JSON.stringify(cached)){remember(shared.result);render(shared.result);}
   }else if(!cached?.oil?.length)text.textContent='';
   return;
  }
  try{
   const query=new URLSearchParams(url);if(retry)query.set('retry','1');
   const reply=await jobOilReply(query);
   if(!active(run))return;
   const data=reply.result;
   if(reply.status!=='MATCHED'||data?.registration!==reg)throw Error(reply.status);
   if(data.oil?.length){remember(data);render(data);return;}
   if(!/^t_\d+$/.test(data.typeId||''))throw Error();
   text.textContent=data.workerUpdateRequired?'Open the vehicle’s Lubricants page for its oil details.':'Check the engine oil on the vehicle’s Lubricants page.';
   const link=document.createElement('a');link.href='https://www.workshopdata.com/touch/site/layout/lubricants?typeId='+encodeURIComponent(data.typeId)+'&currentSubject=REPAIR_DATA&currentPage=QUICKGUIDES&groupId=QUICKGUIDES';link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open Lubricants';
   const retryButton=document.createElement('button');retryButton.type='button';retryButton.textContent='Retry oil lookup';retryButton.onclick=()=>load(true);actions.replaceChildren(link,retryButton);
  }catch(error){
   if(!active(run))return;
   if(cached?.registration===reg&&cached.oil?.length){render(cached);text.textContent+=' · Saved result';return;}
   fail(({OFFLINE:'Automatic oil lookup unavailable. Check HaynesPro or GSF.',LOGIN_REQUIRED:'Check HaynesPro sign-in or confirm the oil in GSF.',AMBIGUOUS:'Check the vehicle variant before choosing engine oil.',OIL_UNAVAILABLE:oilWarning})[error.message]);
  }
 }
 Promise.resolve().then(()=>{if(text.isConnected)load();});
}
function engineOilIcon(){
 const icon=document.createElement('span');
 icon.className='jobEngineOilIcon';icon.setAttribute('aria-hidden','true');
 icon.innerHTML='<svg viewBox="0 0 32 28" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M3 11h5l4-4h7l3 4 7-4-2 6-6 5v4H8l-5-5zM12 3h7m-3.5 0v4"/><path fill="currentColor" stroke="none" d="M28 15s-3 3.7-3 5.5a3 3 0 0 0 6 0C31 18.7 28 15 28 15z"/></svg>';
 return icon;
}
root.mountJobEngineOil=function(modal,controls,job=root.__vectaJobEditorBaseline?.job){
 if(!job?.id)return;
 const box=document.createElement('div'),label=document.createElement('strong'),out=document.createElement('span');
 const icon=engineOilIcon();
 out.className='jobEngineOilDetails';box.appendChild(icon);
 box.className='jobEngineOil';label.textContent='Engine oil';box.append(label,out);controls.appendChild(box);
 let last='',timer;
 const field=id=>modal.querySelector('#job_'+id);
 function refresh(){
  if(!box.isConnected)return;
  const reg=String(field('registration')?.value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const type=field('job_type');
  const service=root.isRoadGoingServiceJob?.({...job,registration:reg,job_types:null,job_type:type?.value||job.job_type,work_required:type?'':job.work_required});
  const sameVehicle=reg===String(job.registration||field('registration')?.getAttribute?.('value')||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const fuel=root.jobEditorFuel?.(modal)??field('fuel_type')?.value??(sameVehicle?job.fuel_type:'');
  box.hidden=!service||field('no_vehicle')?.checked||(!sameVehicle&&!fuel)||(root.isBatteryElectricFuel?.(fuel)??/^(?:electric|electricity|bev)$/i.test(fuel||''));
  if(box.hidden){last='';out.replaceChildren();return;}
  if(reg===last&&out.childNodes.length)return;
  last=reg;
  if(!/^[A-Z0-9]{2,8}$/.test(reg)){out.textContent='Enter the registration for the oil lookup.';return;}
  mountOilLookup(out,job.id,reg);
 }
 (modal.querySelector('.jobModalCard')||modal).addEventListener('click',e=>{if(e.target.closest?.('[data-template]'))refresh();});
 for(const name of ['job_type','no_vehicle','registration','fuel_type'])field(name)?.addEventListener('change',refresh);
 field('job_type')?.addEventListener('vecta-service-type',refresh);
 field('registration')?.addEventListener('input',()=>{clearTimeout(timer);out.replaceChildren();timer=setTimeout(refresh,500);});
 Promise.resolve().then(refresh);
};

const safeImage=value=>/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.(svgz?|png|jpe?g|webp)$/.test(value||'')?value:'';
async function populatePrintedJobOil(sheet,job){
 if(!job?.id||job.no_vehicle||(root.isBatteryElectricService?.(job)??/^(?:electric|electricity|bev)$/i.test(job.fuel_type||''))||!root.isRoadGoingServiceJob?.(job))return;
 const reg=String(job.registration||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const work=sheet.querySelector('[data-print-job-work]');
 if(!work||!(/^[A-Z0-9]{2,8}$/.test(reg)))return;
 const cacheKey='vecta:job-oil:'+job.id+':'+reg;
 let data=readJobSnapshot(cacheKey);
 const query=new URLSearchParams({haynes:'oil',job:String(job.id),reg});
 const reply=await readSharedJobSnapshot(query);
 if(reply?.status==='MATCHED'&&confirmedJobOil(reply.result,reg)){
  data=reply.result;rememberJobSnapshot(cacheKey,data);
 }
 if(!work.isConnected)return;
 const row=data?.registration===reg&&Number.isInteger(data.selected)?data.oil?.[data.selected]:null;
 const line=document.createElement('p'),label=document.createElement('strong');
 label.textContent='Engine oil: ';
 line.className='printJobOil';line.append(label,row?.specification?oilSummary(row.specification,row.capacity):'Check specification and refill quantity in HaynesPro or GSF.');
 work.appendChild(line);
}
root.printJobWithOil=async function(sheet,job,print){
 const header=sheet.firstElementChild;
 try{await populatePrintedJobOil(sheet,job);}catch{}
 if(sheet.firstElementChild===header)print();
};
// Freeze the already personalised screen artwork at print resolution.
root.prepareHaynesServicePrint=async function(scope){
 const service=scope?.querySelector('.servicePrint[data-sheet-type=service]');
 if(service)root.initServiceConditionFindings(service);
 const logo=scope?.querySelector('.ssWebsiteLogo');
 const badge=scope?.querySelector('.ssManufacturerLogo');
 await Promise.all([logo,badge].filter(image=>typeof image?.decode==='function').map(image=>image.decode().catch(()=>{})));
 const img=scope?.querySelector('.ssHaynesVehicle img, .haynesInvoiceHeaderVehicle img');
 if(!img||!img.src.startsWith('data:image/svg+xml')||img.dataset.printSnapshot)return;
 const original=img.src;if(typeof img.decode==='function')await img.decode();
 const canvas=document.createElement('canvas');canvas.width=Math.max(1200,img.naturalWidth*4);canvas.height=Math.round(canvas.width*img.naturalHeight/img.naturalWidth);
 const context=canvas.getContext('2d');if(!context)return;context.drawImage(img,0,0,canvas.width,canvas.height);
 img.src=canvas.toDataURL('image/png');img.dataset.printSnapshot='1';
 const restore=()=>{if(img.dataset.printSnapshot){img.src=original;delete img.dataset.printSnapshot;}root.removeEventListener('afterprint',restore);};
 root.addEventListener('afterprint',restore,{once:true});
 if(typeof img.decode==='function')await img.decode();
};
root.openServiceResetProcedure=async function(){
 const sheet=document.querySelector('#printSheet .servicePrint');
 const reg=String(sheet?.dataset.resetRegistration||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 if(!sheet||!reg)return;
 let box=sheet.querySelector('.ssResetInstructions');
 if(!box){box=document.createElement('section');box.className='ssResetInstructions';sheet.appendChild(box);}
 box.scrollIntoView?.({block:'nearest'});
 if(box.dataset.registration===reg&&box.querySelector('ol'))return;
 if(box.dataset.loading===reg)return;
 box.dataset.registration=reg;box.dataset.loading=reg;
 box.textContent='Looking up the HaynesPro service indicator reset for '+reg+'…';
 try{
  const query=new URLSearchParams({haynes:'service',purpose:'indicator-reset',reg});
  const reply=await serviceReply('',query);
  if(!box.isConnected||box.dataset.registration!==reg)return;
  const data=reply.result;
  if(reply.status!=='MATCHED'||data?.kind!=='indicator-reset'||data.vehicle.registration!==reg||!data.steps?.length)throw Error(reply.status);
  const title=document.createElement('strong');title.textContent='HaynesPro service indicator reset · '+reg;
  const list=document.createElement('ol');
  for(const step of data.steps){const item=document.createElement('li');item.textContent=step;list.appendChild(item);}
  box.replaceChildren(title,list);root.persistServiceSheetDraft?.();
 }catch(error){
  if(!box.isConnected||box.dataset.registration!==reg)return;
  const reason={OFFLINE:'The Haynes worker is offline.',LOGIN_REQUIRED:'Sign in to HaynesPro on the workshop PC.',WORKER_UPDATE_REQUIRED:'The workshop PC needs the updated Haynes worker.'}[error.message]||'HaynesPro could not return the procedure.';
  box.textContent=reason+' Press Reset Guide to retry. Manual route: Maintenance → Service indicator reset → Service indicator reset.';
 }finally{delete box.dataset.loading;}
};
function upgradeFullServiceFields(sheet){
 const ops=sheet.querySelector('.ssOps');
 if(ops&&!ops.parentElement.querySelector('.ssFilterNote'))ops.insertAdjacentHTML('afterend','<small class="ssFilterNote">Fuel filter / spark plugs when due or authorised.</small>');

 const fluids=sheet.querySelector('.ssFluidsHorizontal');
 if(fluids&&!fluids.querySelector('.ssPowerSteeringFluid')){
  fluids.insertAdjacentHTML('beforeend','<div class="ssFluidInline ssPowerSteeringFluid"><b>Power steering</b><div class="ssHaynesFluidChecks"><label>Topped up <button type="button" class="ssTickBox ssHaynesTopUp" role="checkbox" aria-label="Power steering topped up" aria-checked="false" onclick="toggleServiceCheck(this)"></button></label></div></div>');
 }
 const brake=Array.from(sheet.querySelectorAll('.ssFluidInline')).find(cell=>cell.querySelector('b')?.textContent.trim()==='Brake Fluid');
 if(brake&&!brake.querySelector('.ssWaterContent'))brake.insertAdjacentHTML('beforeend','<label class="ssWaterContent">Water content <input type="number" min="0" max="100" step="0.1" aria-label="Brake fluid water content (%)"> %</label>');
 const pre=sheet.querySelector('.oilRange');
 if(pre)pre.setAttribute('aria-label','Oil level at start');
 const footer=sheet.querySelector('.ssFooter'),health=sheet.querySelector('.ssHealth')?.closest('.ssSection');
 if(footer&&health&&!health.classList.contains('ssFullScore')){
  health.classList.add('ssFullScore');footer.before(health);
 }
}
function bindServiceTyreReadings(sheet){
 // Show the original starting points without recording them on an older blank sheet.
 for(const value of sheet.querySelectorAll('.ssTyreMeasure .ssMeasureValue')){
  value.dataset.startingValue=value.closest('.ssTreadDepth')?'6':'35';
 }
 for(const cell of sheet.querySelectorAll('.ssTreadDepth,.ssPressure')){
  if(cell.querySelector('.ssMeasureValue'))continue;
  const depth=cell.classList.contains('ssTreadDepth'),saved=cell.textContent.trim();
  const initial=saved||(sheet.dataset.newMeasurements==='true'?(depth?'6':'35'):'');
  const position=cell.parentElement.firstElementChild.textContent.trim();
  cell.removeAttribute('contenteditable');
  cell.innerHTML='<button type="button" data-step="-1">−</button><span class="ssMeasureValue" contenteditable="true" role="textbox" inputmode="decimal"></span><button type="button" data-step="1">+</button>';
  const label=position+(depth?' tread depth (mm)':' pressure (psi)');
  const value=cell.querySelector('.ssMeasureValue');value.textContent=initial;value.dataset.startingValue=depth?'6':'35';value.setAttribute('aria-label',label);
  for(const button of cell.querySelectorAll('button'))button.setAttribute('aria-label',(button.dataset.step==='1'?'Increase ':'Decrease ')+label);
 }
 delete sheet.dataset.newMeasurements;
 // Rebind after draft recovery and sheet-type switches, which restore cloned HTML.
 sheet.onclick=function(event){
  const button=event.target.closest?.('.ssTyreMeasure [data-step]');
  if(!button)return;
  const cell=button.parentElement,value=cell.querySelector('.ssMeasureValue');
  const current=parseFloat(value.textContent.trim().replace(',','.'));
  const pressure=cell.classList.contains('ssPressure');
  const reading=Number.isFinite(current)?current:(pressure?35:6);
  const direction=button.dataset.step.startsWith('-')?-1:1;
  const next=reading+direction;
  value.textContent=String(Math.max(0,Number(next.toFixed(1))));
  value.dispatchEvent(new Event('input',{bubbles:true}));
 };
}
const batteryVerdicts={
 good:['green','Good',null],
 monitor:['amber','Monitor',90],
 replace:['red','Replace',85]
};
const recordedBatteryVerdicts={
 good:batteryVerdicts.good,
 recharge:['amber','Good — recharge',89],
 retest:['amber','Charge and retest',89],
 replace:['red','Replace battery',85]
};
const noBatteryTest=['neutral','Not tested',null];
const legacyBatteryNotRecorded=['neutral','Not recorded',null];
const batteryResultMarkup='<output class="ssBatteryResult" aria-label="Battery tester result">Not tested</output>';
function savedBatteryResult(value){
 const key=value?.trim().toLowerCase();
 return ({'replace battery':'replace','replacement recommended':'replace','good — recharge':'recharge','charge and retest':'retest'})[key]||key;
}
function readBatteryScore(input){
 const raw=String(input?.value||'').trim(),badInput=!!input?.validity?.badInput;
 if(badInput||!raw)return {value:null,invalid:badInput};
 if(!/^(?:[0-9]{1,2}|100)$/.test(raw))return {value:null,invalid:true};
 return {value:Number(raw),invalid:false};
}
function batteryAssessment(panel){
 const input=panel?.querySelector('.ssBatteryInputs input');
 const result=panel?.querySelector('.ssBatteryResult');
 const oldSelect=panel?.querySelector('.ssBatteryInputs select');
 const reading=readBatteryScore(input);
 if(!reading.invalid&&(oldSelect||result?.hasAttribute('data-recorded-verdict'))){
  const saved=result?.dataset.recordedVerdict??savedBatteryResult(oldSelect?.value);
  return Object.hasOwn(recordedBatteryVerdicts,saved)?recordedBatteryVerdicts[saved]:legacyBatteryNotRecorded;
 }
 if(reading.value===null)return noBatteryTest;
 return reading.value>=80?batteryVerdicts.good:reading.value>60?batteryVerdicts.monitor:batteryVerdicts.replace;
}
root.capBatteryHealthScore=function(document,score){
 const cap=batteryAssessment(document.querySelector('.servicePrint .ssBatteryTest'))[2];
 return cap===null?score:Math.min(score??100,cap);
};
// A cached Workshop shell may have opened before the score bridge was added.
function refreshOverallHealth(sheet){
 if(root.updateServiceHealthScore){root.updateServiceHealthScore();return;}
 const out=sheet.querySelector('#serviceHealthPercent'),panel=out?.closest('.ssHealth');
 if(!out)return;
 const groups=new Map([...sheet.querySelectorAll('.ssRagDot.selected')].map(el=>[el.dataset.group,Number(el.dataset.score||0)]));
 const values=[...groups.values()],base=values.length?Math.round(values.reduce((total,score)=>total+score,0)/values.length):null;
 const score=root.capBatteryHealthScore(sheet.ownerDocument,base);
 out.textContent=score===null?'—%':score+'%';
 if(panel){
  panel.classList.remove('scorePass','scoreAdvisory','scoreFail');
  if(score!==null)panel.classList.add(score>=90?'scorePass':score>=60?'scoreAdvisory':'scoreFail');
 }
}
const alignmentWording='We recommend wheel alignment due to uneven tyre wear.';
function bindBatteryAndAlignment(sheet){
 const tyreTable=sheet.querySelector('.ssTyreMeasure');
 const side=sheet.querySelector('.ssRightStack');
 const fallback=sheet.querySelector('.ssLower,.ssBottom,.ssFooter');
 if(!side&&!fallback)return;
 let panel=sheet.querySelector('.ssConditionFindings');
 if(!panel){
  (side||fallback).insertAdjacentHTML(side?'beforeend':'beforebegin',`<div class="ssConditionFindings">
   <section class="ssSection ssBatteryTest">
    <div class="ssTitle"><svg class="ssBatteryIcon" viewBox="0 0 36 26" width="29" height="21" aria-hidden="true" focusable="false"><rect x="6" y="3" width="6" height="5" rx="1" fill="#bac6cf"/><rect x="24" y="3" width="6" height="5" rx="1" fill="#ef6262"/><rect x="2" y="7" width="32" height="17" rx="3" fill="#20272f" stroke="#f3f5f7" stroke-width="1.5"/><path d="M5 10h26" fill="none" stroke="#7e8995" stroke-width="1.2"/><path d="M8 16h6m8 0h6m-3-3v6" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg><span class="ssBatteryTitle">12V battery &amp; alternator test</span></div>
    <div class="ssBatteryControls">
     <div class="ssBatteryInputs"><label>Tester’s health score (%) <input type="number" min="0" max="100" step="1" inputmode="numeric" aria-label="Tester’s battery health score (%)"></label>
     <label>Tester’s result ${batteryResultMarkup}</label></div>
     <fieldset class="ssAlternatorControls"><legend>Alternator test result</legend>
      <div class="ssAlternatorChoices"><label><input type="radio" name="vecta-service-alternator" value="pass">Pass</label><label><input type="radio" name="vecta-service-alternator" value="fail">Fail</label></div>
     </fieldset>
    </div>
    <div class="ssBatterySummary" aria-live="polite"></div>
    <div class="ssBatteryVerdictPrint" hidden></div><div class="ssAlternatorSummary" hidden></div>
   </section>
   <section class="ssSection ssAlignmentFinding">
    <div class="ssTitle">Tyre wear</div>
    <label class="ssAlignmentControl"><input type="checkbox"> ${alignmentWording}</label>
    <div class="ssAlignmentSummary" hidden>${alignmentWording}</div>
   </section>
  </div>`);
  panel=sheet.querySelector('.ssConditionFindings');
 }
 if(side&&panel.parentElement!==side)side.appendChild(panel);
 if(!side&&fallback&&panel.nextElementSibling!==fallback)fallback.before(panel);
 const finding=sheet.querySelector('.ssAlignmentFinding');
 if(tyreTable&&finding&&tyreTable.nextElementSibling!==finding)tyreTable.after(finding);
 finding?.classList.toggle('ssAlignmentBelowTyres',!!tyreTable);
 const score=panel.querySelector('.ssBatteryInputs input');
 const oldVerdict=panel.querySelector('.ssBatteryInputs select');
 if(oldVerdict){
  const recorded=savedBatteryResult(oldVerdict.value);
  oldVerdict.insertAdjacentHTML('beforebegin',batteryResultMarkup);
  oldVerdict.previousElementSibling.dataset.recordedVerdict=Object.hasOwn(recordedBatteryVerdicts,recorded)?recorded:'';
  oldVerdict.remove();
 }
 const verdict=panel.querySelector('.ssBatteryResult');
 const electric=sheet.dataset.electricService==='true';
 const title=panel.querySelector('.ssBatteryTitle');
 const alternator=panel.querySelector('.ssAlternatorControls'),alternatorResult=panel.querySelector('.ssAlternatorSummary');
 const testerResult=panel.querySelector('.ssBatteryVerdictPrint');
 const battery=panel.querySelector('.ssBatteryTest');
 if(battery&&!battery.querySelector('.ssBatteryPrintFields')){
  battery.querySelector('.ssBatterySummary')?.insertAdjacentHTML('beforebegin',
   '<div class="ssBatteryPrintFields"><div>Tester’s health score (%)<b class="ssPrintedBatteryScore"></b></div><div>Tester’s result<b class="ssPrintedBatteryVerdict"></b></div><div class="ssPrintedAlternator">Alternator test result<b><span><i class="ssPrintedPass"></i> Pass</span><span><i class="ssPrintedFail"></i> Fail</span></b></div></div>');
 }
 const printFields=battery?.querySelector('.ssBatteryPrintFields');

 title.textContent=electric?'12V battery test':'12V battery & alternator test';
 alternator.hidden=electric;
 const badge=panel.querySelector('.ssBatterySummary'),alignment=finding?.querySelector('.ssAlignmentControl input');
 const message=finding?.querySelector('.ssAlignmentSummary');
 if(!score||!verdict||!badge)return;
 function refreshBattery(){
  const {value,invalid}=readBatteryScore(score);
  const [tone,label]=batteryAssessment(battery);
  verdict.textContent=label;
  if(tone==='neutral')verdict.removeAttribute('data-tone');
  else verdict.dataset.tone=tone;
  badge.dataset.tone=tone;
  score.setAttribute('aria-invalid',String(invalid));
  score.title=invalid?'Enter a whole percentage from 0 to 100':'';
  badge.textContent=invalid?'Battery health score not recorded':
   value!==null?'We have fully tested your battery and its overall health is '+value+'%.':
   tone!=='neutral'?'Battery health score not recorded':'Battery test not recorded';
  if(testerResult){testerResult.hidden=tone==='neutral';testerResult.textContent=tone==='neutral'?'':'Battery tester result: '+label;}
  if(printFields){
   printFields.querySelector('.ssPrintedBatteryScore').textContent=value===null?'Not recorded':String(value);
   const printedVerdict=printFields.querySelector('.ssPrintedBatteryVerdict');
   printedVerdict.textContent=label;
   if(tone==='neutral')printedVerdict.removeAttribute('data-tone');
   else printedVerdict.dataset.tone=tone;
  }
  if(sheet.isConnected)refreshOverallHealth(sheet);
 }
 function refreshAlternator(){
  const result=alternator.querySelector('input:checked')?.value;
  alternatorResult.hidden=electric||!['pass','fail'].includes(result);
  alternatorResult.textContent=alternatorResult.hidden?'':'Alternator test result: '+(result==='pass'?'Pass':'Fail');
  alternatorResult.dataset.tone=result==='pass'?'green':'red';
  if(printFields){
   printFields.querySelector('.ssPrintedAlternator').hidden=electric;
   printFields.querySelector('.ssPrintedPass').textContent=result==='pass'&&!electric?'✓':'';
   printFields.querySelector('.ssPrintedFail').textContent=result==='fail'&&!electric?'✓':'';
  }

 }
 function refreshAlignment(){
  if(!alignment||!message)return;
  message.hidden=!alignment.checked;
  message.closest('.ssAlignmentFinding').classList.toggle('hasRecommendation',alignment.checked);
 }
 score.oninput=()=>{verdict.removeAttribute('data-recorded-verdict');refreshBattery();};alternator.onchange=refreshAlternator;if(alignment)alignment.onchange=refreshAlignment;
 refreshBattery();refreshAlternator();refreshAlignment();
}
function consolidateServiceNotes(sheet){
 const notes=sheet.querySelector('.ssNotesArea'),section=notes?.closest('.ssSection');
 if(!section)return;
 // If a recent draft moved the existing notes box, put it back without replacing its contents.
 const lower=sheet.querySelector('.ssLower');
 if(lower&&!lower.contains(section)&&section.classList.contains('ssUnifiedNotes'))lower.appendChild(section);
 for(const field of sheet.querySelectorAll('.ssBoxNotes,.ssBrakeNotes')){
  const text=(field.innerText??field.textContent).trim().replace(/^notes\s*:\s*/i,'');
  if(text){
   const label=field.closest('.ssSection')?.querySelector('.ssTitle')?.textContent.trim();
   const line=sheet.ownerDocument.createElement('div');
   line.textContent=(label?label+': ':'')+text;
   if(notes.textContent.trim())notes.appendChild(sheet.ownerDocument.createTextNode('\n'));
   notes.appendChild(line);
  }
  field.remove();
 }
 section.classList.add('ssUnifiedNotes');
 notes.setAttribute('role','textbox');notes.setAttribute('aria-multiline','true');notes.setAttribute('aria-label','Technician Notes');
}
root.consolidateServiceNotes=consolidateServiceNotes;
root.initServiceConditionFindings=function(sheet){
 consolidateServiceNotes(sheet);
 bindBatteryAndAlignment(sheet);
 if(sheet.querySelector('.ssBatteryTest')){
  for(const row of sheet.querySelectorAll('.ssOps tr')){
   if(/^battery condition$/i.test(row.querySelector('td:first-child')?.textContent.trim()||''))row.remove();
  }
 }
};
root.initHaynesServiceSheet=async function(sheet,registration,kind){
 if(!sheet||kind!=='service')return;
 root.initServiceConditionFindings(sheet);
 sheet.dataset.resetRegistration=registration;
 const serviceJob=(root.app?.jobs||[]).find(j=>String(j.id)===sheet.getAttribute('data-job-id'));
 const electric=sheet.dataset.electricService==='true'||(root.isBatteryElectricService?.(serviceJob)??/^(?:electric|electricity|bev)$/i.test(serviceJob?.fuel_type||''));
 const full=sheet.classList.contains('ssFullLayout')&&!electric;
 const interim=sheet.classList.contains('ssInterimLayout')&&!electric;
 const sharedHeader=full||interim;
 if(!electric&&!interim)bindServiceTyreReadings(sheet);
 if(sharedHeader){
  const info=sheet.querySelector('.ssInfo');
  const oldInfo=sheet.querySelector('.ssHaynesHeaderInfo');
  if(oldInfo&&info){oldInfo.classList.remove('ssHaynesHeaderInfo');info.appendChild(oldInfo);}
  if(info&&!Array.from(info.querySelectorAll('.ssInfoRow b')).some(label=>label.textContent.trim()==='Technician:')){
   info.insertAdjacentHTML('beforeend','<div><div class="ssInfoRow"><b>Technician:</b><span></span></div></div>');
  }
  for(const row of info?.querySelectorAll('.ssInfoRow')||[]){
   const field=row.querySelector('b')?.textContent.trim().replace(':','').toLowerCase();
   row.dataset.field=field;
   if(field==='technician')row.querySelector('span')?.classList.add('ssTechnicianValue');
  }
  const due=sheet.querySelector('.ssDueSummary');
  if(info&&due)info.after(due);
  const technician=sheet.querySelector('.ssTechnicianValue');
  if(technician&&!technician.textContent.trim())technician.textContent=serviceJob?.technician||'';
  root.renderBookedServiceWork?.(sheet,full?'full':'interim');
  if(interim){
   const title=sheet.querySelector('.ssDocumentTitle');
   if(title)title.textContent='Interim service sheet';
  }
  sheet.querySelector('.ssMileageEntry')?.setAttribute('inputmode','numeric');
  root.VectaJobMotAdvisories?.bindPaperworkMot?.(sheet);
  if(full)upgradeFullServiceFields(sheet);
 }
 const brand=sheet.querySelector('.ssBrand');
 if(brand&&brand.querySelector('.ssWebsiteLogo')?.getAttribute('src')!=='/assets/vecta-service-logo.webp'){
  const logo=document.createElement('img');logo.className='ssWebsiteLogo';logo.src='/assets/vecta-service-logo.webp';logo.alt='VECTA Vehicle Servicing and repairs';brand.replaceChildren(logo);
 }
 for(const cell of sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline')){
  if(/^(oil specification|quantity)$/i.test(cell.querySelector('b')?.textContent.trim()||''))cell.classList.add('ssOilReference');
 }
 if(full){const oilLabel=sheet.querySelector('.ssOilReference b');if(oilLabel)oilLabel.textContent='Oil type';}
 const oilFields=()=>sheet.querySelectorAll('.ssFluidsHorizontal .ssField');
 let summary=sheet.querySelector('.ssEngineOilSummary');
 if(!summary){
  summary=document.createElement('div');summary.className='ssEngineOilSummary';summary.setAttribute('aria-live','polite');
 }
 // Saved sheets can contain the old oil controls inside the vehicle details.
 const fluids=sheet.querySelector('.ssFluidsHorizontal');
 fluids?.before(summary);
 const summaryText=document.createElement('span');
 summary.replaceChildren(engineOilIcon(),summaryText);
 if(interim&&fluids?.querySelector('.ssOilReference')){
  const edit=document.createElement('button');
  edit.type='button';edit.className='ssInterimOilEdit';edit.textContent='Edit oil details';
  edit.setAttribute('aria-expanded','false');
  fluids.classList.remove('ssInterimOilEditing');
  edit.onclick=()=>{
   const opened=fluids.classList.toggle('ssInterimOilEditing');
   edit.setAttribute('aria-expanded',String(opened));
   edit.textContent=opened?'Hide oil fields':'Edit oil details';
   if(opened)oilFields()[0]?.focus();
  };
  summary.appendChild(edit);
 }

 let oilMeasure;
 const updateSummary=()=>{
  const [spec,fill]=Array.from(oilFields());
  summary.hidden=electric;
  const specification=spec?.textContent.trim()||'',capacity=compactCapacity(fill?.textContent.trim());
  if(full&&spec&&specification){
   // Size unusually long specifications, without shortening the saved wording.
   oilMeasure??=sheet.ownerDocument.createElement('canvas').getContext?.('2d');
   if(oilMeasure){
    oilMeasure.font='bold 16px Arial';
    const width=oilMeasure.measureText(specification.replace(/\s+/g,' ')).width;
    const available=Math.min(194,spec.parentElement.clientWidth-8);
    if(width>0&&available>0)spec.style.setProperty('--ss-oil-fit',Math.min(16,16*available/width).toFixed(2)+'px');
   }
  }else spec?.style.removeProperty('--ss-oil-fit');
  const source=specification&&spec?.dataset.jobOil===specification?(spec.dataset.jobOilSource==='GSF'?' · GSF':' · HaynesPro'):specification&&spec?.getAttribute('data-haynes-auto')===specification?' · HaynesPro':'';
  const warning=oilCheckMessage(specification,capacity);
  summaryText.innerHTML='<b>Engine oil'+source+'</b> <span>'+(full?'Oil type':'Grade / specification')+' <strong>'+esc(specification||'Check required')+'</strong></span> <span>Refill <strong>'+esc(capacity||'Check quantity')+'</strong></span>'+(warning?' <em>'+warning+'</em>':'');
 };
 updateSummary();
 sheet.addEventListener('input',event=>{if(Array.from(oilFields()).slice(0,2).includes(event.target))updateSummary();});
 const jobId=sheet.getAttribute('data-job-id'),signed=sheet.dataset.mechanicSigned==='true';
 // Keep the printable threshold alongside the existing next service date.
 // Do not change signed historical paperwork or guess the odometer.
 let serviceDueProof=null;
 function showServiceDueMileage(current,reply){
  if(!full||signed)return;
  const summary=sheet.querySelector('.ssDueSummary');if(!summary)return;
  let cell=summary.querySelector('.ssDueMileage');
  if(!cell){cell=document.createElement('div');cell.className='ssDueMileage';cell.innerHTML='<b>Next service mileage</b><span></span>';summary.appendChild(cell);}
  if(serviceDueProof?.mileage!==current)serviceDueProof=null;
  if(current&&reply?.service_interval_mileage===current&&reply.service_interval_registration===registration&&reply.service_interval_job===jobId&&Number.isSafeInteger(reply.service_interval_miles)&&reply.service_interval_miles>=1000&&reply.service_interval_miles<=100000)serviceDueProof={mileage:current,interval:reply.service_interval_miles};
  const value=cell.querySelector('span');
  value.textContent=current?(current+(serviceDueProof?.interval??12000)).toLocaleString('en-GB')+' miles'+(serviceDueProof?'':' (default)'):'Not recorded';
  cell.dataset.serviceMileage=String(current||'');cell.dataset.serviceInterval=String(current?(serviceDueProof?.interval??12000):'');cell.dataset.serviceIntervalSource=current?(serviceDueProof?'HaynesPro':'default'):'';
 }
 showServiceDueMileage(mileage(sheet));
 if(full&&!signed)sheet.querySelector('.ssMileageEntry')?.addEventListener('input',()=>showServiceDueMileage(mileage(sheet)));
 if(full&&!signed&&jobId)sheet.vectaRefreshServiceDueMileage=async()=>{
  const current=mileage(sheet);if(!current)return;
  const shared=await readSharedJobSnapshot(new URLSearchParams({haynes:'service',job:jobId,reg:registration,sheet:'full'}));
  if(sheet.isConnected&&mileage(sheet)===current)showServiceDueMileage(current,shared);
 };


 let paperworkRecommendationsRun=0,paperworkSchedule=null;
 function renderPaperworkRecommendations(data){
  if(!jobId||!sheet.isConnected)return;
  paperworkSchedule=data;
  const run=++paperworkRecommendationsRun,current=mileage(sheet);
  Promise.all([getRecommendedTools(),getRecommendedPaperwork(),getRenewalRules()]).then(async ([tools,paper,rules])=>{
   const state=await tools.getRecommendedWork(jobId,registration);
   if(run!==paperworkRecommendationsRun||!sheet.isConnected||mileage(sheet)!==current)return;
   const job={...serviceJob,registration};
   const items=tools.recommendationItems({job,mileage:current,data:paperworkSchedule,saved:state,decide:rules.renewalDecision});
   // The customer copy must not carry typed staff notes or unsent quote
   // details. Reuse the same structured schedule evidence, not private prose.
   const scheduled=tools.recommendationItems({job,mileage:current,data:paperworkSchedule,saved:{history:state.history},decide:rules.renewalDecision});
   const reasons=new Map(scheduled.map(item=>[item.key,item.reason]));
   const summary=paper.renderRecommendedWorkOnSheet(sheet,{items:items.map(item=>({...item,reason:reasons.get(item.key)||''}))});
   if(!summary||!current)return;
   for(const item of items.filter(item=>item.state==='approved')){
    const row=Array.from(summary.querySelectorAll('[data-recommendation-key]')).find(row=>row.dataset.recommendationKey===item.key);
    if(!row)continue;
    const button=document.createElement('button');button.type='button';button.className='ssRecommendedWorkAction';button.textContent='Mark replaced';
    const notice=document.createElement('small');notice.className='ssRecommendedWorkAction';notice.setAttribute('role','status');
    button.onclick=async()=>{
     if(mileage(sheet)!==current||!root.confirm?.('Record '+item.label.toLowerCase()+' as replaced at '+renewalMiles(current)+'?'))return;
     button.disabled=true;
     try{
      await tools.getRecommendedWork(jobId,registration,{version:state.version,key:item.key,action:'complete',mileage:current});
      if(sheet.isConnected)renderPaperworkRecommendations(data);
     }catch(error){if(row.isConnected){button.disabled=false;notice.textContent=error.status===409?'Changed elsewhere. Reopen this sheet and try again.':'Could not record the replacement.';}}
    };
    row.append(button,notice);
   }
  }).catch(()=>{});
 }
 renderPaperworkRecommendations(null);
 let beltSection=sheet.querySelector('.ssTimingRenewal'),beltRun=0;
 if(electric)beltSection?.remove();
 else if(jobId&&!beltSection){
  const footer=sheet.querySelector('.ssFooter');
  if(footer){beltSection=document.createElement('p');beltSection.className='ssTimingRenewal';beltSection.setAttribute('role','status');footer.before(beltSection);}
 }
 const setBeltTiming=(data,current)=>{
  if(!beltSection?.isConnected||electric)return;
  const run=++beltRun;
  beltSection.dataset.mileage=String(current||'');delete beltSection.dataset.evidence;
  const set=value=>{const label=document.createElement('strong');label.textContent='Timing belt renewal: ';beltSection.replaceChildren(label,document.createTextNode(value));};
  set(current?'Not confirmed by Haynes':'Enter current mileage to check');
  if(!data)return;
  getRenewalRules().then(rules=>{
   if(run!==beltRun||!sheet.isConnected||mileage(sheet)!==current)return;
   const answer=rules.renewalDecision(data,'timing-belt',current);
   if(answer?.dueMileage||answer?.intervalMileage)beltSection.dataset.evidence='true';
   set(renewalText(answer));
  }).catch(()=>{});
 };
 if(!beltSection?.textContent||beltSection.dataset.mileage!==String(mileage(sheet))){
  setBeltTiming(null,mileage(sheet));
 }
 const jobOil=!!jobId&&!electric;
 const [specField,fillField]=oilFields();
 const [savedSpec,savedFill]=[specField,fillField].map(field=>field?.textContent.trim());
 const needsOil=oilCheckMessage(savedSpec,savedFill);
 const autoOil=!!savedSpec&&(specField.dataset.jobOil===savedSpec||specField.getAttribute('data-haynes-auto')===savedSpec);
 if(jobOil&&!signed&&(needsOil||autoOil)){
  let oilBox=sheet.querySelector('.ssJobOilLookup');
  if(!oilBox){oilBox=document.createElement('div');oilBox.className='ssJobOilLookup';}
  summary.after(oilBox);
  mountOilLookup(oilBox,jobId,registration,(row,source)=>{
   const fields=oilFields();
   [row.specification,compactCapacity(row.capacity)].forEach((value,i)=>{
    const field=fields[i];if(!field)return;
    if(!field.textContent.trim()||field.dataset.jobOil===field.textContent||field.getAttribute('data-haynes-auto')===field.textContent){
     field.removeAttribute('data-haynes-auto');field.textContent=value||'';field.dataset.jobOil=field.textContent;field.dataset.jobOilSource=source;
    }
   });
   updateSummary();
  },!needsOil);
 }else sheet.querySelector('.ssJobOilLookup')?.remove();
 let config;try{config=await fetch('/api/supabase-config',{cache:'no-store'}).then(r=>r.json());}catch{config=null;}
 if(!sheet.isConnected)return;
 sheet.classList.add('ssHaynesCompact');
 const setResetLink=v=>{
  if(v?.registration!==registration||!/^t_\d+$/.test(v.typeId||''))return;
  let link=sheet.querySelector('.ssHaynesResetLink');
  if(!link){link=document.createElement('a');link.className='ssHaynesResetLink';link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open vehicle in HaynesPro';link.title='Open this vehicle in HaynesPro, then select Service indicator reset';sheet.querySelector('.ssDocumentTitle')?.insertAdjacentElement('afterend',link);}
  link.href='https://www.workshopdata.com/touch/site/layout/modelDetail?typeId='+encodeURIComponent(v.typeId);
 };
 const resetBox=sheet.querySelector('.ssResetInstructions');
 if(resetBox){delete resetBox.dataset.loading;if(resetBox.dataset.registration!==registration||!resetBox.querySelector('ol'))resetBox.remove();}
 setResetLink(root.VectaHaynesJobTools?.snapshot?.(registration));
 const guide=sheet.querySelector('.ssGuide'),health=sheet.querySelector('.ssHealth');
 if(full&&guide&&health?.closest('.ssFullScore'))health.closest('.ssFullScore').before(guide);
 else if(guide&&health)health.appendChild(guide);
 const measures=sheet.querySelector('.ssMeasureGrid'),lower=sheet.querySelector('.ssLower');
 if(measures&&lower&&!sheet.querySelector('.ssHaynesLowerGrid')){
  const compact=document.createElement('div');compact.className='ssHaynesLowerGrid';measures.replaceWith(compact);
  const tyres=measures.children[0],brakes=measures.children[1];
  if(tyres)compact.appendChild(tyres);if(brakes)compact.appendChild(brakes);compact.appendChild(lower);
 }
 const info=sheet.querySelector('.ssInfo');
 if(info&&!sharedHeader){const columns=Array.from(info.children);if(columns.length===3)columns[2].remove();}
 const pre=sheet.querySelector('.ssPre');
 if(pre&&!sharedHeader){for(const cell of Array.from(pre.children)){if(cell.querySelector('.ssPreHead')?.textContent.trim()==='Work Required')cell.remove();}}
 const fluidCells=Array.from(sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline')).filter(cell=>/^(?:Brake Fluid|Coolant|Screenwash)$/i.test(cell.querySelector('b')?.textContent.trim()||''));
 for(const cell of fluidCells){
  if(cell.querySelector('.ssHaynesTopUp'))continue;
  const field=cell.querySelector('.ssField');if(!field)continue;
  const existing=field.textContent.trim(),tick=document.createElement('span');
  tick.className='ssTickBox ssHaynesTopUp';tick.setAttribute('role','checkbox');tick.setAttribute('tabindex','0');tick.setAttribute('aria-checked','false');tick.setAttribute('aria-label',(cell.querySelector('b')?.textContent||'Fluid')+' topped up');
  tick.setAttribute('onclick',"this.classList.toggle('selected');this.setAttribute('aria-checked',String(this.classList.contains('selected')))");
  field.replaceWith(tick);if(existing){const note=document.createElement('small');note.className='ssHaynesPreviousFluid';note.textContent=existing;cell.appendChild(note);}
 }
 for(const tick of sheet.querySelectorAll('.ssHaynesTopUp'))tick.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();tick.click();}};
 const savedQuantity=!electric&&sheet.querySelectorAll('.ssFluidsHorizontal .ssField')[1];
 if(savedQuantity&&savedQuantity.getAttribute('data-haynes-auto')===savedQuantity.textContent){const short=compactCapacity(savedQuantity.textContent);savedQuantity.textContent=short;savedQuantity.setAttribute('data-haynes-auto',short);}
 for(const cell of fluidCells){
  if(cell.querySelector('.ssHaynesReplaced'))continue;
  const top=cell.querySelector('.ssHaynesTopUp');if(!top)continue;
  const group=document.createElement('div');group.className='ssHaynesFluidChecks';
  const topLabel=document.createElement('label');topLabel.textContent='Topped up ';top.replaceWith(group);topLabel.appendChild(top);group.appendChild(topLabel);
  const replaced=document.createElement('span');replaced.className='ssTickBox ssHaynesTopUp ssHaynesReplaced';replaced.setAttribute('role','checkbox');replaced.setAttribute('tabindex','0');replaced.setAttribute('aria-checked','false');replaced.setAttribute('aria-label',(cell.querySelector('b')?.textContent||'Fluid')+' replaced');replaced.setAttribute('onclick',"this.classList.toggle('selected');this.setAttribute('aria-checked',String(this.classList.contains('selected')))");
  const replaceLabel=document.createElement('label');replaceLabel.textContent='Replaced ';replaceLabel.appendChild(replaced);group.appendChild(replaceLabel);
  replaced.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();replaced.click();}};
 }
 if(full){
  for(const cell of fluidCells){
   const name=cell.querySelector('b').textContent.trim().toLowerCase();
   const label=cell.querySelector('.ssHaynesFluidChecks label');
   if(label&&name!=='brake fluid'){
    label.firstChild.textContent=name==='coolant'?'Tested ':'Refilled ';
    label.querySelector('[role=checkbox]')?.setAttribute('aria-label',name+' '+label.firstChild.textContent.trim());
   }
  }
 }
 let headerInfo=sheet.querySelector('.ssHaynesHeaderInfo');
 if(!sharedHeader&&!headerInfo&&info&&info.children.length===2){headerInfo=info.children[1];headerInfo.classList.add('ssHaynesHeaderInfo');sheet.querySelector('.ssHeader')?.appendChild(headerInfo);}
 let panel=sheet.querySelector('.ssHaynes');
 const archived=!!panel?.querySelector('.ssHaynesColumns');
 for(const row of panel?.querySelectorAll('.ssHaynesConfirm')||[])row.remove();
 for(const heading of panel?.querySelectorAll('.ssHaynesColumns b')||[]){if(heading.textContent==='Engine oil'){while(heading.nextElementSibling?.tagName==='P')heading.nextElementSibling.remove();heading.remove();}}
 for(const footer of panel?.querySelectorAll('.ssHaynesData>small')||[]){if(footer.textContent.startsWith('Retrieved '))footer.remove();}
 if(!panel){panel=document.createElement('section');panel.className='ssSection ssHaynes';panel.innerHTML='<div class="ssTitle">HaynesPro schedule &amp; parts</div><div class="ssHaynesStatus" role="status" aria-live="polite">Enter the current mileage to download service requirements.</div><div class="ssHaynesData"></div>';sheet.querySelector('.ssInfo')?.insertAdjacentElement('afterend',panel);}
 const moveAdditional=()=>{
  const extra=panel.querySelector('.ssHaynesColumns>div:nth-child(2)');
  if(!extra)return;
  if(full&&!extra.querySelector('li')){extra.remove();sheet.querySelector('.ssHaynesRecommendations')?.remove();return;}
  let page=sheet.querySelector('.ssHaynesRecommendations');
  if(!page){page=document.createElement('section');page.className='ssSection ssHaynesRecommendations';sheet.appendChild(page);}
  page.innerHTML='<div class="ssTitle">Manufacturer recommendations — check replacement history</div><p class="ssHaynesRecommendationVehicle"></p>';
  page.querySelector('p').textContent=registration+' · '+mileage(sheet).toLocaleString('en-GB')+' miles';
  extra.querySelector('b')?.remove();page.appendChild(extra);
 };
 moveAdditional();
 const fluidsSection=sheet.querySelector('.ssFluidsHorizontal')?.closest('.ssSection');
 const footer=sheet.querySelector('.ssFooter');
 if(full&&footer){footer.after(panel);panel.classList.remove('ssHaynesIntegrated');}
 else if(fluidsSection){fluidsSection.appendChild(panel);panel.classList.add('ssHaynesIntegrated');}
 let picture=sheet.querySelector('.ssHaynesVehicle');
 if(!picture){picture=document.createElement('div');picture.className='ssHaynesVehicle';sheet.querySelector('.ssHeader')?.appendChild(picture);}
 if(headerInfo&&picture.parentNode)picture.parentNode.insertBefore(headerInfo,picture);
 const vehicleJob=()=>{const normalise=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');return (root.app?.jobs||[]).find(j=>String(j.id)===sheet.getAttribute('data-job-id'))||(root.app?.jobs||[]).find(j=>normalise(j.registration)===normalise(registration))||{registration};};
 picture.dataset.vehiclePicker='';picture.dataset.registration=registration;const fleetId=vehicleJob().fleet_vehicle_id;if(fleetId)picture.dataset.fleetArtworkId=String(fleetId);
 const showManufacturer=img=>{
  const job=vehicleJob();
  const name=[job.make,img?.dataset.vehicleMake,job.vehicle,img?.dataset.vehicleName,sheet.querySelector('.ssHaynesHeaderInfo .ssInfoRow span')?.textContent].map(value=>root.VectaVehicleImage?.manufacturer?.(value||'')).find(Boolean);
  if(!name)return;
  let badge=picture.parentNode.querySelector('.ssManufacturerLogo');
  if(!badge){badge=document.createElement('img');badge.className='ssManufacturerLogo';picture.before(badge);}
  badge.src='/assets/manufacturers/'+name+'.svg';badge.alt=name+' logo';
 };
 showManufacturer(picture.querySelector('img'));
 const personalise=img=>{if(!img)return;img.dataset.vehicleLogo='separate';img.dataset.vehicleCrop='tight';showManufacturer(img);const source=img.dataset.haynesSource||img.dataset.vehicleSource||safeImage(img.getAttribute('src'));if(!source)return;img.src=root.VectaHaynesJobTools?.artworkUrl?.(source)||source;img.dataset.haynesSource=source;img.dataset.vehicleSource=source;img.setAttribute('data-vehicle-image','');img.dataset.registration=registration;img.dataset.vehicleName=img.dataset.vehicleName||vehicleJob().make||sheet.querySelector('.ssHaynesHeaderInfo')?.textContent||'';img.dataset.colour=root.VectaHaynesJobTools?.dashboardColour(vehicleJob())||root.VectaVehicleImage?.resolveColour(registration,'')||'';delete img.dataset.personalising;root.VectaVehicleImage?.mount(picture);};
 const savedImage=picture.querySelector('img');if(savedImage){picture.replaceChildren(savedImage);personalise(savedImage);}else picture.textContent='';

 const showVehicle=v=>{if(v?.registration!==registration)return;setResetLink(v);root.VectaHaynesJobTools?.remember?.(v);const image=safeImage(v.imageUrl);if(image)picture.innerHTML='<img data-vehicle-make="'+esc(v.make)+'" data-vehicle-name="'+esc(v.vehicle||[v.make,v.model].filter(Boolean).join(' '))+'" src="'+esc(image)+'" alt="'+esc(v.vehicle)+'">';personalise(picture.querySelector('img'));sheet.classList.add('ssHasHaynesVehicle');const rows=sheet.querySelectorAll('.ssInfoRow');for(const row of rows){if(row.querySelector('b')?.textContent.trim()==='Vehicle:'){const value=row.querySelector('span');if(value&&v.vehicle)value.textContent=v.vehicle;}}};
 if(!archived){
  const tools=root.VectaHaynesJobTools;
  const saved=tools?.storedDrawing?.({...vehicleJob(),registration})||tools?.artworkSnapshot?.(registration)||tools?.snapshot?.(registration)||tools?.genericImage?.(vehicleJob());
  if(saved?.imageUrl){picture.innerHTML='<img data-vehicle-make="'+esc(saved.make)+'" data-vehicle-name="'+esc([saved.make,saved.model].filter(Boolean).join(' '))+'" src="'+esc(saved.imageUrl)+'" alt="Vehicle illustration">';personalise(picture.querySelector('img'));}
  const request=tools?.hydrateSharedArtwork?.();request?.then(()=>{if(!sheet.isConnected)return;const saved=tools.storedDrawing?.({...vehicleJob(),registration});if(saved?.imageUrl){picture.innerHTML='<img src="'+esc(saved.imageUrl)+'" alt="Saved vehicle illustration">';personalise(picture.querySelector('img'));}}).catch(()=>{});
 }
 let guidedFlow=true,menuChoices=[];try{menuChoices=JSON.parse(panel.getAttribute('data-haynes-menu-choices')||'[]');}catch{}
 let sequence=0,timer,period='',system=panel.getAttribute('data-haynes-system')||'';
 const scope=electric?'ev':full?'full':'interim';
 const partsKey='vecta:job-service-parts:'+jobId+':'+registration+':'+scope;
 let locked=jobId?readJobSnapshot(partsKey):null,manualRefresh=false;
 if(locked?.vehicle?.registration!==registration||!Array.isArray(locked?.parts))locked=null;
 const status=panel.querySelector('.ssHaynesStatus'),body=panel.querySelector('.ssHaynesData');
 const fillOil=(oil,chosen)=>{
  panel.querySelector('.ssOilChoice')?.remove();
  if(electric||!Array.isArray(oil))oil=[];
  panel.setAttribute('data-haynes-oil',JSON.stringify(oil));
  const selected=oil.length===1?0:chosen;
  if(oil.length>1){
   const select=document.createElement('select');select.className='ssOilChoice';select.setAttribute('aria-label','Choose engine oil');
   select.innerHTML='<option value="">Choose oil…</option>'+oil.map((row,i)=>'<option value="'+i+'">'+esc([row.applicability,row.specification,compactCapacity(row.capacity)].filter(Boolean).join(' · '))+'</option>').join('');
   if(Number.isInteger(selected)&&oil[selected])select.options[selected+1].selected=true;
   panel.prepend(select);
   select.onchange=()=>{
    const fields=oilFields();
    for(const field of Array.from(fields).slice(0,2)){field.textContent='';field.removeAttribute('data-haynes-auto');}
    fillOil(oil,select.value===''?null:Number(select.value));
    sheet.dispatchEvent(new root.Event('input',{bubbles:true}));
   };
  }
  if(Number.isInteger(selected)&&oil[selected]){
   panel.setAttribute('data-oil-selection',String(selected));
   const fields=oilFields();
   [oil[selected].specification,compactCapacity(oil[selected].capacity)].forEach((v,i)=>{
    if(fields[i]&&!fields[i].textContent.trim()&&v){fields[i].textContent=v;fields[i].setAttribute('data-haynes-auto',v);}
   });
  }else panel.removeAttribute('data-oil-selection');
  updateSummary();
 };
 if(jobOil)panel.querySelector('.ssOilChoice')?.remove();
 if(archived&&!jobOil){try{const selected=panel.getAttribute('data-oil-selection');fillOil(JSON.parse(panel.getAttribute('data-haynes-oil')||'null'),selected===null?null:Number(selected));}catch{}}

 const requiredRows=[];
 const filterNames={ 'air filter':/^(?:air filter|filter,? air)$/i, 'pollen filter':/^(?:pollen filter|cabin (?:air )?filter|filter,? cabin air|interior filter)$/i, 'fuel filter':/^(?:fuel filter|filter,? fuel)$/i, 'oil & filter change':/^(?:engine oil|oil filter|filter,? oil)$/i, 'engine oil and filter change':/^(?:engine oil|oil filter|filter,? oil)$/i, 'spark plugs':/^(?:spark plugs?|plug,? spark)$/i };
 const operations=sheet.querySelector('.ssOps');
 if(operations){for(const [index,row] of Array.from(operations.querySelectorAll('tr')).entries()){
  if(index===0){if(!row.querySelector('.ssHaynesRequiredHead')){const head=document.createElement('th');head.className='ssHaynesRequiredHead';head.textContent='Required';row.insertBefore(head,row.children[1]);}continue;}
  const label=row.children[0];if(label?.textContent.trim().toLowerCase()==='interim service')label.textContent='Oil & filter change';
  let cell=row.querySelector('.ssHaynesRequired');if(!cell){cell=document.createElement('td');cell.className='ssHaynesRequired';row.insertBefore(cell,row.children[1]);}
  const key=label?.textContent.trim().toLowerCase(),match=filterNames[/^cabin (?:air )?filter$/.test(key)?'pollen filter':key];requiredRows.push({cell,match,label:label.textContent});
 }}
 const renderRequired=(entry,required)=>{const {cell,label}=entry;const row=cell.parentElement,booked=row.dataset.bookedRequired;
  const full=sheet.classList.contains('ssFullLayout'),routine=(full&&row.hasAttribute('data-full-routine-check'))||row.hasAttribute('data-interim-routine-check');
  if(full)required=!routine&&(row.dataset.fullRequiredBaseline==='true'||required);
  else if(routine)required=false;
  else if(booked!==undefined)required=booked==='true'||required;
  if(!electric&&(!entry.match||/^spark plugs$/i.test(label.trim())))required=false;
  let tick=cell.querySelector('.ssHaynesRequiredCheck');if(!routine&&tick?.dataset.manual==='true')return;if(!tick){tick=document.createElement('span');tick.className='ssCheck ssHaynesRequiredCheck';tick.setAttribute('role','checkbox');tick.tabIndex=0;cell.replaceChildren(tick);tick.setAttribute('onclick',"this.dataset.manual='true';this.classList.toggle('selected');this.setAttribute('aria-checked',String(this.classList.contains('selected')));this.parentNode.dataset.required=String(this.classList.contains('selected'))");tick.onkeydown=e=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();tick.click();}};}if(routine){delete tick.dataset.manual;tick.removeAttribute('onclick');tick.onkeydown=null;tick.setAttribute('tabindex','-1');tick.setAttribute('aria-disabled','true');}
  else tick.removeAttribute('aria-disabled');
  tick.textContent='';tick.setAttribute('aria-label',label+' required');tick.classList.toggle('selected',required);tick.setAttribute('aria-checked',String(required));cell.dataset.required=String(required);};
 const showRequired=parts=>{for(const entry of requiredRows){const required=!!entry.match&&(parts||[]).some(part=>{const text=String(typeof part==='string'?part:part?.name||part?.description||part?.label||'').trim().replace(/\s*\([^)]*\)/g,'').replace(/^(?:replace|renew|change)\s+/i,'');return entry.match.test(text);});renderRequired(entry,required);}};
 const clearRequired=()=>{for(const entry of requiredRows)renderRequired(entry,false);};
 clearRequired();
 if(archived){try{showRequired(JSON.parse(panel.getAttribute('data-required-parts')||'null')||body.querySelector('.ssHaynesParts')?.textContent.split(' · ')||[]);}catch{clearRequired();}}
 const clearAuto=()=>{panel.querySelector('.ssOilChoice')?.remove();panel.removeAttribute('data-haynes-oil');panel.removeAttribute('data-oil-selection');sheet.querySelectorAll('[data-haynes-auto]').forEach(e=>{if(jobOil&&Array.from(oilFields()).slice(0,2).includes(e))return;if(e.textContent===e.getAttribute('data-haynes-auto'))e.textContent='';e.removeAttribute('data-haynes-auto');});updateSummary();};

 function addPartsRefresh(run=changeChoices){
  let button=body.querySelector('[data-refresh-job-parts]');
  if(!button){
   button=document.createElement('button');button.type='button';button.className='ssHaynesRefresh';button.dataset.refreshJobParts='';button.textContent='Refresh Haynes requirements';body.prepend(button);
  }
  button.onclick=run;
 }
 function changeChoices(){
  manualRefresh=true;menuChoices=[];period='';system='';panel.removeAttribute('data-haynes-menu-choices');load();
 }
 const scheduleControl=(data,selected)=>'<label class="ssHaynesSelect">Maintenance schedule <select data-schedule aria-label="Haynes maintenance schedule"><option value="">Choose the schedule for this vehicle…</option>'+(data.schedules||[]).map(s=>'<option value="'+esc(s.id)+'"'+(s.id===selected?' selected':'')+'>'+esc(s.label)+'</option>').join('')+'</select></label>';
 const bindSchedule=refresh=>{const select=body.querySelector('[data-schedule]');if(select)select.onchange=e=>{
  system=e.target.value;period='';manualRefresh=refresh||manualRefresh;panel.removeAttribute('data-haynes-oil');panel.removeAttribute('data-required-parts');load();
 };};
 function showSchedule(data,current){
   system=data.system||'';if(system)panel.setAttribute('data-haynes-system',system);else panel.removeAttribute('data-haynes-system');
   guidedFlow=data.menuFlow==='guided';
   const stale=data.mileage!==current;
   setBeltTiming(stale?null:data,current);
   renderPaperworkRecommendations(stale?null:data);
   showVehicle(data.vehicle);showRequired(data.parts);panel.setAttribute('data-required-parts',JSON.stringify(data.parts));period=data.period;panel.setAttribute('data-fetched-at',data.fetchedAt);panel.setAttribute('data-mileage',String(data.mileage));
   status.textContent='HaynesPro · '+data.conditions+' · Current mileage: '+current.toLocaleString('en-GB')+' miles'+(data.ageMonths!==null?' · '+data.ageMonths+' months since registration':' · Age unavailable');
   body.innerHTML=(data.schedules?.length>1?scheduleControl(data,system):'')+'<label class="ssHaynesSelect">Service interval <select data-period aria-label="Haynes service interval">'+data.periods.map(p=>'<option value="'+esc(p.id)+'"'+(p.id===period?' selected':'')+'>'+esc(p.label)+'</option>').join('')+'</select></label><div class="ssHaynesColumns"><div><b>Scheduled parts / filters</b><p class="ssHaynesParts">'+data.parts.map(esc).join(' · ')+'</p></div><div><b>Additional work — check replacement history</b><ul>'+data.additional.map(p=>'<li>'+esc(p)+'</li>').join('')+'</ul></div></div>';
   if(stale)body.querySelector('.ssHaynesColumns>div:nth-child(2)')?.remove();else moveAdditional();
   if(data.menuFlow==='guided'){body.querySelector('[data-period]').closest('label').hidden=true;const reset=document.createElement('button');reset.type='button';reset.className='ssHaynesRefresh';reset.textContent='Change Haynes choices';reset.onclick=changeChoices;body.prepend(reset);}else{bindSchedule(true);body.querySelector('[data-period]').onchange=e=>{period=e.target.value;manualRefresh=true;load();};}
   if(stale){
    status.textContent='Saved Haynes parts checked at '+data.mileage.toLocaleString('en-GB')+' miles.';
    if(config?.haynesServiceTest&&current)addPartsRefresh();
   }
   if(!jobOil)fillOil(data.oil);
 }
 async function load(retry=false){
  if(!sheet.isConnected)return;
  const run=++sequence,current=mileage(sheet);sheet.querySelector('.ssHaynesRecommendations')?.remove();clearAuto();clearRequired();body.innerHTML='';panel.removeAttribute('data-confirmed');panel.setAttribute('data-mileage',String(current));
  setBeltTiming(null,current);
  if(locked&&!manualRefresh){showSchedule(locked,current);return;}
  if(!current&&!jobId){status.textContent='Enter the current mileage to download service requirements.';return;}
  status.textContent='Loading service requirements…';
  try{
   const query=serviceQuery(registration,current,period,system,guidedFlow,menuChoices);
   if(jobId)query.set('sheet',scope);
   if(!current){query.delete('mileage');query.set('saved_only','1');}
   if(retry)query.set('retry','1');
   if(manualRefresh)query.set('refresh','1');
   const d=!current?await readSharedJobSnapshot(query):await serviceReply(jobId,query);
   if(!d)throw Error('UNAVAILABLE');
   if(run!==sequence||!sheet.isConnected||mileage(sheet)!==current)return;
   showServiceDueMileage(current,d);
   if(!current&&d.status==='NOT_FOUND'){status.textContent='Enter the current mileage to download service requirements.';return;}
   if(d.status!=='MATCHED')throw Error(d.status);
   const data=d.result;if(data.vehicle.registration!==registration||(!d.pinned&&data.mileage!==current))throw Error('MISMATCH');
   guidedFlow=data.menuFlow==='guided';
   if(d.pinned&&jobId&&Array.isArray(data.parts)){
    locked=data;manualRefresh=false;rememberJobSnapshot(partsKey,data);showSchedule(data,current);return;
   }
   if(data.kind==='manual_step'){if(locked)throw Error('INCOMPLETE');status.textContent='Haynes needs a manual step.';body.textContent=data.message;return;}
   if(data.kind==='menu_choice') {
    const repeatedNormal=menuChoices.some(c=>c.menu===data.menu.id);
    menuChoices=menuChoices.slice(0,data.resetFrom);panel.setAttribute('data-haynes-menu-choices',JSON.stringify(menuChoices));
    const normal=automaticServiceMenuChoice(data.menu,scope);
    if(normal&&!repeatedNormal){menuChoices.push({menu:data.menu.id,option:normal.id});panel.setAttribute('data-haynes-menu-choices',JSON.stringify(menuChoices));period='';system='';return load();}
    status.textContent='HaynesPro needs a selection to continue.';
    body.innerHTML='<label class="ssHaynesSelect">'+esc(data.menu.label)+'<select data-next-menu aria-label="'+esc(data.menu.label)+'"><option value="">Choose an option…</option>'+data.menu.options.map(o=>'<option value="'+esc(o.id)+'">'+esc(o.label)+'</option>').join('')+'</select></label>';
    body.querySelector('[data-next-menu]').onchange=e=>{if(!e.target.value)return;menuChoices.push({menu:data.menu.id,option:e.target.value});panel.setAttribute('data-haynes-menu-choices',JSON.stringify(menuChoices));period='';system='';load();};return;
   }
   if(data.kind==='schedule_choices') {
    status.textContent='Choose the maintenance schedule. Check the year range and fixed or Longlife servicing.';
    system='';panel.removeAttribute('data-haynes-system');panel.removeAttribute('data-haynes-oil');panel.removeAttribute('data-required-parts');
    body.innerHTML=scheduleControl(data,'');bindSchedule();return;
   }
   if(system&&data.system!==system)throw Error('MISMATCH');
   system=data.system||system;if(system)panel.setAttribute('data-haynes-system',system);
   if(data.kind==='period_choices') {
    status.textContent='Choose the service type for this maintenance schedule.';
    body.innerHTML=scheduleControl(data,system)+'<label class="ssHaynesSelect">Service type <select data-period aria-label="Haynes service type"><option value="">Choose the service type…</option>'+data.periods.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.label)+'</option>').join('')+'</select></label>';
    if(data.menuFlow==='guided'){body.querySelector('[data-period]').closest('label').hidden=true;const reset=document.createElement('button');reset.type='button';reset.className='ssHaynesRefresh';reset.textContent='Change Haynes choices';reset.onclick=()=>{menuChoices=[];period='';system='';panel.removeAttribute('data-haynes-menu-choices');load();};body.prepend(reset);}else{bindSchedule();body.querySelector('[data-period]').onchange=e=>{period=e.target.value;load();};}return;
   }
   if(!period&&data.menuFlow!=='guided'){const intervals=data.periods.slice().sort((a,b)=>Number(a.label.split(' ')[0].replace(/,/g,''))-Number(b.label.split(' ')[0].replace(/,/g,''))),selected=intervals.find(p=>Number(p.label.split(' ')[0].replace(/,/g,''))>=current);if(selected&&selected.id!==data.period){period=selected.id;return load();}}
   if(locked)throw Error('INCOMPLETE');
   showSchedule(data,current);
  }catch(e){if(run!==sequence||!sheet.isConnected)return;
   if(locked){
    const failed={period,system,guidedFlow,menuChoices};
    manualRefresh=false;showSchedule(locked,current);status.textContent+=' Refresh didn’t finish; the saved parts were kept.';
    if(current)addPartsRefresh(()=>{({period,system,guidedFlow,menuChoices}=failed);manualRefresh=true;load(true);});
    return;
   }
   status.textContent=({WORKER_UPDATE_REQUIRED:'Update the Workshop PC Haynes worker to download service requirements.',LOGIN_REQUIRED:'Sign in to HaynesPro again using the Workshop PC worker login.',VERIFICATION_REQUIRED:'Complete HaynesPro verification in the Workshop PC worker browser.',SCHEDULE_REQUIRED:'No supported UK service schedule was found. Check this vehicle directly in HaynesPro.',AMBIGUOUS:'HaynesPro found more than one vehicle variant. Check the correct variant in HaynesPro.',OFFLINE:'The Workshop PC Haynes worker is offline. Start it and retry.',NOT_CONFIGURED:'The HaynesPro service relay is not configured for this site.',BUSY:'HaynesPro is busy. Wait for the current lookup and retry.',DAILY_LIMIT:'The daily HaynesPro service lookup limit has been reached.',PENDING:'The HaynesPro service lookup timed out. Check the PC worker and retry.'}[e.message]||'HaynesPro service requirements unavailable. Check the PC worker and retry.');body.innerHTML='<button type="button" class="ssHaynesRefresh">Retry Haynes</button>';body.querySelector('button').onclick=()=>load(true);}
 }
 async function reconcileSavedParts(){
  const run=sequence;
  const query=new URLSearchParams({haynes:'service',job:jobId,reg:registration,sheet:scope});
  const shared=await readSharedJobSnapshot(query);
  if(!sheet.isConnected||manualRefresh||run!==sequence)return;
  showServiceDueMileage(mileage(sheet),shared);
  if(!shared?.pinned||shared.result?.vehicle?.registration!==registration||!Array.isArray(shared.result.parts))return;
  const latest=shared.result;
  if(!archived&&JSON.stringify(latest)===JSON.stringify(locked))return;
  locked=latest;rememberJobSnapshot(partsKey,locked);
  sheet.querySelector('.ssHaynesRecommendations')?.remove();
  showSchedule(locked,mileage(sheet));
 }
 if(signed){
  if(!archived)status.textContent='No Haynes requirements were recorded on this signed sheet.';
  return;
 }
 const field=sheet.querySelector('.ssMileageEntry');if(field&&config?.haynesServiceTest)field.addEventListener('input',()=>{sequence++;paperworkRecommendationsRun++;sheet.querySelector('.ssRecommendedWork')?.remove();clearTimeout(timer);
  if(locked){manualRefresh=false;load();return;}
  if(archived&&jobId){
   sheet.querySelector('.ssHaynesRecommendations')?.remove();
   setBeltTiming(null,mileage(sheet));renderPaperworkRecommendations(null);
   status.textContent='Saved Haynes parts. Mileage changed since the previous check.';
   if(mileage(sheet))addPartsRefresh();
   return;
  }
  setBeltTiming(null,mileage(sheet));sheet.querySelector('.ssHaynesRecommendations')?.remove();clearTimeout(timer);period='';menuChoices=[];panel.removeAttribute('data-haynes-menu-choices');clearAuto();clearRequired();panel.removeAttribute('data-required-parts');body.innerHTML='';status.textContent='Mileage changed — updating Haynes requirements…';panel.removeAttribute('data-confirmed');timer=setTimeout(load,900);});
 if(!config?.haynesServiceTest){
  if(!archived){if(locked)showSchedule(locked,mileage(sheet));else status.textContent='HaynesPro schedule unavailable. Reopen the sheet when connected.';}
  return;
 }
 if(archived){const schedule=body.querySelector('[data-schedule]');if(schedule)schedule.onchange=e=>{system=e.target.value;period='';manualRefresh=true;load();};const select=body.querySelector('[data-period],select:not([data-schedule])');if(select)select.onchange=e=>{period=e.target.value;manualRefresh=true;load();};const reset=body.querySelector('.ssHaynesRefresh');if(reset)reset.onclick=changeChoices;}
 else load();
 if(jobId&&(locked||archived))void reconcileSavedParts();
};
})(window);
