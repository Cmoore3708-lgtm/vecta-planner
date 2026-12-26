(function(root){
 'use strict';
 const key='vecta_job_mot_advisories_v1',recentLookupMs=2000;
 const plate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 let cached={};
 try{
  const stored=JSON.parse(localStorage.getItem(key)||'{}');
  if(stored&&typeof stored==='object'&&!Array.isArray(stored)){
   cached=Object.fromEntries(Object.entries(stored).filter(([,v])=>v&&Number.isFinite(v.checked)&&Array.isArray(v.lines)));
  }
 }catch{}
 let active;
 function array(value){
  if(Array.isArray(value))return value;
  if(typeof value!=='string'||!value.trim())return [];
  try{const parsed=JSON.parse(value);return Array.isArray(parsed)?parsed:[]}
  catch{return value.split(/\n+/).filter(Boolean)}
 }
 function odometer(value,unit,resultType){
  if(resultType&&String(resultType).toUpperCase()!=='READ')return null;
  const digits=String(value??'').trim().replace(/,/g,'');
  if(!/^\d+$/.test(digits)||!Number.isSafeInteger(Number(digits)))return null;
  const suffix={MI:' mi',KM:' km'}[String(unit||'').toUpperCase()]||'';
  return Number(digits).toLocaleString('en-GB')+suffix;
 }
 function snapshot(record){
  const tests=array(record.motTests??record.dvsa_mot_tests);
  const latest=tests.filter(t=>t&&typeof t==='object').sort((a,b)=>String(b.completedDate||'').localeCompare(String(a.completedDate||'')))[0];
  const checked=Date.parse(record.fetchedAt||record.dvsa_last_checked||'')||0;
  if(latest){
   const defects=latest.defects??latest.rfrAndComments;
   const mileage=odometer(latest.odometerValue??record.latestMileage,latest.odometerUnit??record.latestMileageUnit,latest.odometerResultType);
   const lines=Array.isArray(defects)?defects.filter(x=>String(x?.type||'').toUpperCase()==='ADVISORY').map(x=>String(x.text||'').trim()).filter(Boolean):array(record.advisories??record.mot_advisories);
   // Bookings show advisory and minor items together. Retain their complete
   // comparison set, but continue showing only latest-test advisories here.
   const choiceLines=Array.isArray(defects)?defects.filter(x=>['ADVISORY','MINOR'].includes(String(x?.type||'').toUpperCase())).map(x=>String(x.text||'').trim()).filter(Boolean):null;
   return {checked,date:String(latest.completedDate||'').slice(0,10).replace(/\./g,'-'),mileage,lines,choiceLines,choiceIdentityUnconfirmed:!!record.lookupPartial,advisoriesUnknown:!Array.isArray(defects)&&!lines.length};
  }
  const notes=array(record.advisories??record.mot_advisories).map(x=>String(x||'').trim()).filter(Boolean);
  if(notes.length)return {checked,date:'',lines:notes};
  if((Array.isArray(record.motTests)&&!record.motTests.length)||record.mot_status==='No MOT history')return {checked,none:true,mileage:null,lines:[]};
  return null;
 }
 function accept(reg,data){
  reg=plate(reg);
  if(!reg||!data||data.registration&&plate(data.registration)!==reg)return;
  const info=snapshot(data);
  if(!info)return;
  cached[reg]={...info,checked:info.checked||Date.now(),choiceIdentityUnconfirmed:!data.registration||!!data.lookupPartial};
  cached=Object.fromEntries(Object.entries(cached).sort((a,b)=>b[1].checked-a[1].checked).slice(0,150));
  try{localStorage.setItem(key,JSON.stringify(cached))}catch{}
  if(active?.matches(reg))active.draw(cached[reg]);
 }
 function customerAdvisoryChoice(job,reg,info,requests){
  const rules=root.VectaBookingRules;
  if(!rules||!info?.lines?.length||info.advisoriesUnknown||info.choiceIdentityUnconfirmed)return '';
  // The original request ID/job ID is authoritative; do not use a fuzzy
  // customer/registration match, and never carry an answer to an edited plate.
  const link=rules.requestIdFromJob(job),jobId=String(job?.id||'');
  const linked=(Array.isArray(requests)?requests:[]).filter(r=>(link&&String(r?.id||'')===link)||(jobId&&String(r?.job_id||'')===jobId));
  if(linked.length>1)return '';
  const request=linked[0];
  if(request&&(plate(request.registration)!==reg||(link&&String(request.id)!==link)||(jobId&&request.job_id&&String(request.job_id)!==jobId)))return '';
  const saved=rules.bookingPreferences(job),original=rules.bookingPreferences(request);
  // An older cache containing only visible advisory lines is not evidence
  // of the entire list the customer was shown (including minor findings).
  if(!Array.isArray(info.choiceLines))return '';
  const complete=info.choiceLines;
  const stored=[saved,original].filter(p=>p&&Object.hasOwn(p,'mot_advisory_choice'));
  if(stored.length){
   const answers=stored.map(p=>rules.matchingMotAdvisoryChoice(p.mot_advisory_choice,reg,info.date,complete));
   return answers[0]&&answers.every(answer=>answer===answers[0])?answers[0]:'';
  }
  // A legacy affirmative was generated into the original website request.
  // An editable job description, or a missing answer, is not proof of choice.
  if(!request)return '';
  const created=typeof request.created_at==='string'&&/^\d{4}-\d{2}-\d{2}T/.test(request.created_at)&&realTaxDate(request.created_at.slice(0,10))?Date.parse(request.created_at):NaN;
  const latestDate=realTaxDate(info.date);
  // A new MOT can repeat the same words. Old bookings did not capture the
  // MOT timestamp, so require an earlier confirmed calendar day; same-day
  // chronology is unknown, not proof a customer chose these new findings.
  if(!latestDate||!Number.isFinite(created)||latestDate>=new Date(created).toISOString().slice(0,10))return '';
  const prefix='MOT Advisories, customer would like these done: ';
  const clean=value=>String(value||'').trim().replace(/\s+/g,' ');
  const blocks=String(request.work_required||'').split(/\r?\n[ \t]*\r?\n/).map(clean).filter(value=>value.startsWith(prefix));
  return blocks.length===1&&blocks[0]===prefix+complete.map(clean).join('; ')?'yes':'';
 }
 function mount(modal,job,{fetchVehicle,localRecords,onVehicle,websiteRequests=()=>root.app?.websiteRequests||[]}){
  active?.dispose();
  const panel=modal.querySelector('.jobMotAdvisories'),regField=modal.querySelector('#job_registration'),noVehicle=modal.querySelector('#job_no_vehicle');
  if(!panel||!regField)return;
  const body=panel.querySelector('[data-mot-history-body]'),heading=panel.querySelector('h3');
  // Keep the legacy job mileage for the save path. Only DVSA history belongs in the visible box.
  const storedMileage=modal.querySelector('#job_mileage');
  let motMileage=modal.querySelector('#job_last_mot_mileage');
  if(storedMileage&&!motMileage){
   motMileage=document.createElement('input');
   motMileage.id='job_last_mot_mileage';
   motMileage.type='text';
   motMileage.readOnly=true;
   motMileage.setAttribute('aria-label','Last MOT mileage');
   storedMileage.type='hidden';
   storedMileage.before(motMileage);
   storedMileage.closest('.field')?.querySelector('label')?.setAttribute('for',motMileage.id);
  }
  let timer,lastRegistration=plate(job.registration);
  const siteOnly=reg=>root.VectaFleetImages?.siteOnly?.(reg);
  const matches=reg=>panel.isConnected&&!noVehicle?.checked&&!siteOnly(reg)&&plate(regField.value)===reg;
  function draw(info,status=''){
   const requestList=typeof websiteRequests==='function'?websiteRequests():websiteRequests;
   const choice=customerAdvisoryChoice(job,plate(regField.value),info,requestList);
   const title=choice==='yes'?'Customer would like these done':choice==='no'?'Customer does not want these done':'Previous MOT advisories';
   panel.dataset.advisoryChoice=choice||'unknown';
   if(heading)heading.textContent=title;
   panel.setAttribute('aria-label',title);
   if(motMileage){
    motMileage.value=info?.mileage||'';
    motMileage.placeholder=info&&Object.hasOwn(info,'mileage')?'No reading':/^(Checking|Updating)/.test(status)?'Checking…':'Unavailable';
   }
   body.replaceChildren();
   const add=(tag,text,parent=body)=>{const el=document.createElement(tag);el.textContent=text;parent.appendChild(el);return el};
   if(info){
    if(info.date){const [year,month,date]=info.date.split('-');add('small','MOT on '+[date,month,year].join('/'))}
    if(info.lines.length){
     const ul=add('ul','');info.lines.forEach(text=>add('li',text,ul));
     add('p',choice==='yes'?'Check first; confirm any additional repairs.':choice==='no'?'Check and advise if repairs are needed.':'Customer choice not confirmed for these advisories. Check and advise if repairs are needed.');
    }
    else add('p',info.none?'No MOT test history recorded.':info.advisoriesUnknown?'Advisory details unavailable.':'No advisories recorded on the last MOT.');
   }
   if(status)add('p',status);
  }
  function refresh(delay=0){
   clearTimeout(timer);
   const reg=plate(regField.value);
   if(reg!==lastRegistration){
    lastRegistration=reg;
    for(const field of ['mot_due','mot_status','mot_advisories','dvsa_mot_tests','dvsa_last_checked']){
     const input=modal.querySelector('#job_'+field);
     if(input)input.value=['mot_advisories','dvsa_mot_tests'].includes(field)?'[]':'';
    }
   }
   panel.hidden=!!noVehicle?.checked||!reg||!!siteOnly(reg)||job.card_type==='mini_task';
   if(panel.hidden){panel.dataset.advisoryChoice='unknown';if(heading)heading.textContent='Previous MOT advisories';panel.setAttribute('aria-label','Previous MOT advisories');body.replaceChildren();if(motMileage){motMileage.value='';motMileage.placeholder='';}return}
   const records=[job,...(localRecords||[]).filter(v=>v!==job&&plate(v.registration)===reg)];
   const snapshots=[cached[reg],...records.filter(v=>plate(v.registration)===reg).map(snapshot)].filter(Boolean).sort((a,b)=>b.checked-a.checked);
   const newest=snapshots[0];
   const saved=newest&&!Object.hasOwn(newest,'mileage')&&newest.date
    ? snapshots.find(info=>info.date===newest.date&&Object.hasOwn(info,'mileage'))||newest : newest;
   if(reg.length<2||reg.length>8){draw(null,'Enter a valid registration to check MOT history.');return}
   if(!navigator.onLine){draw(saved,saved?'Showing saved MOT history while offline.':'MOT history is unavailable while offline.');return}
   if(saved&&Object.hasOwn(saved,'mileage')&&saved.checked>Date.now()-recentLookupMs){draw(saved);return}
   draw(saved,saved?'Updating MOT history…':'Checking MOT history…');
   timer=setTimeout(async()=>{
    if(!matches(reg))return;
    try{
     const data=await fetchVehicle(reg);
     if(matches(reg)&&plate(data?.registration)===reg)onVehicle?.(data);
     if(!snapshot(data)||data.registration&&plate(data.registration)!==reg)throw Error('No matching MOT result');
     accept(reg,data);
    }catch(error){
     if(!matches(reg))return;
     if(error.status===404&&!saved)draw(null,'DVSA has no vehicle record for this registration.');
     else draw(saved,saved?'Showing saved MOT history. DVSA is unavailable.':'MOT history is currently unavailable.');
    }
   },delay);
  }
  const reconnect=()=>{if(panel.isConnected)refresh()};
  root.addEventListener('online',reconnect);
  active={matches,draw,dispose(){clearTimeout(timer);root.removeEventListener('online',reconnect)}};
  regField.addEventListener('input',()=>refresh(650));
  regField.addEventListener('change',()=>refresh(80));
  noVehicle?.addEventListener('change',()=>refresh());
  refresh();
 }
 const realTaxDate=value=>{
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return '';
  const d=new Date(value+'T12:00:00Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value?value:'';
 };
 // The service sheet already requests the combined DVSA/DVLA data. Use that
 // same request after the preview opens, without changing the job or vehicle.
 async function paperworkTax(jobId,registration,lookup,savedDate){
  const reg=plate(registration),sheet=document.querySelector('#printSheet .servicePrint[data-sheet-type="service"]');
  if(!jobId||reg.length<2||reg.length>8||!sheet)return false;
  const control=sheet.querySelector('[data-due-field="tax"]'),input=control?.previousElementSibling;
  if(!input?.classList.contains('ssDueDateDisplay'))return false;
  const matches=()=>sheet.isConnected&&document.querySelector('#printSheet .servicePrint')===sheet&&
   sheet.dataset.jobId===String(jobId)&&plate(sheet.querySelector('.ssPlateReg')?.textContent)===reg&&
   sheet.contains(control)&&control.previousElementSibling===input;
  let edited=false;
  const startedEditing=()=>{edited=true;};
  const blank=()=>!input.value.trim()&&!control.value.trim();
  if(!matches()||!blank())return false;
  input.addEventListener('input',startedEditing);
  input.addEventListener('change',startedEditing);
  try{
   const data=await lookup;
   if(!matches()||edited||!blank()||plate(data?.registration)!==reg||data?.lookupPartial||
    data?.taxLookupStatus!=='available'||String(data?.taxStatus||'').toLowerCase()!=='taxed')return false;
   const date=realTaxDate(savedDate?.())||realTaxDate(data.taxDueDate);
   if(!date)return false;
   const [y,m,d]=date.split('-'),display=[d,m,y].join('/');
   input.value=display;input.setAttribute('value',display);
   control.value=date;control.setAttribute('value',date);
   return true;
  }catch{return false;}
  finally{
   input.removeEventListener('input',startedEditing);
   input.removeEventListener('change',startedEditing);
  }
 }
 // Both service sheets use the same history request as the tax date. A
 // due date by itself, or a test without findings data, proves nothing.
 const paperworkMotStates=new WeakMap();
 const motRows=table=>Array.from(table.querySelectorAll('tr')).filter(r=>r.querySelector('td'));
 function bindPaperworkMot(sheet){
  if(!sheet?.matches('.ssFullLayout,.ssInterimLayout')||sheet.dataset.electricService==='true')return null;
  const table=sheet.querySelector('.ssMotTable');
  if(!table)return null;
  if(paperworkMotStates.has(table))return paperworkMotStates.get(table);
  const state={table,touched:false,refresh(){
   const cells=motRows(table).map(row=>row.querySelector('td'));
   const first=cells[0],empty=!!first&&cells.every(cell=>!cell.textContent.trim());
   if(first)first.dataset.motEmptyLabel=realTaxDate(table.dataset.motVerifiedEmpty)?
    'No previous MOT advisories':'Previous MOT advisories not confirmed';
   table.classList.toggle('ssNoAdvisories',empty);
  }};
  for(const type of ['input','change'])table.addEventListener(type,()=>{
   state.touched=true;
   delete table.dataset.motVerifiedEmpty;
   state.refresh();
  });
  table.addEventListener('click',event=>{if(event.target.closest?.('.ssCheck'))state.touched=true;});
  paperworkMotStates.set(table,state);
  state.refresh();
  return state;
 }
 function verifiedPaperworkFindings(tests,serviceDate){
  if(!Array.isArray(tests)||!realTaxDate(serviceDate))return null;
  const latest=tests.map(test=>({test,date:realTaxDate(String(test?.completedDate||'').slice(0,10).replaceAll('.','-'))}))
   .filter(item=>item.date&&item.date<=serviceDate)
   .sort((a,b)=>b.date.localeCompare(a.date)||String(b.test.completedDate).localeCompare(String(a.test.completedDate)))[0];
  if(!latest)return null;
  const defects=latest.test.defects??latest.test.rfrAndComments;
  if(!Array.isArray(defects))return null;
  const lines=[...new Set(defects.filter(item=>['ADVISORY','MINOR'].includes(String(item?.type||'').toUpperCase()))
   .map(item=>String(item?.text||'').trim()).filter(Boolean))];
  if(!lines.length&&defects.length)return null;
  return {date:latest.date,lines};
 }
 async function paperworkMot(job,registration,lookup){
  const reg=plate(registration),sheet=document.querySelector('#printSheet .servicePrint[data-sheet-type="service"]');
  if(!job?.id||reg.length<2||reg.length>8)return false;
  const state=bindPaperworkMot(sheet);
  if(!state)return false;
  const {table}=state;
  const locked=()=>sheet.dataset.saving==='true'||
   job.archived||job.completed_at||/^(complete[d]?|invoiced|cancelled|deleted)$/i.test(job.status||'')||
   String(job.booking_source||'').includes('Contractor spreadsheet import');
  const matches=()=>sheet.isConnected&&document.querySelector('#printSheet .servicePrint')===sheet&&
   sheet.dataset.jobId===String(job.id)&&plate(sheet.querySelector('.ssPlateReg')?.textContent)===reg&&sheet.contains(table);
  const blank=()=>!state.touched&&!table.querySelector('.ssCheck.selected,.ssCheck[aria-checked="true"]')&&
   motRows(table).every(row=>!row.querySelector('td').textContent.trim());
  if(!matches()||!blank()||locked())return false;
  let data;
  try{data=await lookup;}catch{/* Valid saved history may still be available offline. */}
  if(!matches()||!blank()||locked())return false;
  const live=plate(data?.registration)===reg&&!data.lookupPartial&&Array.isArray(data.motTests);
  const tests=live?data.motTests:plate(job.registration)===reg?job.dvsa_mot_tests:null;
  const findings=verifiedPaperworkFindings(tests,sheet.dataset.serviceDate);
  if(!findings)return false;
  const rows=motRows(table);
  if(!rows.length)return false;
  // An active job can already have a signed service sheet. Show official
  // history on its preview/print without writing it into the signed snapshot.
  if(sheet.hasAttribute('data-mechanic-signed')){
   const first=rows[0].querySelector('td'),doc=first.ownerDocument,preview=doc.createElement('span');
   preview.dataset.optionalTool='mot-history-preview';
   preview.setAttribute('contenteditable','false');
   const lines=findings.lines.length?findings.lines:['No previous MOT advisories'];
   for(const [i,line] of lines.entries()){
    if(i)preview.appendChild(doc.createElement('br'));
    preview.appendChild(doc.createTextNode(line));
   }
   first.appendChild(preview);
   state.refresh();
   return true;
  }
  for(const [i,line] of findings.lines.entries()){
   let row=rows[i];
   if(!row){row=rows[0].cloneNode(true);rows[0].parentElement.appendChild(row);}
   row.querySelector('td').textContent=line;
  }
  if(findings.lines.length)delete table.dataset.motVerifiedEmpty;
  else table.dataset.motVerifiedEmpty=findings.date;
  state.refresh();
  return true;
 }
 function paperwork(job,registration,lookup,savedDate){
  return Promise.all([paperworkTax(job.id,registration,lookup,savedDate),paperworkMot(job,registration,lookup)]);
 }
 root.VectaJobMotAdvisories={mount,accept,paperworkTax,bindPaperworkMot,paperworkMot,paperwork};
})(window);
