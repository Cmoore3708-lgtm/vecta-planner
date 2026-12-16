function isBatteryElectricFuel(fuel){
  return /^(electric(?:ity)?|pure electric|fully electric|battery[- ]electric(?: vehicle)?|electric vehicle|bev|ev)$/i.test(String(fuel||'').trim());
}
function jobEditorFuel(scope=document){
  const plate=scope.querySelector('#job_registration'),fuel=scope.querySelector('#job_fuel_type');
  const normalise=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!fuel||!plate||normalise(plate.value)!==normalise(fuel.dataset.registration??plate.defaultValue))return '';
  return fuel.value;
}
function isHybridServiceVehicle(job){
  const identity=[job?.fuel_type,job?.fuelType,job?.vehicle,job?.model].join(' ');
  return /\b(?:hybrid|mhev|phev|hev)\b/i.test(identity);
}
function serviceVehicleFuel(job){
  const reg=String(job?.registration||'').replace(/\s/g,'').toUpperCase();
  const vehicle=reg&&typeof app!=='undefined'&&(app.vehicles||[]).find(v=>String(v.registration||'').replace(/\s/g,'').toUpperCase()===reg);
  return [job?.fuel_type,job?.fuelType,vehicle?.fuel_type,vehicle?.fuelType].map(v=>String(v||'').trim()).find(v=>v&&!/^(?:unknown|n\/a|other)$/i.test(v));
}
function hasCombustionServiceEvidence(job,fuel=serviceVehicleFuel(job)){
  if(isHybridServiceVehicle(job))return true;
  if(isBatteryElectricFuel(fuel)||!job?.id||job.no_vehicle)return false;
  const reg=String(job.registration||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!/^[A-Z0-9]{2,8}$/.test(reg))return false;
  try{
    const saved=JSON.parse(globalThis.localStorage?.getItem('vecta:job-oil:'+job.id+':'+reg)||'null');
    const oil=saved?.registration===reg&&Number.isInteger(saved.selected)?saved.oil?.[saved.selected]:null;
    if(!/\b\d{1,2}\s*W\s*[-–/]?\s*\d{2}\b/i.test(String(oil?.specification||'')))return false;
    const capacity=String(oil.capacity||'');
    const quantities=[...capacity.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:\(l\)|l(?:itres?|iters?)?\b)/gi)].map(m=>Number(m[1].replace(',','.')));
    return !/\b(?:without|excluding|pack)\b/i.test(capacity)&&quantities[0]>0&&quantities[0]<=30&&quantities.every(n=>n===quantities[0]);
  }catch{return false;}
}
function isBatteryElectricService(job){
  const fuel=serviceVehicleFuel(job);
  if(hasCombustionServiceEvidence(job,fuel))return false;
  if(fuel)return isBatteryElectricFuel(fuel);
  return /\b(?:EV|electric vehicle|battery electric)\s+servic(?:e|ing)\b/i.test([job?.job_type,job?.service_type,job?.work_required].join(' '));
}
function updateServiceBattery(input){
  input.setAttribute('value',input.value);
  const battery=input.closest('.ssCharge');
  battery.querySelector('i').style.width=input.value+'%';
  battery.querySelector('output').textContent=input.value+'%';
}
function applyElectricServiceSheet(sheet,job){
  if(!sheet||sheet.dataset.sheetType!=='service')return;
  const choice=sheet.dataset.sheetChoice||'auto';
  // A recovered Auto sheet can contain EV markup from an older vehicle match.
  if(choice==='auto'&&hasCombustionServiceEvidence(job)&&sheet.dataset.electricService==='true'){
    switchServiceSheet(sheet,job,'auto');
    return;
  }
  if(!(choice==='ev'||(choice==='auto'&&(sheet.dataset.electricService||isBatteryElectricService(job)))))return;
  restoreInterimServicePresentation(sheet);
  restoreFullServicePresentation(sheet);
  sheet.dataset.electricService='true';
  if(!sheet.querySelector('style[data-ev-layout]'))sheet.insertAdjacentHTML('afterbegin',`<style data-ev-layout>
.servicePrint .ssCharge{display:grid;gap:3px;justify-items:center;padding:4px;font-weight:bold}
.servicePrint .ssBattery{position:relative;width:80%;height:18px;border:2px solid #253b40;border-radius:4px;background:#fff}
.servicePrint .ssBattery:after{content:'';position:absolute;left:100%;top:4px;width:5px;height:7px;background:#253b40}
.servicePrint .ssBattery i{display:block;width:0;height:100%;background:#33a875;print-color-adjust:exact}
.servicePrint .ssBattery input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.servicePrint .ssBattery:focus-within{outline:2px solid #0875bc;outline-offset:2px}
.servicePrint .ssDiagnostic{padding:4px;display:grid;gap:3px}
.servicePrint .ssDiagnostic label{display:flex;align-items:center;gap:5px}
.servicePrint .ssDiagnostic button{padding:0}
.servicePrint .ssScanNotes{min-height:2.4em;border:1px solid #9da5aa;padding:3px;white-space:pre-wrap;overflow-wrap:anywhere}
</style>`);
  sheet.querySelector('.ssDocumentTitle').textContent='EV Service Sheet';
  const oil=sheet.querySelector('.dipWrap');
  if(oil){
    const cell=oil.closest('.ssPreBody');
    cell.dataset.standardGauge=cell.innerHTML;
    cell.previousElementSibling.textContent='Battery charge (at start)';
    cell.innerHTML='<div class="ssCharge"><div class="ssBattery"><i></i><input type="range" aria-label="Battery charge at start (%)" min="0" max="100" value="0" oninput="updateServiceBattery(this)" onclick="updateServiceBattery(this)"></div><output>Unrecorded</output></div>';
  }
  const fluids=sheet.querySelector('.ssFluidsHorizontal');
  if(fluids){
    const title=fluids.closest('.ssSection').querySelector('.ssTitle');
    if(title)for(const node of title.childNodes)if(node.nodeType===3&&node.textContent.trim())node.textContent=' Fluids';
    for(const cell of fluids.querySelectorAll('.ssFluidInline')){
      if(/oil|quantity|coolant/i.test(cell.querySelector('b')?.textContent||''))parkStandardItem(cell);
    }
  }
  for(const row of sheet.querySelectorAll('.ssOps tr,.ssHealthChecks tr')){
    const label=row.querySelector('td:first-child')?.textContent.trim()||'';
    if(/^(?:interim service$|(?:engine )?oil\b|air filter\b|fuel filter\b|spark plugs?\b|coolant\b|power steering\b|exhaust system\b|drive belts?\b)/i.test(label))parkStandardItem(row);
  }
  const ops=sheet.querySelector('.ssOps');
  if(ops&&!sheet.querySelector('.ssDiagnostic')){
    ops.insertAdjacentHTML('afterend','<div class="ssDiagnostic"><label><b>Diagnostic scan complete?</b> <button type="button" class="ssTickBox" role="checkbox" aria-checked="false" aria-label="Diagnostic scan complete" onclick="toggleServiceCheck(this)"></button></label><b>Scan results</b><div class="ssScanNotes editable" role="textbox" aria-label="Diagnostic scan results" aria-multiline="true" contenteditable="true"></div></div>');
  }
}

