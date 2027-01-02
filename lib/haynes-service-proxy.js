import {hasServiceParts,jobServiceParts,jobServiceInterval,serviceSheetScope} from './job-service-parts.js';
import {normaliseReg,validReg} from './haynes-vehicle.js';
import {jobHaynesAttempt,readJobHaynesReply} from './job-haynes-attempt.js';
import {confirmedHaynesMenuInterval,haynesServiceInterval,savedHaynesMenuInterval} from './haynes-service-interval.js';
import { serviceRequest,serviceResult } from './haynes-service.js';
import {requireWorkshopLogin,sameOriginRequest} from './workshop-access.js';
const endpoint='https://brqsejjykrubxuofavuu.supabase.co/functions/v1/haynes-service-relay';
const periodMiles=period=>Number(period.label.split(' ')[0].replace(/,/g,''));
const relayId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!['preview','production'].includes(process.env.VERCEL_ENV))return res.status(404).json({status:'DISABLED'});
 if(req.method!=='GET')return res.status(405).json({status:'METHOD_NOT_ALLOWED'});
 if(!await requireWorkshopLogin(req,res))return;
 const reg=normaliseReg(req.query.reg),job=String(req.query.job||''),scope=serviceSheetScope(req.query.sheet);
 if((job&&!/^[-\w]{1,120}$/.test(job))||(req.query.sheet&&(!scope||!job||req.query.purpose||!validReg(reg))))return res.status(400).json({status:'INVALID_REQUEST'});
 if(scope&&!sameOriginRequest(req))return res.status(403).json({status:'UNAUTHORISED'});
 try{
  const store=scope?jobServiceParts(job,reg,scope):null,saved=store&&await store.read();
  const intervalNotice=(interval,mileage)=>interval?{service_interval_miles:interval,service_interval_mileage:mileage,service_interval_registration:reg,service_interval_job:job}:{};
  const savedNotice=async()=>{
   if(scope!=='full')return {};
   try{const row=await jobServiceInterval(job,reg,scope).read(),value=row?.value;return intervalNotice(savedHaynesMenuInterval(value,reg,value?.mileage,job),value?.mileage);}catch{return {};}
  };
  const pinned=async row=>{
   const interval=scope==='full'?haynesServiceInterval(row.value,reg,row.value.mileage):null;
   return {status:'MATCHED',result:row.value,pinned:true,...(interval?intervalNotice(interval,row.value.mileage):await savedNotice())};
  };
  if(hasServiceParts(saved?.value,reg,scope)&&(req.query.refresh!=='1'||req.query.saved_only==='1'))return res.json(await pinned(saved));
  if(req.query.saved_only==='1')return res.json({status:'NOT_FOUND',...await savedNotice()});
  let request;
  try{const choices=req.query.menuChoices?JSON.parse(String(req.query.menuChoices)):[];request=serviceRequest({registration:reg,purpose:req.query.purpose==='indicator-reset'?'indicator-reset':undefined,mileage:req.query.purpose==='indicator-reset'?1:req.query.mileage,period:req.query.period,system:req.query.system,scheduleMode:req.query.scheduleMode,menuFlow:req.query.menuFlow,menuChoices:choices});}
  catch{return res.status(400).json({status:'INVALID_REQUEST'});}
  if(!job)return res.status(200).json(await lookupService(request,req.query.id));
  const reply=await jobHaynesAttempt(job,request,req.query.retry==='1',lookupService);
  if(scope==='full'&&reply.status==='MATCHED'&&reply.result?.kind==='menu_choice'){
   // Independent of the parts-sheet pin, save only structured UK schedule
   // evidence verified against the worker's preceding exact job replies.
   try{
    const interval=await confirmedHaynesMenuInterval(reply.result,request,prefix=>readJobHaynesReply(job,prefix));
    if(interval){const intervalStore=jobServiceInterval(job,reg,scope),previous=await intervalStore.read();const row=await intervalStore.save(previous,{...interval,job_id:job,scope});Object.assign(reply,intervalNotice(savedHaynesMenuInterval(row?.value,reg,request.mileage,job),request.mileage));}
   }catch{/* A failed interval save must not block existing service paperwork. */}
  }
  if(store&&reply.status==='MATCHED'&&hasServiceParts(reply.result,reg,scope)){
   // Old non-guided clients may first receive another period before choosing
   // the interval for their mileage. Do not lock that transitional answer.
   const mileagePeriod=!request.period&&!request.menuFlow&&reply.result.periods
    .slice().sort((a,b)=>periodMiles(a)-periodMiles(b)).find(p=>periodMiles(p)>=request.mileage);
   if(!mileagePeriod||mileagePeriod.id===reply.result.period){
    const row=await store.save(saved,reply.result);
    if(!hasServiceParts(row?.value,reg,scope))return res.json({status:'UNAVAILABLE'});
    return res.json(await pinned(row));
   }
  }
  return res.json(reply);
 }catch{return res.json({status:'UNAVAILABLE'});}
}
export async function lookupService(request,id){
 const token=process.env.HAYNES_RELAY_SITE_TOKEN;if(!/^[a-f0-9]{64}$/.test(token||''))return {status:'NOT_CONFIGURED'};
 try{
 const response=await fetch(endpoint,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(id?{action:'poll',id}:{action:'enqueue',request}),signal:AbortSignal.timeout(10000)});
 const data=await response.json();
 if(!response.ok)throw Error('Relay');
 if(data.status==='SCHEDULE_REQUIRED'&&data.result?.reason==='WORKER_UPDATE_REQUIRED')return {status:'WORKER_UPDATE_REQUIRED'};
 if(data.status==='MATCHED')return {status:'MATCHED',result:serviceResult(data.result,request)};
 if(data.status==='PENDING'){
  // A successful poll is already tied to this queued job; the relay's poll
  // response does not echo its ID. Only enqueue must return a new one.
  const pendingId=id||data.id;
  return relayId(pendingId)?{status:'PENDING',id:pendingId}:{status:'UNAVAILABLE'};
 }
 return {status:['WORKER_UPDATE_REQUIRED','OFFLINE','BUSY','DAILY_LIMIT','LOGIN_REQUIRED','VERIFICATION_REQUIRED','SCHEDULE_REQUIRED','AMBIGUOUS'].includes(data.status)?data.status:'UNAVAILABLE'};
 }catch{return {status:'UNAVAILABLE'};}
}
