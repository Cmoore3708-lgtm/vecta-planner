import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {isTestProject,databaseEnvironment,productionProjectRef} from '../api/_database-environment.js';
import {garageRead as read,garageWrite as write,garageEmail} from './customer-garage-auth.js';
import {accountJobs,garageDay,garageReg,garageServiceSchedule,garageAnnualServiceMileage} from './customer-garage.js';
import {garageReminderItems} from './customer-garage-alerts.js';
import {progressSecret,uuid,londonDay} from './job-progress.js';
import {imageUrl,validReg,vehicleMatches} from './haynes-vehicle.js';
import {savedBookingImage} from './booking-email-layout.js';
import {vectaSender} from './email-sender.js';

const origin='https://www.vectamotors.co.uk';
const path='/api/job-progress?dueEmailUnsubscribe=1';
const sender='chris@vectamotors.co.uk';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean=(value,max=160)=>String(value??'').replace(/[\x00-\x1f\x7f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const dateLabel=due=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(due+'T12:00:00Z'));

export function dueEmailUnsubscribeToken(account,vehicle,secret=progressSecret()){
 if(!uuid.test(account)||!uuid.test(vehicle))throw Error('Invalid reminder identity');
 const payload=account+'.'+vehicle;
 return payload+'.'+createHmac('sha256',secret).update('garage-due-email-unsubscribe-v1:'+payload).digest('hex');
}
export function parseDueEmailUnsubscribe(value,secret=progressSecret()){
 const parts=typeof value==='string'?value.split('.'):[];
 if(parts.length!==3||!uuid.test(parts[0])||!uuid.test(parts[1])||!/^[a-f0-9]{64}$/.test(parts[2]))return null;
 const expected=dueEmailUnsubscribeToken(parts[0],parts[1],secret).split('.')[2];
 if(!timingSafeEqual(Buffer.from(parts[2]),Buffer.from(expected)))return null;
 return {account:parts[0],vehicle:parts[1]};
}
// Reuse the exact registered car artwork that My Garage already uses, never
// an arbitrary external image or the generic Qashqai for another customer.
export function reminderCarImage(vehicle){
 const registration=garageReg(vehicle.registration);
 if(registration==='CM14KEL')return origin+'/assets/cm14kel-cutout.webp';
 const allowed=imageUrl(vehicle.image_url);
 // SVG/SVGZ are not reliable in email clients. The sender converts stored drawings
 // to an inline raster when available; the text remains useful if none exists.
 return allowed&&/\.(?:png|jpe?g|webp)$/.test(allowed)?allowed:'';
}
export function dueEmailContent({name,vehicle,items,unsubscribe,attachment}){
 const reg=garageReg(vehicle.registration);
 const makeModel=clean(vehicle.vehicle_data?.vehicle)||clean([vehicle.vehicle_data?.make,vehicle.vehicle_data?.model].filter(Boolean).join(' '))||'car';
 const label=makeModel==='car'?'car':makeModel;
 const first=clean(name,80).split(' ')[0]||'there';
 const kinds=items.map(i=>i.kind==='mot'?'MOT':'annual service');
 const subject='Your '+label+' is due its '+kinds.join(' and ');
 const when=items.map(i=>i.kind==='mot'?'MOT on '+dateLabel(i.due):'annual service on '+dateLabel(i.due)+(Number.isSafeInteger(vehicle.service_due_mileage)&&vehicle.service_due_mileage>0?' or at '+vehicle.service_due_mileage.toLocaleString('en-GB')+' miles, whichever comes first':'')).join(' and ');
 const greeting='Hi '+first+',';
 const reminder='It’s that time of year again! Your '+label+' ('+reg+') is due its '+when+'.';
 const book='If you’d like to book it in, just use the link below.';
 const link=origin+'/booking';
 const end='Thanks,\nVecta Motors';
 const text=[greeting,reminder,book,'Book Online: '+link,end,'Stop email reminders for this car: '+unsubscribe].join('\n\n');
 const src=attachment?'cid:vecta-due-car':reminderCarImage(vehicle);
 const image=src?'<img src="'+esc(src)+'" width="160" style="display:block;width:160px;max-width:100%;height:auto;margin:8px 0" alt="'+esc(label)+'">':'';
 const html='<div style="font-family:Arial,sans-serif;line-height:1.55;color:#242424;max-width:520px;margin:0 auto;padding:16px"><p>'+esc(greeting)+'</p>'+image+'<p>'+esc(reminder)+'</p><p>'+esc(book)+'</p><p><a href="'+link+'" style="background:#bd1830;color:#fff;text-decoration:none;padding:12px 24px;border-radius:6px;display:inline-block;font-weight:bold">Book Online</a></p><p>Thanks,<br>Vecta Motors</p><p style="font-size:12px;color:#666"><a href="'+esc(unsubscribe)+'">Stop email reminders for this car</a></p></div>';
 return {subject,text,html,...(attachment?{attachments:[attachment]}:{})};
}

export async function inlineReminderCar(db,vehicle){
 try{
  const path=reminderCarImage(vehicle);
  const sharp=(await import('sharp')).default;
  let bytes;
  if(path===origin+'/assets/cm14kel-cutout.webp')bytes=await (await import('node:fs/promises')).readFile(new URL('../public/assets/cm14kel-cutout.webp',import.meta.url));
  else{
   // Use the existing confirmation renderer: exact saved registration, model,
   // paint and plate, with its established SVG sanitisation and tight crop.
   const source=async asset=>{
    const [row]=await read(db,'workshop_settings',{id:'eq.vehicle_image_source:'+asset,select:'value',limit:1});
    const svg=row?.value?.svg;
    return typeof svg==='string'&&Buffer.byteLength(svg)<=2000000?svg:null;
   };
   const image=await savedBookingImage(db,{registration:vehicle.registration,make:vehicle.vehicle_data?.make,model:vehicle.vehicle_data?.model},source);
   if(!image)return null;
   bytes=Buffer.from(image,'base64');
  }
  const png=await sharp(bytes,{limitInputPixels:10000000}).resize(320,180,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
  if(png.length>250000)return null;
  return {filename:'your-car.png',content:png.toString('base64'),content_id:'vecta-due-car'};
 }catch{return null;}
}

export async function sendDueEmail({email,content,attempt,unsubscribe}){
 if(isTestProject()||!process.env.RESEND_API_KEY||!databaseEnvironment({requireService:true}).url.includes(productionProjectRef))throw Error('Email reminder sender disabled');
 const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'garage-due-email:'+attempt},body:JSON.stringify({from:vectaSender(sender),reply_to:sender,to:[email],...content,headers:{'List-Unsubscribe':'<'+unsubscribe+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}}),signal:AbortSignal.timeout(15000)});
 const body=await response.json().catch(()=>({}));
 if(!response.ok||typeof body.id!=='string'||!body.id){const error=Error('Email acceptance not confirmed');error.definitelyRejected=response.status>=400&&response.status<500&&response.status!==408&&response.status!==409;throw error;}
 return body.id;
}