function parkStandardItem(item){
  const marker=item.ownerDocument.createElement('template');
  marker.dataset.standardItem=item.outerHTML;
  item.replaceWith(marker);
}
function sizeServicePaper(){
  const paper=document.getElementById('printSheet');
  if(paper)paper.style.setProperty('--service-paper-scale',String(Math.min(1,document.documentElement.clientWidth/(210*96/25.4))));
}
// The booked type drives both the checklist and its presentation. Job notes
// describe work, not the service package: a Full also includes an oil change.
function bookedServiceSheetVariant(job){
  if(!job)return '';
  const types=typeof jobTypeValues==='function'?jobTypeValues(job):
    Array.isArray(job.job_types)&&job.job_types.length?job.job_types:String(job.job_type||'').split(/\s*\|\|\s*/);
  const values=[...types,job.service_type,job.serviceType,job.service_choice,job.serviceChoice];
  const full=values.some(v=>/^(?:full|major)\s+service\b/i.test(String(v||'').trim())||/^full$/i.test(String(v||'').trim()));
  const interim=values.some(v=>/^interim\s+service\b/i.test(String(v||'').trim())||/^(?:interim|(?:engine\s+)?oil\s*(?:&|and)\s*filter\s+change)$/i.test(String(v||'').trim()));
  return full===interim?'':full?'full':'interim';
}
function serviceSheetVariant(job,sheet){
  const choice=sheet?.dataset.sheetChoice;
  if(choice==='ev'||(choice!=='standard'&&((!hasCombustionServiceEvidence(job)&&sheet?.dataset.electricService==='true')||isBatteryElectricService(job))))return 'ev';
  const variant=bookedServiceSheetVariant(job)||sheet?.dataset.serviceVariant;
  return variant==='full'||variant==='interim'?variant:'';
}
function chooseWorkshopServiceSheet(){
  return new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.className='workshopServiceSheetChoice';
    dialog.setAttribute('aria-label','Choose a service sheet');
    dialog.innerHTML='<form method="dialog"><p>This job doesn’t have a Full or Interim Service recorded. Which sheet should open?</p><button value="" autofocus>Cancel</button> <button value="full">Full Service</button> <button value="interim">Interim Service</button></form>';
    dialog.addEventListener('close',()=>{const choice=dialog.returnValue;dialog.remove();resolve(choice==='full'||choice==='interim'?choice:'');},{once:true});
    document.body.appendChild(dialog);
    dialog.showModal();
  });
}
function isServiceReplacementFilter(label){
  return /^(?:(?:engine )?oil (?:&|and) filter change|air filter|pollen filter|cabin (?:air )?filter|fuel filter)$/i.test(label.trim());
}
function restoreFullServiceOperationRows(sheet){
  const table=sheet.querySelector('.ssOps');
  if(!table)return;
  const rows=Array.from(table.querySelectorAll('tr')).filter(row=>row.querySelector('td'));
  const oil=rows.find(row=>/^(?:interim service|(?:engine )?oil (?:&|and) filter change)$/i.test(row.querySelector('td').textContent.trim()));
  if(!oil)return;
  const oilLabel=oil.querySelector('td');
  if(/^interim service$/i.test(oilLabel.textContent.trim()))oilLabel.textContent='Oil & filter change';
  let before=oil;
  for(const label of ['Air filter','Pollen filter','Fuel filter','Spark plugs']){
    const pattern=label==='Pollen filter'?/^(?:pollen filter|cabin (?:air )?filter)$/i:null;
    const existing=rows.find(row=>{const name=row.querySelector('td').textContent.trim();return pattern?pattern.test(name):label.toLowerCase()===name.toLowerCase();});
    if(existing){before=existing;continue;}
    const row=sheet.ownerDocument.createElement('tr');
    row.innerHTML='<td>'+label+'</td><td class="ssDone"><span class="ssCheck" role="checkbox" tabindex="0" onclick="toggleServiceCheck(this)"></span></td>';
    before.after(row);before=row;
  }
}
function mountServiceSheetSelector(controls,sheet,job,onSwitch){
  if(sheet){
    sizeServicePaper();
    window.addEventListener('resize',sizeServicePaper);
  }
  if(!sheet||sheet.dataset.sheetType!=='service')return;
  const doc=sheet.ownerDocument,select=doc.createElement('select');
  select.setAttribute('aria-label','Service sheet type');
  const detected=hasCombustionServiceEvidence(job)||job?.fuel_type||job?.fuelType||job?.registration?isBatteryElectricService(job):!!sheet.dataset.electricService;
  const booked=serviceSheetVariant(job,sheet),title=booked==='full'?'Full Service':booked==='interim'?'Interim Service':'Combustion';
  for(const [value,label] of [['auto','Auto · '+(detected?'EV':title)],['ev','EV sheet'],['standard',title+' sheet']]){
    const option=doc.createElement('option');option.value=value;option.textContent=label;select.appendChild(option);
  }
  select.value=sheet.dataset.sheetChoice||'auto';
  const label=doc.createElement('label');label.textContent='Service sheet ';label.appendChild(select);controls.prepend(label);
  select.onchange=async()=>{
    const choice=select.value;
    const previous=sheet.dataset.sheetChoice||'auto';
    const needsChoice=(choice==='standard'||(choice==='auto'&&!detected))&&!bookedServiceSheetVariant(job)&&!sheet.dataset.serviceVariant;
    const picked=needsChoice?await chooseWorkshopServiceSheet():'';
    if(needsChoice&&!picked){select.value=previous;return;}
    if(picked)sheet.dataset.serviceVariant=picked;
    // A disconnected sheet also cancels any in-flight Haynes rendering.
    const next=sheet.cloneNode(true);sheet.replaceWith(next);sheet=next;
    switchServiceSheet(sheet,job,choice);
    prepareBookedPaperwork(sheet,job);
    sheet.querySelectorAll('[data-optional-tool]').forEach(node=>node.remove());
    onSwitch(sheet);
  };
}
function switchServiceSheet(sheet,job,choice){
  const electric=choice==='ev'||(choice==='auto'&&isBatteryElectricService(job));
  sheet.dataset.sheetChoice=choice;
  if(electric){
    applyElectricServiceSheet(sheet,job);
    for(const [selector,key] of [['.ssCharge','savedCharge'],['.ssDiagnostic','savedScan']]){
      const current=sheet.querySelector(selector);
      if(current&&sheet.dataset[key]){current.outerHTML=sheet.dataset[key];delete sheet.dataset[key];}
    }
    return;
  }
  delete sheet.dataset.electricService;
  const charge=sheet.querySelector('.ssCharge'),diagnostic=sheet.querySelector('.ssDiagnostic');
  if(charge){
    sheet.dataset.savedCharge=charge.outerHTML;
    const cell=charge.closest('.ssPreBody');cell.previousElementSibling.textContent='Oil level (at start)';
    cell.innerHTML=cell.dataset.standardGauge||'';delete cell.dataset.standardGauge;
  }
  if(diagnostic){sheet.dataset.savedScan=diagnostic.outerHTML;diagnostic.remove();}
  for(const marker of sheet.querySelectorAll('template[data-standard-item]'))marker.outerHTML=marker.dataset.standardItem;
  sheet.querySelector('.ssDocumentTitle').textContent='Service Sheet';
  const title=sheet.querySelector('.ssFluidsHorizontal')?.closest('.ssSection')?.querySelector('.ssTitle');
  if(title)for(const node of title.childNodes)if(node.nodeType===3&&node.textContent.trim())node.textContent=' Oil & Fluids';
}


