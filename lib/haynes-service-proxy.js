import {jobHaynesAttempt} from './job-haynes-attempt.js';
import { serviceRequest,serviceResult } from './haynes-service.js';
import {requireWorkshopLogin} from './workshop-access.js';
const endpoint='https://brqsejjykrubxuofavuu.supabase.co/functions/v1/haynes-service-relay';
const relayId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(!['preview','production'].includes(process.env.VERCEL_ENV))return res.status(404).json({status:'DISABLED'});
 if(req.method!=='GET')return res.status(405).json({status:'METHOD_NOT_ALLOWED'});
 if(!await requireWorkshopLogin(req,res))return;
 let request;try{const choices=req.query.menuChoices?JSON.parse(String(req.query.menuChoices)):[];request=serviceRequest({registration:req.query.reg,purpose:req.query.purpose==='indicator-reset'?'indicator-reset':undefined,mileage:req.query.purpose==='indicator-reset'?1:req.query.mileage,period:req.query.period,system:req.query.system,scheduleMode:req.query.scheduleMode,menuFlow:req.query.menuFlow,menuChoices:choices});}catch{return res.status(400).json({status:'INVALID_REQUEST'});}
 if(req.query.job){
  if(!/^[-\w]{1,120}$/.test(req.query.job))return res.status(400).json({status:'INVALID_REQUEST'});
  return res.json(await jobHaynesAttempt(req.query.job,request,req.query.retry==='1',lookupService));
 }
 return res.status(200).json(await lookupService(request,req.query.id));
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
