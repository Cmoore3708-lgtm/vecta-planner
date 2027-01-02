// One shared supplier attempt per job and technical question, including unsuccessful answers.
import {createHash,randomUUID} from 'node:crypto';
import {databaseEnvironment} from '../api/_database-environment.js';

const attemptKey=(job,request)=>'job_haynes:'+createHash('sha256').update(JSON.stringify([job,request])).digest('hex');
export async function readJobHaynesReply(job,request){
 const env=databaseEnvironment({requireService:true});
 const response=await fetch(env.url+'/rest/v1/workshop_settings?id=eq.'+attemptKey(job,request)+'&select=value',{headers:{apikey:env.serviceKey,Authorization:'Bearer '+env.serviceKey},signal:AbortSignal.timeout(6000)});
 if(!response.ok)throw Error('Haynes attempt storage unavailable');
 return (await response.json())[0]?.value?.reply;
}

export async function jobHaynesAttempt(job,request,retry,lookup){
 try{
  const env=databaseEnvironment({requireService:true});
  const key=attemptKey(job,request);
  const base=env.url+'/rest/v1/workshop_settings';
  const filter='?id=eq.'+key;
  async function db(query,method='GET',body){
   const response=await fetch(base+query,{method,headers:{apikey:env.serviceKey,Authorization:'Bearer '+env.serviceKey,'Content-Type':'application/json',Prefer:'resolution=ignore-duplicates,return=representation'},body:body&&JSON.stringify(body),signal:AbortSignal.timeout(6000)});
   if(!response.ok)throw Error('Haynes attempt storage unavailable');
   return response.json();
  }
  const read=async()=>(await db(filter+'&select=value'))[0]?.value;
  const write=async(previous,value)=>{
   const body={value,updated_at:new Date().toISOString()};
   const rows=previous?await db(filter+'&value->>revision=eq.'+previous.revision,'PATCH',body):await db('?on_conflict=id','POST',{id:key,...body});
   return rows[0]?.value;
  };
  const answer=value=>value?.reply||(Date.now()-value?.started<100000?{status:'PENDING'}:{status:'UNAVAILABLE'});
  let record=await read();
  const pending=record?.reply?.status==='PENDING';
  if(record&&!pending&&(!retry||answer(record).status==='PENDING'))return answer(record);
  if(pending&&!record.reply.id)return {status:'UNAVAILABLE'};
  if(!pending){
   const claim=await write(record,{revision:randomUUID(),started:Date.now()});
   if(!claim)return answer(await read());
   record=claim;
  }
  let reply;
  try{reply=await lookup(request,record.reply?.id);}catch{reply={status:'UNAVAILABLE'};}
  if(reply.status==='PENDING'&&!reply.id)reply={status:'UNAVAILABLE'};
  if(pending&&reply.status==='PENDING')return reply;
  const saved=await write(record,{revision:randomUUID(),reply});
  return answer(saved||await read());
 }catch{return {status:'UNAVAILABLE'};}
}