const interimFluidOperations=[
  ['brake',/^brake fluid\b/i,'Brake fluid level checked / topped up'],
  ['coolant',/^coolant\b/i,'Coolant / antifreeze checked / topped up'],
  ['steering',/^power steering\b/i,'Power steering fluid checked / topped up'],
  ['screenwash',/^screenwash\b/i,'Screenwash checked / topped up']
];
function restoreInterimServicePresentation(sheet){
  sheet.classList.remove('ssInterimLayout');
  setSectionHeading(sheet,'.ssMotTable','MOT Advisories');
  for(const marker of sheet.querySelectorAll('template[data-interim-parked]'))marker.outerHTML=marker.dataset.interimParked;
}
function prepareInterimServicePresentation(sheet,operations){
  sheet.classList.add('ssInterimLayout');
  setSectionHeading(sheet,'.ssMotTable','Previous MOT advisories');
  const doc=sheet.ownerDocument;
  const park=item=>{
    const marker=doc.createElement('template');
    marker.dataset.interimParked=item.outerHTML;
    item.replaceWith(marker);
  };
  for(const wash of sheet.querySelectorAll('.ssWashHove'))park(wash);
  if(!operations)return;
  const original=Array.from(operations.querySelectorAll('tr')).filter(row=>row.querySelector('td'));
  const firstLabel=original[0]?.querySelector('td')?.textContent.trim()||'';
  const legacy=/^interim service$/i.test(firstLabel)||original.some(row=>/^(?:air filter|pollen filter|fuel filter)$/i.test(row.querySelector('td').textContent.trim()));
  const operationRows=new Map();
  for(const row of original){
    row.querySelector('.ssDone .ssCheck[aria-checked="true"]')?.classList.add('selected');
    const label=row.querySelector('td');
    const text=label.textContent.trim();
    const fluid=interimFluidOperations.find(([,pattern])=>pattern.test(text));
    if(!fluid){
      if(legacy&&row===original[0])label.textContent='Engine oil and filter change';
      // A legacy generic template showed Full-only checks. Keep any marked
      // completed or specifically recorded operation; omit untouched defaults.
      else if(legacy&&/^(?:air filter|pollen filter|fuel filter|spark plugs|battery condition|tyre pressures(?: set)?|warning lights(?: checked)?)$/i.test(text)&&!row.querySelector('.ssDone .selected,.ssDone [aria-checked="true"],.ssHaynesRequiredCheck[data-manual="true"]'))park(row);
      continue;
    }
    operationRows.set(fluid[0],row);
    if(legacy)label.textContent=fluid[2];
  }
  function record(row,text){
    if(!text)return;
    const cell=row.querySelector('td');
    const existing=cell.querySelector('.ssInterimFluidHistory');
    if(existing?.textContent.includes(text))return;
    const note=existing||doc.createElement('small');
    note.className='ssInterimFluidHistory';
    note.textContent=note.textContent?note.textContent+' · '+text:text;
    if(!existing)cell.appendChild(note);
  }
  for(const cell of sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline')){
    const name=cell.querySelector('b')?.textContent.trim()||'';
    const fluid=interimFluidOperations.find(([,pattern])=>pattern.test(name));
    const row=fluid&&operationRows.get(fluid[0]);
    // Keep the original Service Operations checkbox. The inert template
    // only restores the separate original control if the sheet switches to EV.
    if(!row||fluid[0]==='steering')continue;
    const tick=row.querySelector('.ssDone .ssCheck');
    const checked=el=>!!el&&(el.classList.contains('selected')||el.getAttribute('aria-checked')==='true');
    const top=checked(cell.querySelector('.ssHaynesTopUp:not(.ssHaynesReplaced),.ssTickBox:not(.ssHaynesReplaced)'));
    const replaced=checked(cell.querySelector('.ssHaynesReplaced'));
    if(!cell.hasAttribute('data-interim-migrated')){
      if(tick&&(top||replaced)){tick.classList.add('selected');tick.setAttribute('aria-checked','true');}
      if(replaced)record(row,'Replaced');
      if(top)record(row,'Topped up');
      record(row,cell.querySelector('.ssHaynesPreviousFluid,.ssField')?.textContent.trim());
      cell.setAttribute('data-interim-migrated','');
    }
    park(cell);
  }
}

