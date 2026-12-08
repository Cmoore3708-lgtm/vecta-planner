function isBatteryElectricService(job){
  const reg=String(job?.registration||'').replace(/\s/g,'').toUpperCase();
  const vehicle=reg&&typeof app!=='undefined'&&(app.vehicles||[]).find(v=>String(v.registration||'').replace(/\s/g,'').toUpperCase()===reg);
  const fuel=[job?.fuel_type,job?.fuelType,vehicle?.fuel_type,vehicle?.fuelType].map(v=>String(v||'').trim()).find(v=>v&&!/^(?:unknown|n\/a|other)$/i.test(v));
  if(fuel)return /^(electric(?:ity)?|pure electric|fully electric|battery[- ]electric(?: vehicle)?|electric vehicle|bev|ev)$/i.test(fuel);
  return /\b(?:EV|electric vehicle|battery electric)\s+servic(?:e|ing)\b/i.test([job?.job_type,job?.service_type,job?.work_required].join(' '));
}
function updateServiceBattery(input){
  input.setAttribute('value',input.value);
  const battery=input.closest('.ssCharge');
  battery.querySelector('i').style.width=input.value+'%';
  battery.querySelector('output').textContent=input.value+'%';
}
function applyElectricServiceSheet(sheet,job){
  if(!sheet||sheet.dataset.sheetType!=='service'||!(sheet.dataset.sheetChoice==='ev'||(sheet.dataset.sheetChoice!=='standard'&&(sheet.dataset.electricService||isBatteryElectricService(job)))))return;
  restoreInterimServicePresentation(sheet);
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
function mountServiceSheetSelector(controls,sheet,job){
  if(sheet){
    sizeServicePaper();
    window.addEventListener('resize',sizeServicePaper);
  }
  if(!sheet||sheet.dataset.sheetType!=='service')return;
  const doc=sheet.ownerDocument,select=doc.createElement('select');
  select.setAttribute('aria-label','Service sheet type');
  const detected=job?.fuel_type||job?.fuelType||job?.registration?isBatteryElectricService(job):!!sheet.dataset.electricService;
  for(const [value,label] of [['auto','Auto · '+(detected?'EV':'Standard')],['ev','EV sheet'],['standard','Standard sheet']]){
    const option=doc.createElement('option');option.value=value;option.textContent=label;select.appendChild(option);
  }
  select.value=sheet.dataset.sheetChoice||'auto';
  const label=doc.createElement('label');label.textContent='Service sheet ';label.appendChild(select);controls.prepend(label);
  select.onchange=()=>{
    // A disconnected sheet also cancels any in-flight Haynes rendering.
    const next=sheet.cloneNode(true);sheet.replaceWith(next);sheet=next;
    switchServiceSheet(sheet,job,select.value);
    prepareBookedPaperwork(sheet,job);
    sheet.querySelectorAll('[data-optional-tool]').forEach(node=>node.remove());
    updateServiceHealthScore();watchServiceSheetDraft();persistServiceSheetDraft();
    if(window.initHaynesServiceSheet)window.initHaynesServiceSheet(sheet,activeServiceRegistration,activeServiceKind);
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
  for(const marker of sheet.querySelectorAll('template[data-interim-parked]'))marker.outerHTML=marker.dataset.interimParked;
}
function prepareInterimServicePresentation(sheet,operations){
  sheet.classList.add('ssInterimLayout');
  const doc=sheet.ownerDocument;
  const park=item=>{
    const marker=doc.createElement('template');
    marker.dataset.interimParked=item.outerHTML;
    item.replaceWith(marker);
  };
  for(const wash of sheet.querySelectorAll('.ssWashHove'))park(wash);
  if(!operations)return;
  const original=Array.from(operations.querySelectorAll('tr')).filter(row=>row.querySelector('td'));
  const legacy=/^interim service$/i.test(original[0]?.querySelector('td')?.textContent.trim()||'');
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
      else if(legacy&&/^(?:air filter|pollen filter|fuel filter|spark plugs|battery condition|tyre pressures(?: set)?|warning lights(?: checked)?)$/i.test(text)&&!row.querySelector('.ssDone .selected,.ssDone [aria-checked="true"]'))park(row);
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

function prepareBookedPaperwork(sheet, job) {
  if (!sheet || sheet.dataset.sheetType !== 'service') return;
  const operations = sheet.querySelector('.ssOps');
  const types=[job?.job_type,job?.service_type,job?.serviceType].filter(Boolean).join(' ');
  const interim = !/\b(?:full|major) service\b/i.test(types)&&(sheet.classList.contains('interimServicePrint')||/\b(?:interim service|oil\s*(?:&|and)\s*filter change)\b/i.test(types));
  if (interim) {
    if(sheet.dataset.electricService!=='true'&&sheet.dataset.sheetChoice!=='ev'&&!isBatteryElectricService(job)){
      sheet.classList.add('interimServicePrint');
      prepareInterimServicePresentation(sheet,operations);
    }
    for (const section of sheet.querySelectorAll('.ssInterimNotCompleted,.ssMeasureGrid,.ssGuide')) section.remove();
    sheet.querySelector('.ssHealth')?.closest('.ssSection')?.remove();
  }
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
    tick.classList.toggle('selected',due);
    tick.setAttribute('aria-checked',String(due));
    tick.parentElement.dataset.required = String(due);
  }
}

function paperworkFilled(sheet) {
  if (!sheet) return false;
  const checks = [...sheet.querySelectorAll('.ssRagDot[data-group]')];
  const answered = new Set(checks.filter(dot=>dot.classList.contains('selected')).map(dot=>dot.dataset.group));
  const rows = [...sheet.querySelectorAll('.ssOps tr')].filter(row=>row.dataset.bookedRequired==='true'||row.querySelector('[data-required="true"]'));
  if (!rows.length && !checks.length) return false;
  if (sheet.dataset.sheetType !== 'service') {
    const inspection = [...sheet.querySelectorAll('.ssInspectionFluids .ssTickBox,.ssRoadChecks .ssTickBox')];
    if (!inspection.length || inspection.some(tick=>!tick.classList.contains('selected'))) return false;
  }
  if (rows.some(row=>!row.querySelector('.ssDone .selected'))) return false;
  if (checks.some(dot=>dot.dataset.group!=='tsp' && !answered.has(dot.dataset.group))) return false;
  const diagnostic = sheet.querySelector('.ssDiagnostic button');
  if (diagnostic && diagnostic.getAttribute('aria-checked')!=='true') return false;
  const stamp = sheet.querySelector('.ssRoadChecks div .ssTickBox');
  return sheet.dataset.sheetType!=='service' || !!stamp?.classList.contains('selected');
}

async function checkBookedPaperwork(job, status, previous, {currentJobMileageRequired,isSixMonthSafetyCheck,jobTypeValues,paperworkKindForJob,fetchLatestServiceRecordRemote,serviceRecordJobId,paperworkTitle}) {
  const finished = ['work_complete','completed','ready_to_invoice'];
  if (!finished.includes(status) || previous===status || previous==='completed') return true;
  if (!currentJobMileageRequired(job) && !isSixMonthSafetyCheck(job) && !jobTypeValues(job).some(type=>/^(?:ev servicing|electric vehicle servicing)$/i.test(type))) return true;
  const kind = paperworkKindForJob(job);
  let record;
  try {
    record = await fetchLatestServiceRecordRemote(job.registration,kind,job.id);
  } catch {
    alert('Reconnect to verify the mechanic’s saved paperwork.');
    return false;
  }
  const wrap = document.createElement('div');
  wrap.innerHTML = record?.html || '';
  const sheet = wrap.querySelector('.servicePrint');
  if (record && job.id && serviceRecordJobId(record)===String(job.id) && sheet?.dataset.mechanicSigned==='true' && paperworkFilled(sheet)) return true;
  alert('The mechanic must finish and save the '+paperworkTitle(kind)+' for this job before marking it complete.');
  return false;
}
