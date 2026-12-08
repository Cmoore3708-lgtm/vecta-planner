import {createCipheriv,createDecipheriv,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {databaseEnvironment} from '../api/_database-environment.js';
import {sameOriginRequest,workshopLoginRole} from './workshop-access.js';

const labels=Object.freeze({'brake-fluid':'Brake fluid','fuel-filter':'Fuel filter','spark-plugs':'Spark plugs','timing-belt':'Timing belt','cabin-filter':'Cabin filter','air-filter':'Air filter',coolant:'Coolant','gearbox-fluid':'Gearbox fluid','auxiliary-belt':'Auxiliary belt',tyres:'Tyres','brake-pads':'Brake pads','brake-discs':'Brake discs',wipers:'Wipers',battery:'Battery'});
const uuid=/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;
const plate=value=>typeof value==='string'?value.replace(/\s/g,'').toUpperCase():'';
const fail=(status,message)=>Object.assign(new Error(message),{httpStatus:status});
const conflict=()=>fail(409,'Recommended work has changed. Reopen the job and try again.');
const validPlate=value=>typeof value==='string'&&value.length<=16&&/^[A-Z0-9]{2,8}$/.test(plate(value));

function privateRowAccess(secret,reg){
 const privateKey=kind=>createHmac('sha256',secret).update('vecta-workshop-recommendations-v1:'+kind).digest();
 const key=privateKey('payload');
 const prefix='rw1:'+createHmac('sha256',privateKey('vehicle')).update(reg).digest('hex')+':';
 const jobRowId=jobId=>prefix+createHmac('sha256',privateKey('job')).update(jobId).digest('hex');
 function seal(id,data){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(id+'|'+data.version));
  const bytes=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()]);
  return {version:data.version,ciphertext:Buffer.concat([iv,cipher.getAuthTag(),bytes]).toString('base64url')};
 }
 function open(row){
  const {id,value}=row,bytes=Buffer.from(value.ciphertext,'base64url');
  const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
  decipher.setAAD(Buffer.from(id+'|'+value.version));
  decipher.setAuthTag(bytes.subarray(12,28));
  const data=JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]).toString('utf8'));
  if(value.version!==data.version||!Number.isSafeInteger(data.version)||data.version<1||
   !uuid.test(data.jobId)||id!==jobRowId(data.jobId)||!Array.isArray(data.items))throw Error('Invalid recommended work record');
  return data;
 }
 return {prefix,jobRowId,seal,open};
}
function makeDb({url,key},fetcher){
 return async (table,params,method='GET',body,prefer)=>{
  const response=await fetcher(url+'/rest/v1/'+table+'?'+new URLSearchParams(params),{
   method,headers:{apikey:key,Authorization:'Bearer '+key,Accept:'application/json','Content-Type':'application/json',...(prefer?{Prefer:prefer}:{})},
   ...(body?{body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(8000),
  });
  if(!response.ok)throw Error('Workshop recommendations database operation failed');
  const rows=await response.json();
  if(!Array.isArray(rows))throw Error('Invalid recommended work result');
  return rows;
 };
}
function recommendationsHistory(records){
 const latest={};
 const localDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
 for(const {jobId,items} of records)for(const item of items){
  if(item.state!=='completed'||!item.completedAt||!Number.isSafeInteger(item.completedMileage))continue;
  const old=latest[item.key];
  if(old&&old.completedAt>=item.completedAt)continue;
  latest[item.key]={completedAt:item.completedAt,mileage:item.completedMileage,jobId};
 }
 return Object.fromEntries(Object.entries(latest).map(([key,{completedAt,mileage,jobId}])=>{
  const [day,month,year]=localDate.format(new Date(completedAt)).split('/');
  return [key,{date:[year,month,day].join('-'),mileage,jobId}];
 }));
}
async function knownDecisions(db,items,job,reg){
 const jobId=job.id;
 const ids=items.filter(item=>item.state!=='completed').map(item=>item.approvalId).filter(id=>uuid.test(id));
 if(!ids.length)return {};
 const rows=await db('additional_work_approvals',{select:'id,registration,status,progress_review_state,progress_booking_date,customer_email,customer_phone,expires_at',id:'in.('+ids.join(',')+')',job_id:'eq.'+jobId});
 const result={};
 for(const row of rows){
  if(!ids.includes(row.id)||plate(row.registration)!==reg||row.progress_booking_date!==job.booking_date)continue;
  const email=value=>String(value||'').trim().toLowerCase(),phone=value=>String(value||'').replace(/\D/g,'');
  // Drafts may be created before the contact is known. Published decisions
  // must still bind to the current job recipient and visit, just like quotes.
  const draft=row.progress_review_state==='draft';
  if((!draft||email(row.customer_email))&&email(row.customer_email)!==email(job.customer_email)||
    (!draft||phone(row.customer_phone))&&row.customer_phone!=null&&phone(row.customer_phone)!==phone(job.customer_phone))continue;
  if(!draft&&row.status==='pending'&&row.expires_at&&Date.parse(row.expires_at)<=Date.now())continue;
  if(row.progress_review_state==='draft'&&row.status==='pending')result[row.id]='draft';
  if(row.progress_review_state==='sent'&&['pending','approved','declined'].includes(row.status))
   result[row.id]=row.status==='pending'?'awaiting':row.status;
 }
 return result;
}
function showItems(items,decisions){
 return items.map(({key,label,reason,state,approvalId,updatedAt,completedAt,completedMileage})=>({
  key,label,reason,state:state==='completed'?state:(decisions[approvalId]||state),approvalId,updatedAt,
  ...(state==='completed'?{completedAt,completedMileage}:{})
 }));
}
function updateItem(items,input,linked,role,stamp,newId){
 const {key,action}=input;
 if(typeof key!=='string'||!Object.hasOwn(labels,key)||!['check','defer','approve','decline','complete'].includes(action))
  throw fail(400,'Choose a valid component and action.');
 if(['approve','decline'].includes(action)&&role!=='manager')throw fail(403,'Manager sign-in is required for customer decisions.');
 const previous=items.find(item=>item.key===key), online=linked[previous?.approvalId],state=online||previous?.state;
 if(previous?.state==='completed')throw fail(409,'This work has already been completed.');
 if(input.reason!==undefined&&(typeof input.reason!=='string'||/[\u0000-\u001f\u007f<>]/u.test(input.reason)||input.reason.length>240))
  throw fail(400,'Enter a plain-text reason of up to 240 characters.');
 const reason=(['check','defer'].includes(action)?input.reason?.trim():'')||previous?.reason||'';
 if(action==='check'&&(!reason||!['checked','deferred',undefined].includes(state)))
  throw fail(!reason?400:409,!reason?'Enter why this work is needed.':'This work is already in review.');
 if(action==='defer'&&!reason)throw fail(400,'Enter why this recommendation is being deferred.');
 if(action==='defer'&&!['checked','deferred',undefined].includes(state))throw fail(409,'This work is already in review.');
 if(['approve','decline'].includes(action)&&(!previous||online||state!=='checked'))
  throw fail(409,'Record a decision only for checked work without an online approval.');
 if(action==='complete'&&state!=='approved')throw fail(409,'The customer must approve this work before it can be completed.');
 if(action==='complete'&&(!Number.isSafeInteger(input.mileage)||input.mileage<1||input.mileage>9999999))
  throw fail(400,'Enter and confirm the current odometer mileage.');
 const item={key,label:labels[key],reason,approvalId:previous?.approvalId||newId(),
  state:{check:'checked',defer:'deferred',approve:'approved',decline:'declined',complete:'completed'}[action],updatedAt:stamp,updatedByRole:role};
 if(action==='complete')Object.assign(item,{completedAt:stamp,completedMileage:input.mileage,completedByRole:role});
 return [...items.filter(old=>old.key!==key),item];
}

export function createWorkshopRecommendations({login=workshopLoginRole,environment=databaseEnvironment,fetcher=fetch,now=()=>new Date(),newId=randomUUID}={}){
 return async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return res.status(405).json({error:'Method not allowed'});}
  try{
   if(!sameOriginRequest(req))throw fail(403,'Use Workshop Pro.');
   const role=await login(req,res);
   if(!role)return;
   if(!['manager','mechanic'].includes(role))throw fail(403,'Workshop sign-in required.');
   const {job:rawId,reg:rawReg}=req.query||{};
   if(typeof rawId!=='string'||!uuid.test(rawId)||!validPlate(rawReg))throw fail(400,'Choose a saved job and registration.');
   const jobId=rawId.toLowerCase(),reg=plate(rawReg),env=environment({requireService:true}),db=makeDb(env,fetcher);
   const [job]=await db('jobs',{select:'id,registration,status,booking_date,customer_email,customer_phone',id:'eq.'+jobId,limit:1});
   if(job?.id!==jobId||plate(job?.registration)!==reg||['cancelled','canceled','deleted'].includes(job?.status))
    throw fail(404,'The job and vehicle could not be verified.');
   const {prefix,jobRowId,seal,open}=privateRowAccess(process.env.VECTA_RECOMMENDATIONS_SECRET||env.key,reg),id=jobRowId(jobId);
   const [row]=await db('workshop_settings',{select:'id,value',id:'eq.'+id,limit:1});
   let data=row?open(row):{jobId,version:0,items:[]};
   const decisions=await knownDecisions(db,data.items,job,reg);
   const rows=[];
   for(let offset=0;;offset+=200){
    const batch=await db('workshop_settings',{select:'id,value',id:'like.'+prefix+'*',order:'id.asc',limit:200,offset});
    rows.push(...batch.filter(entry=>entry.id!==id).map(open));
    if(batch.length<200)break;
   }
   if(req.method==='POST'){
    const input=req.body;
    if(!input||typeof input!=='object'||Array.isArray(input)||!Number.isSafeInteger(input.version)||input.version<0)
     throw fail(400,'A current recommended-work version is required.');
    if(Object.keys(input).some(key=>!['version','key','action','reason','mileage'].includes(key)))throw fail(400,'Unexpected recommended-work fields.');
    if(data.version!==input.version)throw conflict();
    const stamp=now().toISOString(),items=updateItem(data.items,input,decisions,role,stamp,newId);
    const next={jobId,version:data.version+1,items},value=seal(id,next);
    const saved=row?await db('workshop_settings',{id:'eq.'+id,'value->>version':'eq.'+data.version},
     'PATCH',{value,updated_at:stamp},'return=representation'):
     await db('workshop_settings',{on_conflict:'id'},'POST',{id,value,updated_at:stamp},'resolution=ignore-duplicates,return=representation');
    if(saved.length!==1)throw conflict();
    data=next;
   }
   return res.status(200).json({status:'OK',role,version:data.version,items:showItems(data.items,decisions),history:recommendationsHistory([...rows,data])});
  }catch(error){
   return res.status(error.httpStatus||500).json({error:error.httpStatus?error.message:'Recommended work is unavailable. Try again.'});
  }
 };
}
export default createWorkshopRecommendations();