function setSectionHeading(sheet,selector,heading){
  const title=sheet.querySelector(selector)?.previousElementSibling;
  if(!title?.classList.contains('ssTitle'))return;
  const label=Array.from(title.childNodes).find(node=>node.nodeType===3&&node.textContent.trim());
  if(label)label.textContent=heading;
}

function restoreFullServicePresentation(sheet){
  setSectionHeading(sheet,'.ssRoad','Road Test');
  setSectionHeading(sheet,'.ssTyreMeasure','Tyre Measurements ');
  setSectionHeading(sheet,'.ssMotTable','MOT Advisories');
  const tread=sheet.querySelector('.ssTyreMeasure th:nth-child(2)');
  if(tread)tread.textContent='Tread Depth';
  sheet.querySelector('.ssFullPageFormat')?.remove();
  sheet.classList.remove('ssFullLayout');
  sheet.querySelector('.ssFilterNote')?.remove();
  const steering=sheet.querySelector('.ssPowerSteeringFluid');
  if(steering)parkStandardItem(steering);
  const guide=sheet.querySelector(':scope > .ssGuide'),bottom=sheet.querySelector('.ssBottom');
  if(guide&&bottom)bottom.appendChild(guide);
  const score=sheet.querySelector('.ssFullScore'),top=sheet.querySelector('.ssTopGrid');
  if(score&&top){score.classList.remove('ssFullScore');top.appendChild(score);}

  const valet=sheet.querySelector('.ssWashHove b[data-full-original-label]');
  if(valet){
    valet.textContent=valet.dataset.fullOriginalLabel;
    delete valet.dataset.fullOriginalLabel;
  }
  // Restore the original controls and text in place when switching to EV.
  for(const name of ['.ssFullRoadAnswer','.ssFullRoadOptions','.ssFullRoadRow']){
    for(const node of sheet.querySelectorAll(name))node.replaceWith(...node.childNodes);
  }
}
function prepareFullServicePresentation(sheet){
  setSectionHeading(sheet,'.ssRoad','Final checks');
  setSectionHeading(sheet,'.ssTyreMeasure','Tyres');
  setSectionHeading(sheet,'.ssMotTable','Previous MOT advisories');
  const tread=sheet.querySelector('.ssTyreMeasure th:nth-child(2)');
  if(tread)tread.textContent='Tread depth (mm)';
  sheet.classList.add('ssFullLayout');
  if(!sheet.querySelector('.ssFullPageFormat')){
    const format=sheet.ownerDocument.createElement('style');
    format.className='ssFullPageFormat';
    format.textContent='@page full-service {size:A4 portrait;margin:0!important}';
    sheet.appendChild(format);
  }
  const valet=sheet.querySelector('.ssWashHove b');
  if(valet&&valet.textContent.trim()!=='Mini Valet'){
    valet.dataset.fullOriginalLabel=valet.textContent;
    valet.textContent='Mini Valet';
  }
  const road=sheet.querySelector('.ssRoadMain');
  if(!road||road.querySelector('.ssFullRoadRow'))return;
  const label=Array.from(road.children).find(el=>el.tagName==='B');
  const ticks=Array.from(road.children).filter(el=>el.classList.contains('ssTickBox'));
  if(!label||ticks.length!==2)return;
  const answers=ticks.map(tick=>tick.nextSibling);
  if(!answers.every((node,i)=>node?.nodeType===3&&node.textContent.trim()===(i?'No':'Yes')))return;
  const doc=sheet.ownerDocument,row=doc.createElement('div'),options=doc.createElement('div');
  row.className='ssFullRoadRow';options.className='ssFullRoadOptions';
  road.insertBefore(row,label);
  row.append(label,options);
  ticks.forEach((tick,i)=>{
    const answer=doc.createElement('span');answer.className='ssFullRoadAnswer';
    answer.append(tick,answers[i]);options.appendChild(answer);
  });
}