async function exactVehicleJobs(db,account,registration){
 const jobs=[];
 for(let offset=0;offset<500;offset+=100){
  const page=await accountJobs(db,account,{registration,offset,limit:100});
  jobs.push(...page);
  if(page.rawCount<100)return jobs;
 }
 throw Error('Vehicle history exceeds safe scan');
}
async function emailCandidate(db,row,now){
 if(!row.reminders||!row.email_reminders_consented_at||!uuid.test(row.email_reminders_revision||'')||!validReg(row.registration)||garageReg(row.registration)!==row.registration)return null;
 const [account]=await read(db,'customer_garage_accounts',{id:'eq.'+row.account_id,select:'id,email,name',limit:1});
 if(!account||!account.email)return null;
 const email=garageEmail(account.email);if(email!==account.email)return null;
 if((await read(db,'customer_garage_push',{account_id:'eq.'+account.id,select:'id',limit:1})).length)return null;
 const jobs=await exactVehicleJobs(db,account,row.registration);
 const schedule=garageServiceSchedule(row,jobs,{today:londonDay(now)});
 const vehicle={...row,...schedule};
 // Do not email a stale/invalid authority MOT date. Manual dates are customer-provided.
 if(!row.mot_manual&&(!garageDay(row.mot_due)||row.vehicle_data?.mot_due!==row.mot_due||!['official MOT record','first MOT reminder (calculated)'].includes(row.vehicle_data?.mot_date_source)||!Number.isFinite(Date.parse(row.checked_at))||Date.parse(row.checked_at)<now-2*86400000||Date.parse(row.checked_at)>now||/exempt/i.test(row.vehicle_data?.mot_status||'')))vehicle.mot_due=null;
 let items=garageReminderItems([vehicle],{now,bookingRows:jobs}).filter(i=>['MOT','Annual service'].includes(i.label)&&i.days>=0).map(i=>({kind:i.label==='MOT'?'mot':'service',due:i.due}));
 if(!items.length)return null;
 const prior=await read(db,'customer_garage_due_email_receipts',{account_id:'eq.'+account.id,registration:'eq.'+row.registration,select:'kind,due',due:'gte.'+londonDay(now),limit:100});
 items=items.filter(i=>!prior.some(p=>p.kind===i.kind&&p.due===i.due));
 if(!items.length)return null;
 const [artwork]=await read(db,'workshop_settings',{id:'eq.vehicle_artwork:'+row.registration,select:'value',limit:1});
 vehicle.image_url=garageReg(artwork?.value?.registration)===row.registration&&vehicleMatches(artwork.value,{make:row.vehicle_data?.make,model:row.vehicle_data?.model})?imageUrl(artwork.value.imageUrl):'';
 if(items.some(i=>i.kind==='service'))vehicle.service_due_mileage=await garageAnnualServiceMileage(db,row,jobs,{today:londonDay(now)}).catch(()=>null);
 const names=[...new Set(jobs.map(j=>clean(j.customer_name,80)).filter(Boolean))];
 return {account,email,name:clean(account.name,80)||(names.length===1?names[0]:''),vehicle,items};
}

