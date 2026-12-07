import {uuid} from './job-progress.js';
import {garageFail as fail,garageRead as read} from './customer-garage-auth.js';

const rpc=(db,name,body)=>db('rpc/vecta_loyalty_'+name,{method:'POST',body:JSON.stringify(body)});

export async function loyaltyBalance(db,account){
 return rpc(db,'balance',{p_account:account.id});
}

export async function loyaltyJob(db,jobId,pence,account=null){
 if(!uuid.test(String(jobId||'')))return {eligible:false};
 if(pence!=null&&(!Number.isSafeInteger(pence)||pence<0||pence>100000000))throw fail('Enter a valid amount.');
 const result=await rpc(db,'job',{p_job:jobId,p_account:account?.id||null,p_pence:pence??null});
 if(result.error)throw fail(result.error,409);
 if(!result.eligible&&pence!=null)throw fail('Loyalty can only be used against an eligible personal booking before invoicing.',409);
 return result;
}

export async function loyaltyBookingReceipt(db,account,requestId,pence){
 if(!uuid.test(String(requestId||'')))throw fail('The booking reference could not be verified.');
 const [request]=await read(db,'website_booking_requests',{id:'eq.'+requestId,select:'job_id,email,status',limit:1});
 if(!request?.job_id||String(request.email||'').trim().toLowerCase()!==account.email.toLowerCase()||
    !['awaiting_review','contacted','booked','confirmed'].includes(request.status))throw fail('Open your own booking to use your bonus.',404);
 return loyaltyJob(db,request.job_id,pence,account);
}

export async function loyaltyEnabled(db){
 const [setting]=await read(db,'workshop_settings',{id:'eq.customer_loyalty_v1',select:'value',limit:1});
 return setting?.value?.redemption_enabled===true;
}
