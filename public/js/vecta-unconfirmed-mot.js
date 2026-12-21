const dayClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
const dateLabel=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'});
const liveJobs=new Set(['provisional','booked','arrived','waiting','in_progress','in_workshop','in workshop','workshop']);
const liveRequests=new Set(['awaiting_review','contacted','booked','provisional']);
const key=value=>String(value??'').trim();
const status=value=>key(value).toLowerCase();
const note=j=>key(j?.customer_note);
const typeHasMot=r=>[r?.job_types,r?.job_type].flat().flatMap(x=>key(x).split(/[,;|]/)).some(t=>/^mot(?: test)?$/i.test(t.trim()));
const dateOnly=value=>/^\d{4}-\d{2}-\d{2}(?=$|T| )/.exec(key(value))?.[0]||'';
export function londonDay(value){
 if(value==null||value==='')return '';
 const t=typeof value==='number'?value:Date.parse(value);
 if(!Number.isFinite(t))return '';
 const p=Object.fromEntries(dayClock.formatToParts(t).map(x=>[x.type,x.value]));
 return p.year+'-'+p.month+'-'+p.day;
}

export function outstandingWebsiteMots({jobs=[],requests=[],confirmation}={},now=Date.now()){
 if(typeof confirmation!=='function')return [];
 const today=londonDay(now), rows=new Map(), requestMap=new Map(), byRequest=new Map(), byJob=new Map();
 for(const r of requests){
  if(!key(r?.id))continue;
  requestMap.set(key(r.id),r);
  if(key(r.job_id))byJob.set(key(r.job_id),r);
 }
 for(const j of jobs){
  if(!key(j?.id))continue;
  const reqId=key(j.website_request_id)||key(note(j).match(/Website request ID:\s*([^|]+?)(?:\s*\|\||$)/i)?.[1]);
  if(reqId){
   if(!byRequest.has(reqId))byRequest.set(reqId,[]);
   byRequest.get(reqId).push(j);
  }
  const r=requestMap.get(reqId)||byJob.get(key(j.id));
  if(!typeHasMot(j)||!liveJobs.has(status(j.status))||j.archived||status(j.card_type||'job')!=='job'||
    /\[\[VECTA_(?:SOFT_DELETE|DELETED)/i.test(note(j)))continue;
  if(r&&!liveRequests.has(status(r.status||'awaiting_review')))continue;
  const made=note(j).match(/Website booking made:\s*([^|]+?)(?:\s*\|\||$)/i)?.[1];
  const website=!!(r||reqId||[j.source,j.booking_source].some(s=>status(s).replace(/[_-]/g,' ')==='website booking'));
  if(!website)continue;
  const day=londonDay(r?.created_at||made||j.created_at),date=dateOnly(j.booking_date);
  if(!day||day>=today||!date||date<today)continue;
  const check=confirmation(j)||{};
  const id='job:'+key(j.id);
  rows.set(id,{id,jobId:key(j.id),requestId:key(r?.id||reqId),date,registration:key(j.registration||r?.registration),review:!!check.review,confirmed:!!check.confirmed});
 }
 for(const [id,r] of requestMap){
  // Never fall back to an inbox request once a planner job exists.
  if(key(r.job_id)||byRequest.has(id)||!['awaiting_review','contacted'].includes(status(r.status||'awaiting_review'))||
    status(r.source||'website booking').replace(/[_-]/g,' ')!=='website booking'||!typeHasMot(r))continue;
  const day=londonDay(r.created_at),date=dateOnly(r.confirmed_date||r.preferred_date_1);
  if(!day||day>=today||!date||date<today)continue;
  rows.set('request:'+id,{id:'request:'+id,requestId:id,date,registration:key(r.registration),review:false});
 }
 const confirmedRequests=new Set([...rows.values()].filter(r=>r.confirmed&&r.requestId).map(r=>r.requestId));
 return [...rows.values()].filter(r=>!r.confirmed&&!confirmedRequests.has(r.requestId))
  .sort((a,b)=>a.date.localeCompare(b.date)||a.registration.localeCompare(b.registration));
}

export function startUnconfirmedMotReminder(win,getConfirmations){
 if(win.VECTA_MECHANIC_DEPLOYMENT)return;
 const doc=win.document, storeKey='vecta:website-mot-reminder:v1';
 let dialog=null,fingerprint='',memory={},busy=false,unlock;
 function remembered(day){
  let saved={};try{saved=JSON.parse(win.localStorage.getItem(storeKey)||'{}')||{};}catch{}
  return {...(memory.day===day?memory.ids:{}),...(saved.day===day?saved.ids:{})};
 }
 function remember(rows,day){
  memory={day,ids:{...remembered(day),...Object.fromEntries(rows.map(r=>[r.id+':'+r.date,true]))}};
  try{win.localStorage.setItem(storeKey,JSON.stringify(memory));}catch{}
 }
 function close(){dialog?.remove();dialog=null;fingerprint='';unlock?.();unlock=undefined;}
 function pending(){
  const feed=getConfirmations(),state=win.vectaOutstandingWebsiteMotState?.(),now=Date.now(),day=londonDay(now);
  if(doc.hidden||win.navigator.onLine===false||!state?.ready||!feed)return {day,rows:[]};
  const seen=remembered(day);
  return {state,day,rows:outstandingWebsiteMots({...state,confirmation:feed},now).filter(r=>!seen[r.id+':'+r.date])};
 }
 function paint(){
  const {state,day,rows}=pending();
  const next=JSON.stringify(rows);
  if(dialog&&next===fingerprint)return;
  if(dialog){
   if(!rows.length){close();return;}
   dialog.remove();dialog=null;fingerprint='';
  }
  if(!rows.length||doc.querySelector('.modal.open,dialog[open]')){close();return;}
  const box=doc.createElement('dialog');
  box.setAttribute('aria-labelledby','vectaUnconfirmedMotTitle');
  box.style.cssText='width:min(92vw,31rem);box-sizing:border-box;max-height:82vh;padding:18px;border:0;border-top:5px solid #bb1b24;border-radius:10px;margin:auto;overflow:auto';
  box.innerHTML='<h2 id="vectaUnconfirmedMotTitle">MOT bookings to check</h2><p>No matching test-centre confirmation was found. Check before booking so you don’t book twice.</p><ul style="list-style:none;padding:0"></ul><button type="button" class="btn" data-mot-later>Dismiss for today</button>';
  const list=box.querySelector('ul');
  for(const row of rows){
   const li=doc.createElement('li'),button=doc.createElement('button'),label=doc.createElement('strong');
   li.style.cssText='display:flex;justify-content:space-between;align-items:center;gap:8px;margin:0 0 10px;flex-wrap:wrap';
   label.textContent=(row.registration||'Website MOT')+' · '+dateLabel.format(new Date(row.date+'T12:00:00Z'))+(row.review?' · Check confirmation':'');
   button.type='button';button.className='btn primary';button.textContent=row.jobId?'Open job':'Review booking';
   button.onclick=()=>{remember([row],day);close();state.open(row);};
   li.append(label,button);list.append(li);
  }
  const dismiss=()=>{remember(rows,day);close();};
  box.querySelector('[data-mot-later]').onclick=dismiss;
  box.oncancel=e=>{e.preventDefault();dismiss();};
  doc.body.append(box);
  try{box.showModal();dialog=box;fingerprint=next;}catch{box.remove();close();}
 }
 function check(){
  if(busy&&!dialog)return;
  if(!dialog&&win.navigator.locks){
   busy=true;
   win.navigator.locks.request(storeKey,{ifAvailable:true},lock=>{
    if(!lock)return;paint();if(dialog)return new Promise(resolve=>{unlock=resolve;});
   })
    .catch(()=>paint()).finally(()=>{busy=false;});
  }else paint();
 }
 win.setInterval(check,15000);
 win.addEventListener('focus',check);win.addEventListener('online',check);
 win.addEventListener('storage',e=>{if(e.key===storeKey)check();});
 doc.addEventListener('visibilitychange',check);
 check();
 return check;
}