const fullRoutineOperation=/^(brake fluid|coolant|power steering(?: fluid)?|screenwash|battery condition|tyre pressures)\b/i;
function fullRequiredAppearance(label,work){
  const routine=fullRoutineOperation.exec(label);
  const core=/^(?:interim service|(?:engine )?oil (?:&|and) filter change|air filter|pollen filter|cabin (?:air )?filter)$/i.test(label);
  const item=(routine?.[1]||label).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const notes=String(work||'');
  const requested=notes.split(/[\n;]/).some(line=>new RegExp('^\\s*(?:replace|renew|fit|change)\\s+(?:the\\s+)?'+item+'[.!]?\\s*$','i').test(line))
    || new RegExp('^Optional service item [—–-] '+item+'\\s*\\r?\\nCustomer requests replacement\\.\\s*$','im').test(notes)
    || /^spark plugs$/i.test(label)&&/^Spark plugs: Yes please, change them\.\s*$/im.test(notes);
  return {checked:core||requested,routine:!!routine&&!requested};
}

function renderBookedServiceWork(sheet,variant){
  const grid=sheet.querySelector('.ssPre');
  if(!grid)return;
  let heading=Array.from(grid.querySelectorAll('.ssPreHead')).find(el=>/^work required$/i.test(el.textContent.trim()));
  if(variant!=='full'&&variant!=='interim'){
    if(heading?.nextElementSibling?.classList.contains('ssBookedServiceWork'))heading.parentElement.remove();
    return;
  }
  if(!heading){
    const cell=sheet.ownerDocument.createElement('div');
    cell.innerHTML='<div class="ssPreHead">Work Required</div><div class="ssPreBody"></div>';
    grid.prepend(cell);
    heading=cell.firstElementChild;
  }
  const work=heading.nextElementSibling;
  if(!work?.classList.contains('ssPreBody'))return;
  work.classList.add('ssBookedServiceWork');
  work.classList.toggle('ssFullWorkRequired',variant==='full');
  work.classList.remove('editable');
  work.removeAttribute('contenteditable');
  work.textContent=variant==='full'?'Full Service':'Interim Service';
}
function prepareBookedPaperwork(sheet, job) {
  if (!sheet || sheet.dataset.sheetType !== 'service') return;
  globalThis.consolidateServiceNotes?.(sheet);
  const operations = sheet.querySelector('.ssOps');
  const variant=serviceSheetVariant(job,sheet);
  const full=variant==='full',interim=variant==='interim',standard=variant!=='ev';
  renderBookedServiceWork(sheet,variant);
  if(full){
    if(sheet.classList.contains('ssInterimLayout'))restoreInterimServicePresentation(sheet);
    sheet.classList.remove('interimServicePrint');
    for(const node of sheet.querySelectorAll('.ssInterimNotCompleted'))node.classList.remove('ssInterimNotCompleted');
    restoreFullServiceOperationRows(sheet);
    prepareFullServicePresentation(sheet);
  }else if(sheet.classList.contains('ssFullLayout'))restoreFullServicePresentation(sheet);
  if(interim){
    sheet.classList.add('interimServicePrint');
    prepareInterimServicePresentation(sheet,operations);
    // Keep existing tyre/brake readings in the sheet if a historic template
    // needs converting; they aren't displayed as part of Interim Service.
    for(const node of sheet.querySelectorAll('.ssMeasureGrid,.ssHaynesLowerGrid>.ssRightStack,.ssHaynesLowerGrid>.ssSection:has(>.ssTyreMeasure),.ssGuide,.ssSection:has(>.ssHealth),.ssSection:has(>.ssHealthChecks)')){
      if(!sheet.contains(node))continue;
      const marker=sheet.ownerDocument.createElement('template');
      marker.dataset.interimParked=node.outerHTML;
      node.replaceWith(marker);
    }
  }
  if(full||interim)sheet.dataset.serviceVariant=variant;
  if (!operations) return;
  const rows = Array.from(operations.querySelectorAll('tr'));
  const heading = rows.shift();
  if (heading && !heading.querySelector('.ssHaynesRequiredHead')) {
    heading.children[1]?.insertAdjacentHTML('beforebegin','<th class="ssHaynesRequiredHead">Required</th>');
  }
  for (const row of rows) {
    const label = row.children[0].textContent.trim();
    const optional = /^(fuel filter|spark plugs)$/i.test(label);
    const due = !optional || (new RegExp('(?:replace|renew|fit)\\s+(?:the\\s+)?'+label,'i')).test(job?.work_required || '');
    row.dataset.bookedRequired = String(due);
    if (!row.querySelector('.ssHaynesRequired')) {
      row.children[1]?.insertAdjacentHTML('beforebegin','<td class="ssHaynesRequired"><span class="ssCheck ssHaynesRequiredCheck" role="checkbox"></span></td>');
    }
    const tick = row.querySelector('.ssHaynesRequiredCheck');
    if (!tick) continue;
    const interimCheck=interim&&standard&&!/^(?:engine )?oil (?:and|&) filter change$/i.test(label);
    row.toggleAttribute('data-interim-routine-check',interimCheck);
    const visual=full?fullRequiredAppearance(label,job?.work_required):{checked:due&&!interimCheck,routine:interimCheck};
    if(full){
      row.dataset.fullRequiredBaseline=String(visual.checked);
      row.toggleAttribute('data-full-routine-check',visual.routine);
    }else{
      delete row.dataset.fullRequiredBaseline;
      row.removeAttribute('data-full-routine-check');
    }
    if(visual.routine){
      delete tick.dataset.manual;
      tick.removeAttribute('onclick');tick.onkeydown=null;
      tick.setAttribute('tabindex','-1');tick.setAttribute('aria-disabled','true');
    }else if(tick.getAttribute('aria-disabled')==='true'){
      tick.removeAttribute('aria-disabled');tick.removeAttribute('tabindex');
    }
    if(!visual.routine&&tick.dataset.manual==='true')continue;
    const required=visual.checked&&(!standard||isServiceReplacementFilter(label));
    tick.classList.toggle('selected',required);
    tick.setAttribute('aria-checked',String(required));
    tick.parentElement.dataset.required = String(required);
  }
}