export async function runGarageDueEmails(db,{now=Date.now(),send=sendDueEmail,car=inlineReminderCar,secret}={}){
 if(isTestProject())return {disabled:true};
 const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'numeric',hourCycle:'h23'}).format(new Date(now)));
 if(hour<12)return {checked:0,accepted:0,failed:0};
 if(send===sendDueEmail&&(!process.env.RESEND_API_KEY||!databaseEnvironment({requireService:true}).url.includes(productionProjectRef)))return {disabled:true};
 const stamp=new Date(now).toISOString(),next=new Date(now+20*3600000).toISOString(),rows=await read(db,'customer_garage_vehicles',{reminders:'eq.true',email_reminders_consented_at:'not.is.null',email_reminders_next_check:'lte.'+stamp,select:'*',order:'email_reminders_next_check.asc,id.asc',limit:5});
 let accepted=0,failed=0;
 for(const row of rows){
  const guard={id:'eq.'+row.id,account_id:'eq.'+row.account_id,email_reminders_revision:'eq.'+row.email_reminders_revision,reminders:'eq.true',email_reminders_consented_at:'not.is.null'};
  let claimed=false,attempt=null;
  try{
   const claim=await write(db,'customer_garage_vehicles',{email_reminders_next_check:next},{method:'PATCH',params:{...guard,email_reminders_next_check:'eq.'+row.email_reminders_next_check}});
   if(claim?.length!==1)continue;
   claimed=true;
   const candidate=await emailCandidate(db,claim[0],now);
   if(!candidate)continue;
   const attachment=await car(db,candidate.vehicle);
   // Re-read the current scoped vehicle and bookings immediately before reserving.
   const [fresh]=await read(db,'customer_garage_vehicles',{...guard,select:'*',limit:1});
   if(!fresh||fresh.mot_due!==row.mot_due||fresh.service_due!==row.service_due)continue;
   const current=await emailCandidate(db,fresh,now);
   if(!current||current.email!==candidate.email||current.vehicle.registration!==candidate.vehicle.registration)continue;
   attempt=randomUUID();
   const reserved=await db('rpc/claim_garage_due_email',{method:'POST',body:JSON.stringify({
    p_account:current.account.id,p_vehicle:fresh.id,p_revision:fresh.email_reminders_revision,p_email:current.email,p_registration:fresh.registration,p_mot_due:fresh.mot_due,p_service_due:fresh.service_due,p_attempt:attempt,p_items:current.items
   })});
   if(!Array.isArray(reserved)||!reserved.length)continue;
   const items=current.items.filter(i=>reserved.some(r=>r.kind===i.kind&&r.due===i.due));
   const receipt={account_id:'eq.'+current.account.id,registration:'eq.'+fresh.registration,attempt_id:'eq.'+attempt,status:'eq.claimed'};
   const update=(status,provider_id=null)=>write(db,'customer_garage_due_email_receipts',{status,provider_id},{method:'PATCH',params:receipt});
   if(items.length!==reserved.length||!(await read(db,'customer_garage_vehicles',{...guard,mot_due:fresh.mot_due?'eq.'+fresh.mot_due:'is.null',service_due:fresh.service_due?'eq.'+fresh.service_due:'is.null',select:'id',limit:1})).length||(await read(db,'customer_garage_push',{account_id:'eq.'+current.account.id,select:'id',limit:1})).length){await update('withheld');continue;}
   const unsubscribe=origin+path+'&token='+encodeURIComponent(dueEmailUnsubscribeToken(current.account.id,fresh.id,secret));
   const content=dueEmailContent({...current,items,unsubscribe,attachment:current.vehicle.image_url===candidate.vehicle.image_url&&current.vehicle.vehicle_data?.make===candidate.vehicle.vehicle_data?.make&&current.vehicle.vehicle_data?.model===candidate.vehicle.vehicle_data?.model?attachment:null});
   let providerId;
   try{providerId=await send({email:current.email,content,attempt,unsubscribe});}
   catch(error){await update(error.definitelyRejected?'rejected':'uncertain').catch(()=>{});failed++;continue;}
   if(typeof providerId!=='string'||!providerId){await update('uncertain');failed++;continue;}
   await update('accepted',providerId);accepted++;
  }catch{
   failed++;
   // Before a potential send, a transient database failure can be checked again.
   // Once reservation has started, keep the receipt; never blind-retry uncertain email.
   if(claimed&&!attempt)await write(db,'customer_garage_vehicles',{email_reminders_next_check:new Date(now+1800000).toISOString()},{method:'PATCH',params:{...guard,email_reminders_next_check:'eq.'+next}}).catch(()=>{});
  }
 }
 return {checked:rows.length,accepted,failed};
}

