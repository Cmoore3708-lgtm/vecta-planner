import {databaseEnvironment} from '../api/_database-environment.js';

export const serviceSheetScope=value=>['full','interim','ev'].includes(value)?value:'';
export const hasServiceParts=(data,registration,scope)=>
 data?.vehicle?.registration===registration&&/^mp_\d+$/.test(data.period||'')&&!!data.schedule&&
 Array.isArray(data.parts)&&(data.parts.length>0||scope==='ev');

// The job's authoritative parts and schedule are not a time-limited relay
// cache. No working copy or intermediate supplier menus are written here.
export const jobServiceParts=(job,registration,scope)=>jobServiceSnapshot('job_service_parts',job,registration,scope);
export const jobServiceInterval=(job,registration,scope)=>jobServiceSnapshot('job_service_interval',job,registration,scope);
function jobServiceSnapshot(prefix,job,registration,scope){
 const {url,serviceKey}=databaseEnvironment({requireService:true});
 const id=prefix+':'+job+':'+registration+':'+scope;
 const base=url+'/rest/v1/workshop_settings',filter='?id=eq.'+encodeURIComponent(id);
 async function db(query,options={}){
  const headers={apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json',...options.headers};
  const response=await fetch(base+query,{...options,headers,signal:AbortSignal.timeout(6000)});
  if(!response.ok)throw Error('Saved service parts unavailable');
  return response.json();
 }
 async function read(){return (await db(filter+'&select=value,updated_at'))[0];}
 async function save(previous,value){
  const write={value,updated_at:new Date().toISOString()};
  const rows=previous
   ?await db(filter+'&updated_at=eq.'+encodeURIComponent(previous.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(write)})
   :await db('?on_conflict=id',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({id,...write})});
  return rows[0]||await read();
 }
 return {read,save};
}
