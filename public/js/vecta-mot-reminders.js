const ukClock=new Intl.DateTimeFormat('en-GB',{
  timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const lead=15*60*1000;
function ukMinute(date){
  const p=Object.fromEntries(ukClock.formatToParts(date).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}

export function motAppointment(job){
  if(!job?.id||job.archived||!['booked','in_progress'].includes(job.status)||(job.card_type||'job')!=='job'||
    /\[\[VECTA_(?:SOFT_DELETE|DELETED)/i.test(job.customer_note||''))return null;
  const types=Array.isArray(job.job_types)&&job.job_types.length?job.job_types.join('|'):job.job_type;
  if(!String(types||'').split(/[,;|]/).some(value=>/^mot(?: test)?$/i.test(value.trim())))return null;
  const raw=String(job.customer_note||'').match(/\[\[MOT_TIME:([^\]]+)\]\]/i)?.[1]??job.mot_time;
  const match=/^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(raw||'').trim());
  if(!match||!/^\d{4}-\d{2}-\d{2}$/.test(job.booking_date||''))return null;
  const time=match[1].padStart(2,'0')+':'+match[2],wall=job.booking_date+'T'+time;
  const utc=Date.parse(wall+'Z');
  // Match Postgres: prefer the standard-time occurrence of a repeated hour,
  // and never invent a reminder for a nonexistent minute at a spring change.
  const at=Number.isFinite(utc)?[utc,utc-3600000].find(value=>ukMinute(value)===wall):undefined;
  if(at===undefined)return null;
  return {jobId:job.id,at,time,registration:job.registration||'',key:'vecta:mot-reminder:'+job.id+':'+at};
}

export function dueMotAppointments(jobs,now=Date.now()){
  return (jobs||[]).map(motAppointment).filter(a=>a&&a.at>now&&a.at-now<=lead).sort((a,b)=>a.at-b.at);
}

export function startMotAppointmentReminders(win){
  const doc=win.document;
  if(win.VECTA_MECHANIC_DEPLOYMENT||/iPhone|iPad|iPod|Android/i.test(win.navigator.userAgent)||
    (win.navigator.platform==='MacIntel'&&win.navigator.maxTouchPoints>1))return;
  let dialog,active,busy=false;
  const seen=new Set();
  function acknowledged(key){
    if(seen.has(key))return true;
    try{return win.localStorage.getItem(key)==='1';}catch{return false;}
  }
  function close(){
    dialog?.remove();dialog=null;active=null;
  }
  function show(next){
    if(!next||doc.hidden||acknowledged(next.key)||win.vectaPortalAlertsState?.().status==='enabled'||
      doc.querySelector('.modal.open,dialog[open]'))return;
    const box=doc.createElement('dialog');
    box.setAttribute('aria-labelledby','vectaMotReminderTitle');
    box.style.cssText='width:min(92vw,24rem);box-sizing:border-box;padding:18px;border:0;border-top:5px solid #bb1b24;border-radius:10px;margin:auto';
    box.innerHTML='<h2 id="vectaMotReminderTitle">MOT reminder</h2><p></p><button type="button" class="btn primary">Got it</button>';
    box.querySelector('p').textContent=(next.registration?next.registration+' · ':'')+'MOT due at '+next.time+'.';
    box.querySelector('button').onclick=()=>{close();check();};
    box.oncancel=e=>{e.preventDefault();close();check();};
    doc.body.append(box);
    try{box.showModal();}catch{box.remove();return;}
    dialog=box;active=next;seen.add(next.key);
    try{win.localStorage.setItem(next.key,'1');}catch{}
  }
  function check(){
    if(doc.hidden||busy)return;
    const due=dueMotAppointments(win.vectaMotBookingState?.().jobs);
    if(active&&!due.some(a=>a.key===active.key))close();
    if(dialog)return;
    const next=due.find(a=>!acknowledged(a.key));
    if(!next)return;
    // Two open PC tabs should not display the same reminder.
    if(win.navigator.locks){
      busy=true;
      win.navigator.locks.request(next.key,{ifAvailable:true},lock=>{if(lock)show(dueMotAppointments(win.vectaMotBookingState?.().jobs).find(a=>a.key===next.key));})
        .catch(()=>show(next)).finally(()=>{busy=false;});
    }else show(next);
  }
  win.setInterval(check,1000);
  doc.addEventListener('visibilitychange',check);
  win.addEventListener('focus',check);
  check();
}
if(typeof window!=='undefined')startMotAppointmentReminders(window);