function paperworkMissingCheck(sheet) {
  if (!sheet) return 'required checks';
  const checks = [...sheet.querySelectorAll('.ssRagDot[data-group]')];
  const answered = new Set(checks.filter(dot=>dot.classList.contains('selected')).map(dot=>dot.dataset.group));
  const rows = [...sheet.querySelectorAll('.ssOps tr')].filter(row=>row.dataset.bookedRequired==='true'||row.querySelector('[data-required="true"]'));
  if (!rows.length && !checks.length) return 'required checks';
  if (sheet.dataset.sheetType !== 'service') {
    const inspection = [...sheet.querySelectorAll('.ssInspectionFluids .ssTickBox,.ssRoadChecks .ssTickBox')];
    if (!inspection.length || inspection.some(tick=>!tick.classList.contains('selected'))) return 'inspection checks';
  }
  const unchecked = rows.find(row=>!row.querySelector('.ssDone .selected'));
  if (unchecked) return '“'+unchecked.querySelector('td')?.textContent.trim()+'” in the Completed column';
  if (checks.some(dot=>dot.dataset.group!=='tsp' && !answered.has(dot.dataset.group))) return 'vehicle condition checks';
  const diagnostic = sheet.querySelector('.ssDiagnostic button');
  if (diagnostic && diagnostic.getAttribute('aria-checked')!=='true') return 'diagnostic scan check';
  return '';
}
function paperworkFilled(sheet) {return !paperworkMissingCheck(sheet);}

