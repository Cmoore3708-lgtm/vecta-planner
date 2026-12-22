(function(root){
 'use strict';
 const fields=['id','job_id','registration','amount','invoice_date','status','customer_name','customer_phone','vehicle','lines','subtotal','vat','total','customer_address','eom_month','fleet_customer','fleet_job_ids','fleet_job_snapshot','fleet_month','mileage','mot_due','payment_method','source'];
 function canonical(value){
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  return JSON.stringify(value);
 }
 const loyaltyLabel='Vecta loyalty bonus';
 const loyaltyMoney=pence=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(pence/100);
 async function loyaltyStatus(jobId,pence){
  if(!root.location?.origin||!jobId)return {eligible:false};
  const response=await root.fetch('/api/job-progress',{method:'POST',credentials:'same-origin',cache:'no-store',
   headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'loyalty-workshop',job_id:jobId,pence}),
   signal:AbortSignal.timeout(5000)});
  const data=await response.json();
  if(!response.ok)throw Error(data.error||'The loyalty balance could not be checked.');
  return data;
 }
 function loyaltyDiscount(lines,max){
  const gross=lines.reduce((total,line)=>{
   if(!/^-?[0-9]{1,8}(\.[0-9]{1,8})?$/.test(String(line.amount)))return total;
   const amount=Number(line.amount),description=String(line.description||'');
   if(amount<0?description.trim().toLowerCase()===loyaltyLabel.toLowerCase():
       (!['inc_vat','ex_vat'].includes(line.vat_mode)||!description||/\b(M\.?O\.?T|test fee|disbursement|discount|loyalty|credit)\b/i.test(description)))return total;
   return total+amount*(line.vat_mode==='ex_vat'?1.2:1);
  },0);
  return Math.max(0,Math.min(max,Math.floor(gross*100+1e-7)-1));
 }
 function loyaltyInvoice(invoice,status){
  if(!status?.eligible||!status.held_pence)return invoice;
  if(invoice.lines?.some(l=>String(l.description||'').trim().toLowerCase()===loyaltyLabel.toLowerCase()))throw Error('Remove the manually entered loyalty line. Workshop Pro adds the verified discount once.');
  const actual=loyaltyDiscount(invoice.lines,Math.min(status.held_pence,status.usable_pence));
  if(!actual)return invoice;
  const gross=actual/100,sub=gross/1.2;
  return {...invoice,lines:[...invoice.lines,{type:'Work',description:loyaltyLabel,amount:-gross,vat_mode:'inc_vat'}],
    subtotal:Number(invoice.subtotal)-sub,vat:Number(invoice.vat)-(gross-sub),total:Number(invoice.total)-gross};
 }
 function openLoyaltyPanel(){
  const doc=root.document,modal=doc?.getElementById('invoiceModal');
  if(!modal||!root.MutationObserver)return;
  let seen;
  new root.MutationObserver(()=>{
   const summary=modal.querySelector('#invoiceSummary');
   const identity=modal.querySelector('.invoiceDetails[data-invoice-job-id]');
   const jobId=identity?.dataset.invoiceJobId;
   if(!summary||!jobId||summary===seen)return;
   seen=summary;
   let status;
   const add=async()=>{
    try{status=await loyaltyStatus(jobId);}catch{return;}
    if(!status?.eligible||(status.standalone_mot&&!status.held_pence)||!summary.isConnected)return;
    const panel=doc.createElement('div');panel.className='noPrintControl';panel.style.cssText='margin:12px 0;padding:12px;border:1px solid #777;border-radius:8px';
    panel.innerHTML='<b>Vecta loyalty bonus</b><p data-loyalty-balance></p><label>Amount to use (£) <input type="number" min="0" step="0.01" inputmode="decimal"></label> <button type="button" class="btn">Apply</button> <button type="button" class="btn" data-loyalty-remove hidden>Remove bonus</button><p role="status"></p>';
    summary.before(panel);
    const input=panel.querySelector('input'),button=panel.querySelector('button'),remove=panel.querySelector('[data-loyalty-remove]'),message=panel.querySelector('[role=status]');
    const display=()=>{
     panel.querySelector('[data-loyalty-balance]').textContent=loyaltyMoney(status.remaining_pence)+' available'+(status.held_pence?' · '+loyaltyMoney(status.held_pence)+' reserved for this job':'')+'. The eligible discount is added to the final invoice when saved.';
     input.max=(status.usable_pence/100).toFixed(2); input.value=(status.held_pence/100).toFixed(2);
     input.closest('label').hidden=button.hidden=!!status.standalone_mot;
     remove.hidden=!status.held_pence;
     if(status.standalone_mot)panel.querySelector('[data-loyalty-balance]').textContent='Loyalty credit cannot be used on an MOT-only booking. Return any existing reservation to the customer’s balance.';

    };
    display();
    remove.onclick=async()=>{
     if(!root.confirm('Return the reserved loyalty credit to this customer’s balance?'))return;
     button.disabled=remove.disabled=true;
     try{status=await loyaltyStatus(jobId,0);display();message.textContent='Bonus returned to the customer’s balance.';}catch(error){message.textContent=error.message;}
     finally{button.disabled=remove.disabled=false;}
    };
    button.onclick=async()=>{
     if(status.standalone_mot)return;
     if(!input.checkValidity())return input.reportValidity();
     if(!root.confirm('Apply '+loyaltyMoney(Math.round(Number(input.value)*100))+' in loyalty credit to this customer’s booking?'))return;
     button.disabled=remove.disabled=true;
     try{status=await loyaltyStatus(jobId,Math.round(Number(input.value)*100));display();message.textContent='Saved. Check the final invoice total before taking payment.';}catch(error){message.textContent=error.message;}
     finally{button.disabled=remove.disabled=false;}
    };
   };
   void add();
  }).observe(modal,{childList:true,subtree:true});
 }
 async function create(client,invoice,prefix,{timeoutMs=12000}={}){
  if(!client||!invoice?.id)throw Error('Keep the invoice open until its cloud save is confirmed.');
  // If preflight is unavailable ordinary invoices may proceed; the database
  // guard independently refuses any save that omits a held discount.
  let status;
  if(invoice.job_id&&root.location?.origin)try{status=await loyaltyStatus(invoice.job_id);}catch{}
  invoice=loyaltyInvoice(invoice,status);
  const payload={};for(const key of fields)if(invoice[key]!==undefined)payload[key]=invoice[key];
  payload.job_id=String(payload.job_id||'').trim()||null;
  // Staff invoices do not carry fleet jobs. Never send NULL to the NOT NULL JSONB column.
  if(!Array.isArray(payload.fleet_job_ids))payload.fleet_job_ids=[];
  payload.mot_due=String(payload.mot_due||'').trim()||null;
  payload.status=payload.status||'saved';
  for(const key of ['amount','subtotal','vat','total'])if(payload[key]!=null){
   if(String(payload[key]).trim()===''||!Number.isFinite(Number(payload[key])))throw Error('Valid invoice totals are required.');
   payload[key]=Number(payload[key]);
  }
  if(!['subtotal','vat','total'].every(k=>Number.isFinite(payload[k]))||!Array.isArray(payload.lines))throw Error('Valid invoice lines and totals are required.');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.invoice_date||'')))throw Error('Invoice date is required.');
  const controller=new AbortController();let timer;
  try{
   const request=client.rpc('vecta_create_invoice',{p_invoice:JSON.parse(JSON.stringify(payload)),p_prefix:prefix||'VECTA'}).abortSignal(controller.signal);
   const result=await Promise.race([request,new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('The invoice save could not be confirmed. Keep this invoice open and retry; do not create a replacement.'));},timeoutMs);})]);
   if(result.error)throw result.error;
   const saved=result.data?.invoice;
   if(!saved||String(saved.id)!==String(payload.id)||!String(saved.invoice_number||'').trim()||String(saved.job_id||'')!==String(payload.job_id||'')||
      ['subtotal','vat','total'].some(k=>saved[k]==null||!Number.isFinite(Number(saved[k]))||Math.abs(Number(saved[k])-payload[k])>=0.005)||canonical(saved.lines)!==canonical(payload.lines)||(payload.fleet_job_snapshot!==undefined&&canonical(saved.fleet_job_snapshot)!==canonical(payload.fleet_job_snapshot))){
    throw Error('The cloud invoice receipt did not match this invoice. Keep it open and check the saved record before retrying.');
   }
   return saved;
  }catch(error){
   if(controller.signal.aborted)throw Error('The invoice save could not be confirmed. Keep this invoice open and retry; do not create a replacement.');
   throw error;
  }finally{clearTimeout(timer);controller.abort();}
 }
 async function edit(client,invoice,{timeoutMs=12000}={}){
  if(!invoice?.id||!invoice.updated_at)throw Error('Reopen this invoice from a refreshed invoice list before saving changes.');
  const payload={};for(const key of fields)if(!['id','job_id'].includes(key)&&invoice[key]!==undefined)payload[key]=invoice[key];
  if(!Array.isArray(payload.fleet_job_ids))payload.fleet_job_ids=[];
  payload.mot_due=String(payload.mot_due||'').trim()||null;
  for(const key of ['amount','subtotal','vat','total'])if(payload[key]!=null)payload[key]=Number(payload[key]);
  if(!['subtotal','vat','total'].every(k=>Number.isFinite(payload[k]))||!Array.isArray(payload.lines)||!/^\d{4}-\d{2}-\d{2}$/.test(String(payload.invoice_date||'')))throw Error('Valid invoice lines, totals and date are required.');
  payload.updated_at=new Date().toISOString();
  const controller=new AbortController();let timer;
  try{
   let query=client.from('invoices').update(JSON.parse(JSON.stringify(payload))).eq('id',invoice.id).eq('invoice_number',invoice.invoice_number).eq('updated_at',invoice.updated_at);
   query=invoice.job_id?query.eq('job_id',invoice.job_id):query.is('job_id',null);
   const result=await Promise.race([query.select('*').maybeSingle().abortSignal(controller.signal),new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('Invoice save could not be confirmed. Refresh and check the saved invoice before retrying.'));},timeoutMs);})]);
   if(result.error)throw result.error;
   const saved=result.data;
   if(!saved)throw Error('This invoice changed on another device. Reopen it from a refreshed invoice list before editing.');
   if(String(saved.id)!==String(invoice.id)||String(saved.invoice_number)!==String(invoice.invoice_number)||String(saved.job_id||'')!==String(invoice.job_id||'')||canonical(saved.lines)!==canonical(payload.lines)||['subtotal','vat','total'].some(k=>saved[k]==null||Math.abs(Number(saved[k])-payload[k])>=0.005))throw Error('The saved invoice receipt did not match. Refresh and check it before retrying.');
   return saved;
  }finally{clearTimeout(timer);controller.abort();}
 }
 async function payment(client,invoice,method,{timeoutMs=12000}={}){
  const next=String(method||'').toLowerCase();
  if(!['','card','cash','bacs'].includes(next))throw Error('Choose a valid payment method.');
  if(!invoice?.id||!invoice.updated_at)throw Error('Refresh the invoice list before recording a payment.');
  const baseline=JSON.parse(JSON.stringify(invoice)),controller=new AbortController();let timer;
  const conflict=()=>Error('This invoice changed on another device. Refresh the invoice list and check it before recording payment.');
  const operation=(async()=>{
   const read=await client.from('invoices').select('*').eq('id',baseline.id).single().abortSignal(controller.signal);
   if(read.error)throw read.error;
   const current=read.data;
   if(!current||String(current.updated_at)!==String(baseline.updated_at)||
      ['invoice_number','job_id','payment_method'].some(k=>String(current[k]||'')!==String(baseline[k]||''))||
      ['subtotal','vat','total'].some(k=>Number(current[k])!==Number(baseline[k]))||canonical(current.lines)!==canonical(baseline.lines))throw conflict();
   const lines=JSON.parse(JSON.stringify(current.lines||[]));
   if(!lines.length)throw Error('Open this invoice and check its work lines before recording payment.');
   const oldDate=String((lines.find(x=>Object.prototype.hasOwnProperty.call(x,'invoice_paid_date'))||{}).invoice_paid_date||'');
   const paidDate=next?(current.payment_method?oldDate:new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())):'';
   lines.forEach((line,i)=>{delete line.invoice_paid_date;if(i===0)line.invoice_paid_date=paidDate;});
   const stamp=new Date(Math.max(Date.now(),Date.parse(current.updated_at)+1)).toISOString();
   const write=await client.from('invoices').update({payment_method:next,lines,updated_at:stamp}).eq('id',baseline.id).eq('updated_at',current.updated_at).select('*').maybeSingle().abortSignal(controller.signal);
   if(write.error)throw write.error;
   if(!write.data)throw conflict();
   const saved=write.data;
   if(String(saved.id)!==String(baseline.id)||String(saved.payment_method||'')!==next||canonical(saved.lines)!==canonical(lines)||
      ['invoice_number','job_id'].some(k=>String(saved[k]||'')!==String(current[k]||''))||['subtotal','vat','total'].some(k=>Number(saved[k])!==Number(current[k])))throw Error('The payment receipt could not be confirmed. Refresh and check this invoice before retrying.');
   return saved;
  })();
  try{return await Promise.race([operation,new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('The payment save could not be confirmed. Refresh and check this invoice before retrying.'));},timeoutMs);})]);}
  finally{clearTimeout(timer);controller.abort();}
 }
