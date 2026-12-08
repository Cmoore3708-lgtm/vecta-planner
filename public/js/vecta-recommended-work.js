export const recommendationLabels={
 'brake-fluid':'Brake fluid','fuel-filter':'Diesel fuel filter','spark-plugs':'Spark plugs','timing-belt':'Timing belt',
 'cabin-filter':'Pollen filter','air-filter':'Air filter','coolant':'Coolant','gearbox-fluid':'Gearbox fluid and filter',
 'auxiliary-belt':'Auxiliary drive belt',tyres:'Tyres','brake-pads':'Brake pads','brake-discs':'Brake discs',wipers:'Wipers',battery:'Battery'
};
const order=Object.keys(recommendationLabels);
const priority={'approved':0,'completed':1,'checked':2,'draft':3,'awaiting':4,'suggested':5,'deferred':6,'declined':7};
const normal=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const miles=value=>Number(value).toLocaleString('en-GB')+' miles';
const knownMileage=n=>Number.isSafeInteger(n)&&n>0&&n<=2000000;
const formatDate=date=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(date);
export function bundledRecommendation(job,key){
 // Full Service includes these standard filters. Do not quote them again.
 return /\bfull service\b/i.test([job?.job_type,...(Array.isArray(job?.job_types)?job.job_types:[])].join(' '))&&['air-filter','cabin-filter'].includes(key);
}
function nextDate(last,months){
 const date=new Date(last||'');if(!Number.isFinite(date.getTime())||!Number.isSafeInteger(months)||months<1||months>1200)return null;
 const day=date.getUTCDate();
 date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
 const end=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();
 date.setUTCDate(Math.min(day,end));
 return date;
}
function evidenceSummary(answer,last,mileage,now){
 if(!answer?.evidence||!(answer.dueMileage||answer.intervalMileage||answer.dueMonths))return null;
 const interval=answer.intervalMileage,months=answer.intervalMonths||((interval&&answer.dueMonths)||0);
 const ageTerms=months&&answer.firstDueMonths&&answer.firstDueMonths!==months?'first at '+answer.firstDueMonths+' months, then every '+months+' months':months?'every '+months+' months':answer.dueMonths?'at '+answer.dueMonths+' months':'';
 const terms=[interval?'every '+miles(interval):answer.dueMileage?'at '+miles(answer.dueMileage):'',ageTerms].filter(Boolean).join(answer.both?' and ':' or ');
 const reason='Haynes: '+terms+'.';
 const date=last?.date&&new Date(last.date);
 const validHistory=date&&Number.isFinite(date.getTime())&&date<=now&&knownMileage(last.mileage)&&last.mileage<=mileage;
 if(!validHistory){
  return answer.status==='no'?null:{hint:'Check history',reason:reason+' Last change not confirmed.'};
 }
 // A completed entry is evidence of an actual replacement. Only a
 // manufacturer-stated recurring limit can safely restart from that event.
 const nextMiles=Number.isSafeInteger(interval)&&interval>0?last.mileage+interval:null;
 const dateDue=nextDate(last.date,months);
 if(!nextMiles&&!dateDue)return null; // A one-off first change is already recorded.
 const dueAt=[nextMiles?miles(nextMiles):'',dateDue?formatDate(dateDue):''].filter(Boolean).join(answer.both?' and ':' or ');
 const shown=reason+' Last changed '+formatDate(date)+' at '+miles(last.mileage)+'. Next: '+dueAt+'.';
 const odometerDue=!!nextMiles&&mileage>=nextMiles,calendarDue=!!dateDue&&now>=dateDue;
 return (answer.both?odometerDue&&calendarDue:odometerDue||calendarDue)?{hint:'Due by schedule',reason:shown}:null;
}
export function recommendationItems({job,mileage,data,saved,decide,now=new Date()}){
 const out=new Map();
 for(const item of Array.isArray(saved?.items)?saved.items:[]){
  if(!Object.hasOwn(recommendationLabels,item?.key)||!Object.hasOwn(priority,item.state)||item.state==='suggested')continue;
  out.set(item.key,{...item,label:recommendationLabels[item.key]});
 }
 if(typeof decide==='function'&&knownMileage(mileage)&&data?.source==='HaynesPro'&&data.mileage===mileage&&normal(data?.vehicle?.registration)===normal(job?.registration)&&normal(job?.registration)){
  const fuel=String(job?.fuel_type||'').toLowerCase();
  const diesel=/\bdiesel\b/.test(fuel),petrol=/\bpetrol\b/.test(fuel);
  const keys=['brake-fluid','timing-belt','cabin-filter','air-filter','coolant','auxiliary-belt'];
  if(diesel!==petrol)keys.push(diesel?'fuel-filter':'spark-plugs');
  for(const key of keys){
   // The booking already records the customer's answer. Do not suggest
   // quoting the same brake-fluid change again.
   if(key==='brake-fluid'&&/^Brake fluid — (?:Replace as requested|Test moisture; replace only if above|Customer declined replacement)/m.test(String(job?.work_required||'')))continue;
   if(out.has(key)||bundledRecommendation(job,key))continue;
   const summary=evidenceSummary(decide(data,key,mileage),saved?.history?.[key],mileage,now);
   if(summary)out.set(key,{key,label:recommendationLabels[key],state:'suggested',...summary});
  }
 }
 const itemOrder=item=>item.state==='suggested'?(item.hint==='Due by schedule'?4.1:5):priority[item.state];
 return [...out.values()].sort((a,b)=>itemOrder(a)-itemOrder(b)||order.indexOf(a.key)-order.indexOf(b.key));
}