export async function dueEmailUnsubscribeHandler(req,res,{db,secret,now=Date.now()}={}){
 res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Robots-Tag','noindex, nofollow');
 res.setHeader('Content-Security-Policy',"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
 res.setHeader('Content-Type','text/html; charset=utf-8');
 const respond=(status,html)=>res.status(status).send('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Vecta email reminders</title><body><main><h1>Vecta email reminders</h1>'+html+'</main></body></html>');
 if(!['GET','POST'].includes(req.method))return respond(405,'<p>Method not allowed.</p>');
 if(isTestProject())return respond(404,'<p>This reminder link is unavailable.</p>');
 try{
  const token=String(req.query?.token||'');const scope=parseDueEmailUnsubscribe(token,secret);
  if(!scope)return respond(400,'<p>This reminder link is invalid.</p>');
  if(req.method==='GET')return respond(200,'<p>Stop MOT and service emails for this car?</p><form method="post" action="'+esc(path+'&token='+encodeURIComponent(token))+'"><button type="submit">Stop email reminders</button></form>');
  if(!db)db=(await import('./job-progress-handler.js')).progressDb;
  await write(db,'customer_garage_vehicles',{email_reminders_consented_at:null,email_reminders_revision:randomUUID(),email_reminders_next_check:new Date(now).toISOString()},{method:'PATCH',params:{id:'eq.'+scope.vehicle,account_id:'eq.'+scope.account,email_reminders_consented_at:'not.is.null'}});
  return respond(200,'<p>Email reminders for this car are switched off. Your other reminder preferences are unchanged.</p>');
 }catch{return respond(503,'<p>We could not confirm the change. Please try again or reply to the reminder email.</p>');}
}