function paperworkCompletionNotice(message,jobId) {
  const previous=document.querySelector('[data-paperwork-completion-notice]');
  if(!message){previous?.remove();return;}
  const foot=document.querySelector('#jobModal.open .modalFoot');
  const quickAction=foot?null:Array.from(document.querySelectorAll('[data-mobile-status]')).find(button=>button.dataset.mobileStatus===String(jobId||''));
  const quickCard=quickAction?.closest('[data-open-job],[data-job-id]')||quickAction;
  const content=document.getElementById('content');
  if(!foot&&!quickCard&&!content)return;
  const notice=previous||document.createElement('div');
  if(!previous){
    notice.dataset.paperworkCompletionNotice='';
    notice.className='card';
    notice.setAttribute('role','status');
    notice.setAttribute('aria-live','polite');
    notice.style.cssText='margin:6px 12px;padding:8px 12px;border-color:#b87526;color:#683a0c;background:#fff8eb;flex:none';
  }
  if(foot)foot.before(notice);
  else if(quickCard)quickCard.after(notice);
  else content.prepend(notice);
  notice.textContent=message;
}

function inspectionFluidRows(checked=new Set()){
  const labels=['Engine Oil Level / Top Up','Brake Fluid / Top Up','Coolant / Top Up','Power Steering / Top Up','Screenwash / Top Up','Battery Condition Checked'];
  return labels.map(label=>{
    const selected=checked.has(label);
    return '<div class="ssFluidInline"><b>'+label+'</b><span class="ssTickBox'+(selected?' selected':'')+'" role="checkbox" aria-checked="'+selected+'" onclick="toggleServiceCheck(this)"></span></div>';
  }).join('');
}
function upgradeInspectionFluidChecks(wrap){
  if(!wrap||wrap.classList.contains('ssInspectionFluids'))return;
  // Preserve any saved legacy ticks when converting the older checklist layout.
  const checked=new Set(Array.from(wrap.querySelectorAll('.ssFluidInline')).filter(row=>
    row.querySelector('.selected,[aria-checked="true"]')).map(row=>row.querySelector('b')?.textContent.trim()));
  wrap.classList.add('ssInspectionFluids');
  wrap.innerHTML=inspectionFluidRows(checked);
}
async function checkBookedPaperwork(job, status, previous, {currentJobMileageRequired,isSixMonthSafetyCheck,jobTypeValues,paperworkKindForJob,fetchLatestServiceRecordRemote,serviceRecordJobId,paperworkTitle,normaliseCurrentJobMileage,canVerifySharedPaperwork,automatic}) {
  const showNotice=message=>paperworkCompletionNotice(message,job?.id);
  showNotice('');
  const finished = ['work_complete','completed','ready_to_invoice'];
  if (!finished.includes(status) || previous===status || previous==='completed') return true;
  if (!currentJobMileageRequired(job) && !isSixMonthSafetyCheck(job) && !jobTypeValues(job).some(type=>/^(?:ev servicing|electric vehicle servicing)$/i.test(type))) return true;
  const kind = paperworkKindForJob(job);
  const mechanic=globalThis.window?.VECTA_MECHANIC_DEPLOYMENT===true;
  const title=paperworkTitle(kind);
  const onSiteService=(kind==='onsite'||kind==='internal')&&!isSixMonthSafetyCheck?.(job);
  const officeComplete=!automatic&&!mechanic&&status==='completed'&&typeof globalThis.window?.confirm==='function';
  if(officeComplete&&onSiteService&&canVerifySharedPaperwork?.()!==true){
    showNotice('Reconnect to verify the saved paperwork before marking this job complete.');
    return false;
  }
  let record;
  try {
    record = await fetchLatestServiceRecordRemote(job.registration,kind,job.id);
  } catch {
    showNotice('Reconnect to verify the saved paperwork.');
    return false;
  }
  const wrap = document.createElement('div');
  wrap.innerHTML = record?.html || '';
  const sheet = wrap.querySelector('.servicePrint');
  const matching=record&&job.id&&serviceRecordJobId(record)===String(job.id)&&sheet;
  if (!matching) {
    // An office confirmation records work done, not a missing sheet or mechanic signature.
    if(!record&&officeComplete&&onSiteService&&job.id&&job.registration){
      return globalThis.window.confirm('No shared '+title+' sheet was found for this visit. Has the service been carried out? Mark this job complete without mechanic sign-off?');
    }
    showNotice(mechanic?'Open the '+title+' for this job and save the completed checks.':
      'No shared '+title+' was found for this job. Ask the mechanic to save it from the mechanic’s view.');
    return false;
  }
  // The mechanic validated and saved this visit. Do not re-check the answers at completion.
  if(sheet.dataset.mechanicSigned==='true')return true;
  if(officeComplete&&onSiteService){
    return globalThis.window.confirm('The '+title+' sheet is saved. Confirm the service was carried out and mark this job complete without mechanic sign-off?');
  }
  const missing=paperworkMissingCheck(sheet);
  if (missing) {
    showNotice(mechanic?'On the '+title+', complete '+missing+', then save.':
      'On the saved '+title+', check '+missing+' before marking the job complete.');
    return false;
  }
  if(kind==='service'&&!normaliseCurrentJobMileage(sheet.querySelector('.ssMileageEntry')?.textContent)){
    showNotice('Enter the current mileage on the service sheet and save it before marking this job complete.');
    return false;
  }
  // Only the office can explicitly complete a service visit without mechanic sign-off.
  // The shared sheet is left unchanged; this is a decision about the job only.
  if(officeComplete&&kind==='service'){
    return globalThis.window.confirm('The '+title+(onSiteService?' sheet':'')+' is saved but has no mechanic sign-off. Mark this job complete anyway?');
  }
  showNotice(mechanic?'Save the completed '+title+' from this view before marking the job complete.':
    'The '+title+' is filled in, but there is no mechanic sign-off. Ask the mechanic to open and save it from the mechanic’s view.');
  return false;
}