const endpoint=(jobId,reg)=>'/api/availability?'+new URLSearchParams({workshopRecommendations:'1',job:String(jobId),reg});
export async function getRecommendedWork(jobId,reg,changes){
 const options={credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(8000)};
 if(changes)Object.assign(options,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(changes)});
 const response=await fetch(endpoint(jobId,reg),options),payload=await response.json();
 if(!response.ok||payload.status!=='OK')throw Object.assign(Error(payload.error||'Workshop recommendations are unavailable.'),{status:response.status});
 return payload;
}
const contracted=job=>[job?.customer_group,job?.fleet_group,job?.customer_account,job?.booking_source].some(value=>/^(?:nmuk(?:\b|_)|nissan (?:internal|pool)|fleet_eom)/i.test(String(value||'').trim()));
const draftWording=item=>item.key==='tyres'?'Tyre replacement':item.key==='wipers'?'Wiper replacement':'Replace '+item.label.toLowerCase();
async function stageRecommendation(jobId,item){
 if(!/^[a-f0-9-]{36}$/i.test(item.approvalId||''))throw Error('Reopen this recommendation before preparing the quote.');
 const message=draftWording(item);
 const result=await fetch('/api/job-progress',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({
  action:'approval-stage',job_id:jobId,approval_id:item.approvalId,message,photo_ids:[],parts:[],parts_need_ordering:false
 }),signal:AbortSignal.timeout(15000)});
 const body=await result.json();
 if(!result.ok||body.approval_id!==item.approvalId)throw Error(body.error||'Unable to prepare the private draft.');
 return message;
}
const badges={suggested:'Check history',checked:'Confirmed by mechanic',draft:'Draft quote',awaiting:'Awaiting customer',approved:'Approved',deferred:'Deferred',declined:'Declined',completed:'Completed'};