function paidDate(inv){var line=(inv.lines||[]).find(function(x){return x&&Object.prototype.hasOwnProperty.call(x,'invoice_paid_date')});return String(line&&line.invoice_paid_date||'')}
function setPaidDate(inv,date){if(!Array.isArray(inv.lines))inv.lines=[];if(!inv.lines.length)return;inv.lines=inv.lines.map(function(line,i){var copy=Object.assign({},line);delete copy.invoice_paid_date;if(i===0)copy.invoice_paid_date=date||'';return copy})}
function dateForChange(inv,next){return next?(String(inv.payment_method||'')?paidDate(inv):new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())):''}
 const pendingPayments=new Set();
 async function recordPayment(invoice,method,client,online,saveLocal,render,backup,complete){
  const id=String(invoice?.id||'');
  if(!id||pendingPayments.has(id))return false;
  pendingPayments.add(id);
  try{
   if(!client||!online)throw Error('Workshop Pro is offline.');
   const previous={...invoice};
   const saved=await payment(client,invoice,method);
   Object.assign(invoice,saved);
   saveLocal();
   await complete(previous,invoice);
   render();
   try{await backup(invoice)}catch(error){console.warn('Payment saved; backup needs retry',error);root.alert('Payment is saved, but its backup needs retrying. Do not record the payment again.');}
   return true;
  }catch(error){
   console.error('Invoice payment was not confirmed',error);render();
   root.alert('Payment save could not be confirmed. Refresh the invoice list and check the saved payment before retrying.\n\n'+String(error.message||error));return false;
  }finally{pendingPayments.delete(id);}
 }
 const paidPending=job=>/\[\[VECTA_PAID_PAPERWORK:pending\]\]/.test(String(job?.customer_note||''));
 const paidPaperworkDate=job=>String(job?.customer_note||'').match(/\[\[VECTA_PAID_PAPERWORK:verified:(\d{4}-\d{2}-\d{2})\]\]/)?.[1]||'';
 async function verifyPaidPaperwork(job,record,{today,matchingKind,verify}){
  if(!paidPending(job)||!record||String(record.job_id)!==String(job.id)||reg(record.registration)!==reg(job.registration)||!matchingKind)return '';
  const date=String(record.service_date||''),dateValue=new Date(date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(dateValue.getTime())||dateValue.toISOString().slice(0,10)!==date||date>today)return '';
  if(await verify(job)!==true)return '';
  return date;
 }
 const paidMethods=['card','cash','bacs'];
 const terminalStatuses=['draft','void','cancelled','canceled','deleted','refunded','part_refunded','part_paid'];
 const fullPayment=inv=>!!inv&&!terminalStatuses.includes(String(inv.status||'').toLowerCase())&&
   (String(inv.status).toLowerCase()==='paid'||paidMethods.includes(String(inv.payment_method||'').toLowerCase()))&&
   Number(inv.total)>0&&Array.isArray(inv.lines)&&/^\d{4}-\d{2}-\d{2}$/.test(String(inv.lines.find(l=>l?.invoice_paid_date)?.invoice_paid_date||''));
 const groupInvoice=inv=>inv.eom_month||inv.fleet_month||inv.fleet_customer||inv.fleet_job_ids?.length||
   ['fleet_eom','vehicle_tax_eom'].includes(inv.source);
 const reg=val=>String(val||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
 const issuedInvoice=inv=>!!inv&&['saved','sent','paid','part_paid'].includes(String(inv.status||'').toLowerCase())&&
  !!String(inv.invoice_number||'').trim()&&Array.isArray(inv.lines)&&inv.lines.length>0;
 function bookingGuards(job,isMot,currentTime){
   const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(currentTime);
   const rawMot=String(job.customer_note||'').match(/\[\[MOT_TIME:([^\]]+)\]\]/i)?.[1]||job.mot_time||'';
   const motTime=String(rawMot).trim().match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
   const todayMot=job.booking_date===today&&(isMot?.(job)||
     String(job.job_type||'').split(/[,;|]/).some(t=>/^mot(?: test)?$/i.test(t.trim())));
   const motUnfinished=todayMot&&!(job.mot_completion_confirmed===true&&job.mot_completed===true);
   const motNotStarted=motUnfinished&&motTime&&
     new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(currentTime)<motTime[1].padStart(2,'0')+':'+motTime[2];
   return {motUnfinished,notDue:job.booking_date>today||motNotStarted||(job.visit_presence==='missing'&&job.visit_presence_date===job.booking_date)};
 }
 // Keep an explicit unfinished-work decision for this invoice and visit on this device.
 const collectionHolds=new Set();
 const holdKey=(inv,job)=>'vecta:invoice-collection-hold:'+inv.id+':'+job.id+':'+job.booking_date;
 function holdCollection(inv,job){
  const key=holdKey(inv,job);collectionHolds.add(key);
  try{root.localStorage?.setItem(key,'1')}catch{}
 }
 function collectionHeld(inv,job){
  const key=holdKey(inv,job);
  if(collectionHolds.has(key))return true;
  try{return root.localStorage?.getItem(key)==='1'}catch{return false}
 }
 function collectionSentence(inv,job,tax,isMot,now=new Date()){
  if(!inv?.job_id||!job||String(job.id)!==String(inv.job_id)||groupInvoice(inv)||tax||
     !reg(inv.registration)||reg(inv.registration)!==reg(job.registration)||
     /^(?:void|cancelled|canceled|deleted|refunded)$/i.test(inv.status)||/^(?:cancelled|canceled|deleted)$/i.test(job.status))return '';
  if(job.booking_date&&job.visit_presence==='collected'&&job.visit_presence_date===job.booking_date)return 'Your car has been collected.';
  if(!['completed','invoiced','invoice_created'].includes(job.status)&&(bookingGuards(job,isMot,now).notDue||collectionHeld(inv,job)))return '';
  return 'Your car is ready to collect.';
 }
 async function completePaid(previous,paid,options){
  if(fullPayment(previous)||!fullPayment(paid))return false;
  return completeLinked(paid,options,fullPayment,false);
 }
 async function completeIssued(invoice,options){
  if(!issuedInvoice(invoice))return false;
  if(fullPayment(invoice))return completeLinked(invoice,options,fullPayment,false);
  return completeLinked(invoice,options,issuedInvoice,true);
 }
 async function completeLinked(paid,{client,eligible,paperwork,complete,notify,isMot,confirmMot,now=()=>new Date()},verified,issued){
  if(!paid.job_id||!reg(paid.registration)||groupInvoice(paid))return false;
  const saved=issued?'Invoice saved':'Payment saved';
  confirmMot||=job=>root.confirm(saved+'. Has the MOT and all booked work for '+job.registration+' been completed? Choose Cancel to leave the job on the planner.');
  try{
   const check=async()=>{
    const r=await client.from('invoices').select('*').eq('job_id',paid.job_id).limit(50).abortSignal(AbortSignal.timeout(8000));
    if(r.error)throw r.error;
    const live=(r.data||[]).filter(x=>!['void','cancelled','canceled','deleted'].includes(x.status));
    if(live.length!==1||String(live[0].id)!==String(paid.id)||String(live[0].updated_at)!==String(paid.updated_at)||
       !verified(live[0])||reg(live[0].registration)!==reg(paid.registration))throw Error('Check the linked invoice before completing this job.');
   };
   await check();
   const r=await client.from('jobs').select('*').eq('id',paid.job_id).single().abortSignal(AbortSignal.timeout(8000));
   if(r.error)throw r.error;
   const job=r.data;
   if(!job||job.id!==paid.job_id||reg(job.registration)!==reg(paid.registration)||
      (job.invoice_id&&job.invoice_id!==paid.id))throw Error('Check the linked vehicle before completing this job.');
   if(job.archived||job.completed_at||['completed','invoiced','invoice_created','cancelled','canceled','deleted','quote','provisional'].includes(job.status)||job.visit_presence==='collected')return false;
   const {motUnfinished,notDue}=bookingGuards(job,isMot,now());
   if(notDue){
    holdCollection(paid,job);
    throw Error('The booking is still due; use Mark complete after the work is done.');
   }
   if(!eligible(paid,job))throw Error('The linked job is not open for completion.');
   const paperworkReady=await paperwork(job);
   const managerPayment=!issued&&!root.VECTA_MECHANIC_DEPLOYMENT;
   if(!paperworkReady&&!managerPayment)throw Error('Save the required paperwork and use Mark complete.');
   if(managerPayment&&!/^\d{4}-\d{2}-\d{2}$/.test(String(job.booking_date||'')))throw Error('Check the linked booking date before marking it complete.');
   if(managerPayment&&job.mot_completion_confirmed===true&&job.mot_completed===false&&isMot?.(job)){
    holdCollection(paid,job);throw Error('The MOT was left outstanding; use Mark complete after it is done.');
   }
   // The appointment start and a paid invoice do not prove a test took place.
   if(motUnfinished&&confirmMot(job)!==true){holdCollection(paid,job);return false;}
   await check();
   const stamp=now().toISOString();
   let note=String(job.customer_note||'').replace(/\s*\[\[VECTA_(?:WORK_COMPLETED|PAID_COMPLETION|INVOICE_COMPLETION|PAID_PAPERWORK):[^\]]+\]\]/g,'');
   if(!paperworkReady){
    // Manager payment closes the planner visit, not the service sheet. Keep an internal audit note.
    note=note.replace(/\[\[VECTA_PAID_PAPERWORK:[^\]]*\]\]/g,'')+'\n[[VECTA_PAID_PAPERWORK:pending]]';
    const existing=[...note.matchAll(/\[\[VECTA_INTERNAL_NOTES:([^\]]*)\]\]/g)],warning='Closed on payment before required paperwork was verified. Check or save any outstanding sheet.';
    const prior=existing.map(m=>{try{return decodeURIComponent(m[1]);}catch{return m[1];}}).filter((v,i,a)=>v&&a.indexOf(v)===i).join('\n');
    note=note.replace(/\n?\[\[VECTA_INTERNAL_NOTES:[^\]]*\]\]/g,'')+'\n[[VECTA_INTERNAL_NOTES:'+encodeURIComponent(prior.includes(warning)?prior:(prior?prior+'\n':'')+warning)+']]';
   }
   const next={...job,status:'completed',archived:true,completed_at:stamp,customer_note:note+'\n[[VECTA_WORK_COMPLETED:'+stamp+']]\n[[VECTA_'+(issued?'INVOICE':'PAID')+'_COMPLETION:'+stamp+']]'};
   if(await complete(job,next)!==true)throw Error('The workshop server could not confirm completion.');
   return true;
  }catch(error){
   notify((issued?'The invoice is saved. Do not create another. ':'Payment is saved. Do not record it again. ')+'The job is still on the planner. '+String(error.message||error));
   return false;
  }
 }
 function prepareMileage(field){
  if(field?.type!=='text'||field.value===field.dataset.originalMileage)return true;
  const raw=field.value.trim(),digits=raw.replace(/[\s,]/g,''),reading=Number(digits);
  if(/^unknown$/i.test(raw))field.value='Unknown';
  else if(!raw)field.value='';
  else if(/^\d+$/.test(digits)&&reading>0&&reading<=2000000)field.value=String(reading);
  else{
   root.alert('Enter the invoice mileage in whole miles, or leave it blank if not recorded.');
   field.focus();
   return false;
  }
  return true;
 }
 async function customerLink(inv,requireCurrent,request=root.fetch){
  if(requireCurrent&&!inv.updated_at)throw new Error('Reopen the saved invoice before copying a link.');
  var response=await request('/api/additional-work?invoicePdf=1',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({invoice_id:inv.id,compact:true,expected_updated_at:requireCurrent?inv.updated_at:undefined,presentation:root.invoiceVehiclePresentation?root.invoiceVehiclePresentation(inv):{}}),signal:AbortSignal.timeout(25000)});
  var data=await response.json();if(!response.ok||!data.url)throw new Error(data.error||'Invoice PDF link unavailable');
  var link=new URL(data.url);if(link.protocol!=='https:'||link.host!==root.location.host||(!/^\/i\/[A-Za-z0-9_-]{24}$/.test(link.pathname)&&!(link.pathname==='/invoice'&&link.searchParams.get('token')))||link.username||link.password)throw new Error('Unexpected invoice address');return link.href;
}
 // Match the customer link's signed fields, ignoring object key ordering in the
 // editor. The server still verifies the complete live invoice fingerprint.
 const linkFields=['id','invoice_number','invoice_date','job_id','customer_name','customer_phone','customer_address','registration','vehicle','mileage','mot_due','lines','subtotal','vat','total'];
 const linkSnapshot=invoice=>canonical(linkFields.map(field=>invoice[field]??null));
 function mountCustomerLink({modal,invoice,gather,issue}){
  const foot=modal?.querySelector('.modalFoot'), doc=modal?.ownerDocument;
  if(!foot||!doc||!invoice?.id||!invoice.invoice_number||['draft','void','cancelled','canceled','deleted'].includes(String(invoice.status||'').toLowerCase()))return;
  const initial=linkSnapshot(gather());
  const section=doc.createElement('div');
  section.className='noPrintControl';
  section.style.cssText='padding:10px 16px;border-top:1px solid #8885;display:flex;align-items:center;flex-wrap:wrap;gap:8px';
  section.innerHTML='<button class="btn" type="button" data-fresh-invoice-link>Copy invoice link</button><span role="status" style="flex:1;min-width:180px"></span><input type="text" aria-label="New invoice link" readonly hidden style="width:100%">';
  foot.before(section);
  modal.setAttribute('aria-hidden','false');
  const button=section.querySelector('button'), status=section.querySelector('[role="status"]'), field=section.querySelector('input');
  let pending=false, hadChanges=false;
  const dirty=()=>linkSnapshot(gather())!==initial;
  function refresh(){
   if(!section.isConnected)return;
   const changed=dirty();
   button.disabled=pending||changed;
   if(changed){
    field.value='';field.hidden=true;
    status.textContent='Changing invoice details stops previously shared invoice links from opening. Save first, then share a fresh link.';
   }else if(hadChanges&&!pending){status.textContent='';}
   hadChanges=changed;
  }
  const card=foot.parentElement;
  card.addEventListener('input',refresh);
  card.addEventListener('change',refresh);
  if(root.MutationObserver){
   const lines=modal.querySelector('#invoiceLines');
   if(lines){
    const observer=new root.MutationObserver(function(){
     if(!section.isConnected){observer.disconnect();return;}
     refresh();
    });
    observer.observe(lines,{childList:true});
   }
  }
  button.onclick=async function(){
   if(pending||dirty())return;
   pending=true;button.disabled=true;field.value='';field.hidden=true;
   status.textContent='Preparing a fresh link…';
   try{
    const url=await issue(invoice);
    if(!section.isConnected||dirty())return;
    field.value=url;
    try{
     if(!root.navigator?.clipboard?.writeText)throw Error('Clipboard unavailable');
     await root.navigator.clipboard.writeText(url);
     if(section.isConnected&&!dirty())status.textContent='Fresh invoice link copied. Nothing was sent.';
    }catch{
     if(!section.isConnected||dirty())return;
     field.hidden=false;field.focus();field.select();
     status.textContent='Copy the fresh link below. Nothing was sent.';
    }
   }catch(error){
    if(section.isConnected&&!dirty())status.textContent=error?.message?.includes('Reopen')?'The saved invoice changed. Reopen it before copying a fresh link.':'Couldn’t make a fresh link. Try again when Workshop Pro is online.';
   }finally{
    pending=false;
    if(section.isConnected){button.disabled=dirty();if(button.disabled)refresh();}
   }
  };
  return section;
 }
 root.VectaInvoiceSave={paidPending,paidPaperworkDate,verifyPaidPaperwork,create,payment,edit,prepareMileage,customerLink,mountCustomerLink,completePaid,completeIssued,collectionSentence,recordPayment,paidDate,setPaidDate,dateForChange};
 if(root.document){if(root.document.readyState==='loading')root.document.addEventListener('DOMContentLoaded',openLoyaltyPanel,{once:true});else openLoyaltyPanel();}
})(typeof window==='undefined'?globalThis:window);