function vectaServicePricingAdvisorMarkup(ev,quote,hasService,cc,esc){if(ev)return '<div id="servicePricingAdvisor" hidden></div>';if(!hasService)return '<div class="servicePricingPanel" id="servicePricingAdvisor" style="display:none"></div>';if(!cc)return '<div class="servicePricingPanel" id="servicePricingAdvisor"><strong>Service price estimator</strong><div class="servicePricingMeta"><span class="servicePricingPill">Engine size waiting for registration lookup</span></div><div class="servicePricingNote">Once DVSA returns the engine size, Workshop Pro will select the correct service pricing band.</div></div>';if(!quote)return '<div class="servicePricingPanel" id="servicePricingAdvisor"><strong>Service price estimator</strong><div class="servicePricingNote">No pricing rule matched this vehicle.</div></div>';return '<div class="servicePricingPanel" id="servicePricingAdvisor"><div class="servicePricingActions"><div><strong>'+esc(quote.service_label)+' estimate</strong><div class="servicePricingMeta"><span class="servicePricingPill">'+esc(String(quote.engine_cc))+'cc / '+quote.engine_litres.toFixed(1)+'L</span><span class="servicePricingPill">'+esc(quote.band.label)+'</span></div></div><div class="servicePricingPrice">'+(quote.price==null?'Price individually':'£'+quote.price.toFixed(2))+'</div></div>'+(quote.price==null?'':'<button type="button" class="btn dark" id="applyServicePricingEstimate">Use this service price</button>')+'<div class="servicePricingNote">'+(quote.price==null?'Vehicle is over 3.0L. Check oil quantity, specification and filters before quoting.':'Uses your saved Vecta pricing band. Oil capacity/specification can be added later without changing this calculator.')+'</div></div>'}