export function mountRecommendedWork(host,{job,read,decide,onItems}){
 const doc=host.ownerDocument,win=doc.defaultView;
 const panel=doc.createElement('section');panel.className='jobRecommendedWork';
 const heading=doc.createElement('strong');heading.textContent='Recommended work';
 const list=doc.createElement('div'),notice=doc.createElement('p'),editor=doc.createElement('div');
 notice.setAttribute('role','status');notice.className='recommendationNotice';
 panel.append(heading,notice,list,editor);host.appendChild(panel);
 let saved=null,identity='',busy=false,generation=0,schedule=null,manager=false,editorKey='';
 const make=(tag,text)=>{const el=doc.createElement(tag);if(text)el.textContent=text;return el;};
 function button(text,action){const el=make('button',text);el.type='button';el.onclick=action;el.disabled=busy;return el;}
 function context(){const fields=read();return {...fields,job:{...job,registration:fields.registration,fuel_type:fields.fuel,job_type:fields.jobType}};}
 const valid=f=>panel.isConnected&&f.visible&&/^[A-Z0-9]{2,8}$/.test(f.registration||'');
 const key=f=>String(job.id)+'|'+f.registration;
 function render(){
  if(!panel.isConnected)return;
  const f=context();list.replaceChildren();
  if(!valid(f))return;
  if(!saved)return;
  const data=schedule?.mileage===f.current&&schedule?.vehicle?.registration===f.registration?schedule:null;
  const items=recommendationItems({job:f.job,mileage:f.current,data,saved,decide});
  if(editorKey&&!items.some(item=>item.approvalId===editorKey&&item.state==='draft')){editor.replaceChildren();editorKey='';}
  onItems?.(items,f.registration,f.current);
  for(const item of items){
   const row=make('article');row.className='recommendationItem';row.dataset.state=item.state;
   const name=make('strong',item.label),state=make('span',item.hint||badges[item.state]);state.className='recommendationBadge';
   row.append(name,state,make('small',item.reason));
   const controls=make('div');controls.className='recommendationActions';row.append(controls);
   if(item.state==='suggested'){
    controls.append(button('Confirm needs doing',()=>write(item,'check',item.reason)),button('Defer',()=>write(item,'defer',item.reason)));
   }else if(item.state==='checked'&&!bundledRecommendation(f.job,item.key)){
    if(manager&&!contracted(f.job))controls.append(button('Draft quote',()=>draft(item)));
    if(manager)controls.append(button('Record approval already given',()=>recordApproval(item)));
    controls.append(button('Defer',()=>write(item,'defer')));
   }else if(item.state==='deferred'&&!bundledRecommendation(f.job,item.key)){
    controls.append(button('Confirm needs doing',()=>write(item,'check',item.reason)));
   }else if(item.state==='draft'&&manager)controls.append(button('Open quote draft',()=>openEditor(item)));
   else if(item.state==='approved')controls.append(button('Mark completed',()=>markComplete(item)));
   list.appendChild(row);
  }
  // No invented conditions: the mechanic explicitly chooses an observed issue.
  const form=make('details'),summary=make('summary','Add a confirmed finding');
  form.append(summary);
  const select=make('select');select.setAttribute('aria-label','Component');
  const blank=make('option','Choose a component');blank.value='';select.appendChild(blank);
  for(const component of order.filter(k=>!items.some(i=>i.key===k)&&!bundledRecommendation(f.job,k))){
   const o=make('option',recommendationLabels[component]);o.value=component;select.appendChild(o);
  }
  const reason=make('input');reason.type='text';reason.maxLength=240;reason.placeholder='What did you find?';reason.setAttribute('aria-label','Reason for the finding');
  form.append(select,reason,button('Record confirmed finding',()=>{
   if(!select.value||!reason.value.trim()){notice.textContent='Choose the component and enter what you confirmed.';return;}
   void write({key:select.value},'check',reason.value.trim());
  }));
  if(select.options.length>1)list.appendChild(form);
  if(!items.length&&!busy)notice.textContent='No recommendations recorded. Use confirmed history or add a finding you checked.';
 }
 async function refresh(force=false){
  const f=context();panel.hidden=!valid(f);
  if(!valid(f)){identity='';saved=null;editor.replaceChildren();editorKey='';return;}
  const next=key(f);
  if(!force&&identity===next&&saved){render();return;}
  if(identity!==next){
   saved=null;
   // The exact-mileage Haynes request may finish before this optional
   // panel loads or before its private history request starts.
   if(schedule?.vehicle?.registration!==f.registration||schedule?.mileage!==f.current)schedule=null;
   editor.replaceChildren();editorKey='';list.replaceChildren();
  }
  identity=next;const run=++generation;
  notice.textContent='Checking recommendations…';
  try{
   const data=await getRecommendedWork(job.id,f.registration);
   if(run!==generation||!valid(context())||identity!==key(context()))return;
   saved=data;manager=data.role==='manager';notice.textContent='';render();
  }catch(error){
   if(run!==generation||!panel.isConnected)return;
   saved=null;list.replaceChildren();
   notice.textContent=error.status===404?'Save the job before recording recommended work.':'Recommendations could not be loaded.';
   if(error.status!==404)list.append(button('Retry',()=>refresh(true)));
  }
 }
 async function write(item,action,reason,mileage){
  if(busy||!saved)return;
  const f=context();if(!valid(f))return;
  busy=true;const next=key(f);notice.textContent='Saving recommendation…';
  try{
   const updated=await getRecommendedWork(job.id,f.registration,{version:saved.version??null,key:item.key,action,...(reason?{reason}:{}),...(mileage?{mileage}:{})});
   if(panel.isConnected&&key(context())===next){saved=updated;notice.textContent='Saved.';editor.replaceChildren();editorKey='';}
  }catch(error){
   if(panel.isConnected&&key(context())===next)notice.textContent=error.status===409?'Changed elsewhere. Refresh recommendations before retrying.':error.message;
   if(error.status===409)void refresh(true);
  }finally{busy=false;render();}
 }
 function recordApproval(item){
  editorKey='';
  editor.replaceChildren(make('p','Only record this if approval has already been given outside the portal. This does not contact the customer.'),
   button('Confirm approval already given',()=>write(item,'approve')),
   button('Cancel',()=>editor.replaceChildren()));
 }
 function markComplete(item){
  const current=context().current;
  if(!knownMileage(current)){notice.textContent='Enter the actual current mileage before recording completion.';return;}
  editor.replaceChildren(make('p','Record '+item.label.toLowerCase()+' as replaced at '+miles(current)+'? Only confirm work actually carried out.'),
   button('Confirm replacement',()=>{if(context().current===current)void write(item,'complete',null,current);else notice.textContent='Mileage changed. Reopen this completion to confirm the new reading.';}),
   button('Cancel',()=>editor.replaceChildren()));
 }
 function openEditor(item,message=draftWording(item)){
  if(!manager||!item.approvalId)return;
  editor.replaceChildren();
  if(typeof win?.VectaFindings?.pricingForm!=='function'){editor.textContent='The private draft is in the workshop Review Queue.';return;}
  editorKey=item.approvalId;
  editor.appendChild(win.VectaFindings.pricingForm(job.id,{id:item.approvalId,message}));
 }
 async function draft(item){
  if(busy||!manager||item.state!=='checked')return;
  const f=context();if(!valid(f)||contracted(f.job)||bundledRecommendation(f.job,item.key))return;
  busy=true;notice.textContent='Preparing a private quote draft…';
  try{
   const message=await stageRecommendation(job.id,item);
   if(!panel.isConnected||key(context())!==key(f))return;
   notice.textContent='Private draft ready. Nothing sent.';
   await refresh(true);
   if(panel.isConnected&&key(context())===key(f))openEditor({...item,state:'draft'},message);
   win?.VectaFindings?.notify?.();
  }catch(error){if(panel.isConnected)notice.textContent=error.message;}
  finally{busy=false;render();}
 }
 function noticeChange(){
  if(!panel.isConnected){win?.removeEventListener('vecta-findings-changed',noticeChange);win?.removeEventListener('vecta-portal-changed',noticeChange);return;}
  if(!busy)void refresh(true);
 }
 win?.addEventListener('vecta-findings-changed',noticeChange);win?.addEventListener('vecta-portal-changed',noticeChange);
 panel.append(button('Refresh recommendations',()=>refresh(true)));
 Promise.resolve().then(()=>refresh());
 return {setSchedule(data){schedule=data;render();},refresh,render};
}
