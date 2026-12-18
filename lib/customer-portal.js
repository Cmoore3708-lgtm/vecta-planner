import '../public/js/vecta-booking-rules.js';
import {bonusPence,invoiceBonusPence,lineMix} from './loyalty-earning.js';
import {hasCombinedServiceMot} from './booking-input.js';
import {uuid,londonDay,trackable,cancelledPortalReplyJob,verifyProgressToken,claimMatchesJob,progressSecret,requestProgressSecret,requestProgressJob} from './job-progress.js';
import {approvalAccess} from './progress-approvals.js';
import {mechanicApprovalSummary,forwardedQuoteChanges,customerGrossPence,customerEstimateText} from './approved-work.js';
import {imageUrl} from './haynes-vehicle.js';
import {sendPortalPush} from '../api/_push.js';
import {sendCustomerPortalAlerts,portalAlertReceipts} from './portal-message-alerts.js';
import {acknowledgePortalMessages,validateAcknowledgementIds} from './workshop-read-state.js';
const fail=(message,status=400)=>Object.assign(Error(message),{status});
const normalise=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const email=value=>String(value||'').trim().toLowerCase();
const read=(db,table,params)=>db(table+'?'+new URLSearchParams(params));
const cancelled=record=>['cancelled','canceled'].includes(record?.status);
// Cancellation closes actions, but the same private link retains its receipt.
const readable=job=>trackable(cancelled(job)?{...job,status:'booked'}:job);
const bindingJob=job=>cancelled(job)?{...job,status:'booked'}:job;
export const stripPrices=message=>mechanicApprovalSummary({message}).message;
export function customerWork(value){return globalThis.VectaBookingRules.customerBrakeFluidWork(value)
  .replace(/(replace if due\.)[ \t]+If service history is unclear, contact the customer first\./gi,'$1')
  .replace(/^[ \t]*We will confirm the price before fitting\. Obtain price approval before replacement\.[ \t]*\r?$/gm,'')
  .replace(/(^Tyre:[^\n]*?) Last checked \d{1,2}\/\d{1,2}\/\d{4}\. Confirm price and availability before ordering\./gim,'$1').split(/\n\s*\n/).filter(section=>!/(?:^|\n)\s*(?:Service (?:guide price|price agreed):|Quote:\s*[\da-f-]{36}|Oil specification:|Guide price — includes estimated parts costs\.)/im.test(section)&&!/(?:GSF vehicle-applied oil recommendation|\[[A-Z0-9-]+\]\s*(?:·|×)|\bRequired\s+\d+(?:\.\d+)?L;\s*charged\s+\d+)/i.test(section)).join('\n\n').replace(/\[\[VECTA_[\s\S]*?\]\]/g,'').trim();}
export async function portalAccess(db,token,now=Date.now()){
 let job=null,request=null;
 if(typeof token!=='string')throw fail('Open your personalised portal link.',404);
 if(token.startsWith('approval.'))({job}=await approvalAccess(db,token,now,{allowCancelled:true}));
 else if(token.startsWith('request.')){
  const claim=verifyProgressToken(token.slice(8),requestProgressSecret(),now,{deferExpiryToJob:true});
  if(!claim)throw fail('This portal link is unavailable.',404);
  [request]=await read(db,'website_booking_requests',{id:'eq.'+claim.id,select:'*',limit:1});
  if(!request||!['awaiting_review','contacted','booked','confirmed','cancelled','canceled'].includes(request.status))throw fail('This portal link is unavailable.',404);
  if(request.job_id)[job]=await read(db,'jobs',{id:'eq.'+request.job_id,select:'*',limit:1});
  if(request.job_id&&!job)throw fail('This portal link is unavailable.',404);
  if(job&&(!readable(job)&&!(job.status==='provisional'&&!job.archived&&['awaiting_review','contacted'].includes(request.status))))throw fail('This portal link is unavailable.',404);
  if(job&&(normalise(job.registration)!==normalise(request.registration)||email(job.customer_email)!==email(request.email)))throw fail('Please use your latest booking email.',404);
  const binding={...requestProgressJob(request),status:'booked',booking_date:job?.booking_date||request.confirmed_date||request.preferred_date_1};
  if(!claimMatchesJob(claim,binding,now))throw fail('This portal link is unavailable.',404);
 }else{
  const claim=verifyProgressToken(token,progressSecret(),now,{deferExpiryToJob:true});
  if(!claim)throw fail('This portal link is unavailable.',404);
  [job]=await read(db,'jobs',{id:'eq.'+claim.id,select:'*',limit:1});
  if(!job||!claimMatchesJob(claim,bindingJob(job),now))throw fail('This portal link is unavailable.',404);
 }
 if(job&&!request){
  const [candidate]=await read(db,'website_booking_requests',{job_id:'eq.'+job.id,select:'*',order:'created_at.asc',limit:1});
  if(candidate&&normalise(candidate.registration)===normalise(job.registration)&&email(candidate.email)===email(job.customer_email))request=candidate;
 }
 return {job,request};
}
function recordFor(context){return context.job||{...context.request,...requestProgressJob(context.request),customer_preferences:context.request.customer_preferences};}
export function bookingRules(context,now=Date.now()){
 const record=recordFor(context),day=record.booking_date,today=londonDay(now);
 // Website workshop starts can move without changing customer arrival.
 // For old jobs, retain the former fixed appointment, or prefer the actual
 // website request over a captured fallback when one exists.
 const fixedTime=record.status!=='provisional'&&/\[\[VECTA_BOOKING_TIME:fixed\]\]/.test(record.customer_note||'')?context.job?.drop_time:null;
 const saved=context.job?.website_arrival_time;
 const time=String((context.job?.website_arrival_fixed?saved:null)||(!saved?fixedTime:null)||context.request?.confirmed_time||saved||record.drop_time||'08:00').slice(0,5);
 // Convert London wall time with Intl (handles British Summer Time).
 const wall=Date.parse(day+'T'+time+':00Z');
 const london=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',hourCycle:'h23'}).format(new Date(wall));
 const offset=((Number(london)-new Date(wall).getUTCHours()+24)%24)*3600000;
 const starts=wall-offset,closed=cancelled(record)||['work_complete','ready_to_invoice','completed','invoiced','invoice_created'].includes(record.status)||record.archived;
 return {booking_date:day,booking_time:time,cancellation_deadline:new Date(starts-86400000).toISOString(),can_cancel:!closed&&record.status!=='in_progress'&&now<=starts-86400000,can_amend:!closed&&record.status!=='in_progress'&&day>today,can_message:!cancelled(record),cancelled:cancelled(record),images_allowed:!cancelled(record)&&day===today};
}
function eventParams(context){
 const record=recordFor(context),params={registration:'eq.'+normalise(record.registration),customer_email:'eq.'+email(record.customer_email)};
 if(context.job&&context.request)params.or='(job_id.eq.'+context.job.id+',request_id.eq.'+context.request.id+')';
 else params[context.job?'job_id':'request_id']='eq.'+(context.job?.id||context.request.id);
 return params;
}
function publicEvent(row,mechanic=false,staff=false,record={}){
 const details={...row.details};
 if(row.kind==='correspondence'&&row.dedupe_key?.startsWith('email:portal-confirmation:'))details.booking_confirmation=true;
 if(details.work_required)details.work_required=customerWork(details.work_required);
 return {id:row.id,vehicle:mechanic?stripPrices(record.vehicle||''):(record.vehicle||''),customer_name:mechanic?stripPrices(record.customer_name||'The customer'):(record.customer_name||'The customer'),...(mechanic&&Array.isArray(details.parts)?{parts:details.parts.map(part=>({description:stripPrices(part.description),quantity:part.quantity}))}:{}),seq:row.seq,kind:row.kind,actor:row.actor,...(staff?{read_at:row[mechanic?'mechanic_read_at':'manager_read_at']||null,acknowledged_at:row[mechanic?'mechanic_acknowledged_at':'manager_acknowledged_at']||null}:{}),...(mechanic&&details.status?{decision:details.status}:{}),...(mechanic&&details.preferences?{authorised:details.preferences.serious_repairs==='change_parts'}:{}),...(mechanic&&details.customer_reply?{reply:stripPrices(details.customer_reply)}:{}),message:mechanic?stripPrices(row.mechanic_message||row.message):row.message,created_at:row.created_at,forwarded:!!row.mechanic_at,
  ...(mechanic?{}:{details}),...(row.job_id?{job_id:row.job_id}:{}),registration:row.registration};
}
// A saved model illustration is available before the booking day. This only
// reads cached artwork; workshop progress scenes retain their own date gate.
async function bookingArtwork(db,registration){
 const empty={image_url:'',image_colour:''},reg=normalise(registration);
 if(!/^[A-Z0-9]{2,8}$/.test(reg))return empty;
 try{
  const rows=await read(db,'workshop_settings',{id:'in.(vehicle_artwork:'+reg+',vehicle_colour:'+reg+')',select:'id,value',limit:2});
  const artwork=rows.find(row=>row.id==='vehicle_artwork:'+reg)?.value;
  const colour=rows.find(row=>row.id==='vehicle_colour:'+reg)?.value?.colour||artwork?.colour||'';
  return {image_url:imageUrl(artwork?.imageUrl),image_colour:typeof colour==='string'?colour.slice(0,40):''};
 }catch{return empty;}
}
const signedServicePrice=/^Service (?:guide price|price agreed): £([\d,]+(?:\.\d{1,2})?) (?:estimated )?including VAT\./im;
const pendingServicePrice=/^Service price to be confirmed\.$/im;
function legacyMotOnlyEstimate(request){
 const types=request?.job_types||[],work=String(request?.work_required||'');
 if(request?.customer_preferences?.mot_package_pence||!hasCombinedServiceMot(types)||signedServicePrice.test(work)||!/^Booking guide total:/im.test(work))return false;
 const valet=types.some(t=>/^mini valet$/i.test(t))||/^Mini valet(?: · £30 including VAT:.*)?$/im.test(work);
 return Number(request.approximate_cost)===(valet?95:65);
}
const tyreQuote=/^(?:Saved guide price|Fully fitted price):\s*£[\d,.]+ per tyre;\s*£([\d,]+(?:\.\d{1,2})?) total including VAT\./im;
function tyreQuotePence(request){
 const tyre=String(request?.work_required||'').match(tyreQuote);
 return tyre?Math.round(Number(tyre[1].replace(/,/g,''))*100):null;
}
function bookingTotalPence({request,job}){
 // Website requests store the service/MOT/valet subtotal. The tyre quote
 // is saved separately in the original booking description, including on older requests.
 let total=customerGrossPence(job||{});
 if(request){
  const subtotal=customerGrossPence({amount_quoted:request.approximate_cost});
  const tyre=tyreQuotePence(request);
  if(subtotal!=null||tyre!==null)total=(subtotal||0)-(legacyMotOnlyEstimate(request)?500:0)+(tyre||0);
 }
 return total;
}
export function bookingIsTyreOnly({job,request}){
 const saved=String(job?.job_type||'').trim();
 const types=saved&&job?.status!=='provisional'?saved.split(/\s*(?:\|\||,)\s*/):
  Array.isArray(request?.job_types)&&request.job_types.length?request.job_types:saved.split(/\s*(?:\|\||,)\s*/);
 if(types.length!==1||!/^tyres?$/i.test(String(types[0]).trim()))return false;
 const marker=String(job?.customer_note||'').match(/\[\[VECTA_PRIVATE_PRICING:([^\]]*)\]\]/);
 if(marker){
  try{
   const lines=JSON.parse(decodeURIComponent(marker[1]));
   if(Array.isArray(lines)){
    const quoted=customerGrossPence(job||{})||0;
    const mix=lineMix(lines.map(line=>({...line,amount:line.price,vat_mode:job.vat_mode})),job,quoted);
    if(mix.tyres>0&&mix.tyres<mix.gross)return false;
   }
  }catch{}
 }
 return true;
}
function bookingEarningMix({job,request},gross,useBooking){
 const quote=tyreQuotePence(request);
 if(useBooking&&quote!==null&&quote<=gross)return {gross,tyres:quote};
 const marker=String(job?.customer_note||'').match(/\[\[VECTA_PRIVATE_PRICING:([^\]]*)\]\]/);
 if(marker){
  try{
   const lines=JSON.parse(decodeURIComponent(marker[1]));
   if(Array.isArray(lines)){
    const mix=lineMix(lines.map(line=>({...line,amount:line.price,vat_mode:job.vat_mode})),job,gross);
    if(mix.tyres>0)return mix;
   }
  }catch{}
 }
 const types=Array.isArray(request?.job_types)&&request.job_types.length?request.job_types:String(job?.job_type||'').split(/\s*(?:\|\||,)\s*/);
 const tyre=types.some(t=>/^tyres?$/i.test(t));
 if(bookingIsTyreOnly({job,request}))return {gross,tyres:gross};
 if(tyre)return null; // Don't promise 5% on a mixed quote without a separate tyre price.
 return {gross,tyres:0};
}
function bookingEarning(context){
 const {job,request}=context;
 const jobTotal=customerGrossPence(job||{}),requestTotal=customerGrossPence({amount_quoted:request?.approximate_cost});
 const requestGross=request?bookingTotalPence(context):null;
 const useBooking=!!request&&(!job||job.status==='provisional'||jobTotal===null||jobTotal===requestTotal||jobTotal===requestGross);
 const gross=useBooking?requestGross:jobTotal;
 if(!Number.isSafeInteger(gross)||gross<=0)return null;
 const mix=bookingEarningMix(context,gross,useBooking);
 return mix&&{...mix,paid:gross};
}
export function bookingBonusPence(context){
 const mix=bookingEarning(context);
 return mix?bonusPence(mix.gross,mix.tyres,mix.paid):null;
}
// Show a conditional estimate only when we can separate non-discountable
// work. This does not determine the discount or modify the saved quote.
export function estimatedBookingBonus(context,{heldPence=0,usablePence=heldPence,invoice=null}={}){
 if(invoice){
  const total=customerGrossPence({amount_quoted:invoice.total??invoice.amount});
  if(Number.isSafeInteger(total)&&total>=0)return {bonus_pence:invoiceBonusPence(invoice,context.job,total),basis:'invoice',credit_pence:0};
 }
 const {job,request}=context,types=request?.job_types||[],mix=bookingEarning(context);
 if(!mix)return {bonus_pence:null,basis:'before_credit',credit_pence:0};
 const gross=mix.paid;
 const fallback={bonus_pence:bonusPence(mix.gross,mix.tyres,gross),basis:'before_credit',credit_pence:0};
 if(!Number.isSafeInteger(heldPence)||heldPence<=0||!Number.isSafeInteger(usablePence)||usablePence<=0||portalBookingPrices(context).partial_estimate)return fallback;
 const work=[...(types||[]),job?.job_type||'',request?.work_required||'',job?.work_required||''].join(' ');
 // Leave ambiguous or explicitly exempt components out of a net estimate.
 if(job?.vat_mode==='no_vat'||/\b(?:disbursement|test fee|no vat|discount|credit note)\b/i.test(work.replace(/MOT \+ Service offer: £5 discount\./gi,'')))return fallback;
 const hasMot=types.some(t=>/^mot$/i.test(t))||/(?:^|\s|\|)M\.?O\.?T\.?(?:\s|$)/i.test(job?.job_type||'');
 const mot=request?.customer_preferences?.mot_package_pence;
 if(hasMot&&(!Number.isSafeInteger(mot)||mot<=0))return fallback;
 const eligible=gross-(hasMot?mot:0);
 const credit=Math.max(0,Math.min(heldPence,usablePence,eligible-1));
 return credit?{bonus_pence:bonusPence(mix.gross,mix.tyres,gross-credit),basis:'after_credit',credit_pence:credit}:fallback;
}
function portalBookingPrices(context){
 const {request,job}=context;
 const work=String(request?.work_required||job?.work_required||'');
 const types=request?.job_types||[];
 const interim=types.some(type=>/^(?:Interim Service|Oil & Filter Change)$/i.test(type))||/^(?:Interim Service|Oil & Filter Change)$/im.test(work);
 const signed=work.match(signedServicePrice);
 const unpriced=!signed&&(pendingServicePrice.test(work)||legacyMotOnlyEstimate(request));
 let service=signed?Number(signed[1].replace(/,/g,'')):null;
 if(interim&&service===null&&!unpriced&&/^Booking guide total:/im.test(work)&&request?.approximate_cost!=null){
  // The engine-size guide subtotal includes a combined MOT and any paid valet.
  const base=Number(request.approximate_cost)-(types.includes('MOT')?(request.customer_preferences?.mot_package_pence??6000)/100:0)-(types.some(t=>/^mini valet$/i.test(t))?30:0);
  if(base>0)service=base;
 }
 const jobTotal=customerGrossPence(job||{});
 const subtotal=customerGrossPence({amount_quoted:request?.approximate_cost});
 const useBooking=request&&(jobTotal===null||jobTotal===subtotal||job?.status==='provisional');
 const bookingPence=bookingTotalPence(context);
 const estimateRecord=useBooking?{amount_quoted:bookingPence===null?null:bookingPence/100,vat_mode:!request.customer_preferences?.mot_package_pence&&types.length===1&&/^MOT$/i.test(types[0])?'no_vat':'inc_vat'}:job||{};
 const pending=useBooking&&(unpriced||(interim&&service===null)||types.includes('Other')||(types.includes('Tyres')&&!/^(?:Saved guide price|Fully fitted price):/im.test(work)));
 const unpricedTyres=bookingIsTyreOnly(context)&&!(customerGrossPence(estimateRecord)>0)&&/^Price to be confirmed[.]?$/im.test(work);
 return {estimate:unpricedTyres?'To be confirmed':customerEstimateText(estimateRecord),partial_estimate:!!pending||unpricedTyres,
  interim_service_price:interim?(service===null?'To be confirmed':customerEstimateText({amount_quoted:service})):null};
}
export async function portalSnapshot(db,context,{before,mechanic=false,staff=false,now=Date.now()}={}){
 if(before!==undefined&&!/^\d{1,18}$/.test(String(before)))throw fail('Invalid history page.');
 const record=recordFor(context),params={...eventParams(context),select:'*',order:'seq.desc',limit:101};
 if(before)params.seq='lt.'+before;if(mechanic)params.mechanic_at='not.is.null';
 const rows=await read(db,'customer_portal_events',params),page=rows.slice(0,100);
 const original=context.request?.portal_original||record.portal_original||{created_at:context.request?.created_at||record.created_at,booking_date:record.booking_date,work_required:record.work_required,legacy:true};
 const prefs=globalThis.VectaBookingRules.customerPreferences(record);
 let approvals=[];
 if(context.job&&!mechanic&&!cancelled(record)){
  const list=await read(db,'additional_work_approvals',{job_id:'eq.'+record.id,progress_review_state:'eq.sent',select:'id,registration,customer_email,customer_phone,progress_booking_date,progress_message,progress_estimate_pence,status,expires_at',order:'created_at.asc',limit:100});
  approvals=list.filter(a=>normalise(a.registration)===normalise(record.registration)&&email(a.customer_email)===email(record.customer_email)&&a.progress_booking_date===record.booking_date&&(a.customer_phone==null||String(a.customer_phone).replace(/\D/g,'')===String(record.customer_phone||'').replace(/\D/g,''))).map(a=>({id:a.id,message:a.progress_message,estimated_pence:a.progress_estimate_pence,status:a.status==='pending'&&Date.parse(a.expires_at)<=now?'closed':a.status}));
 }
 let alerts=[];
 if(staff&&!mechanic&&context.job)try{alerts=await portalAlertReceipts(db,context.job,page);}catch{alerts=page.filter(e=>e.actor==='workshop'&&e.kind==='message').map(e=>({event_id:e.id,channels:{email:'unavailable',whatsapp:'unavailable'}}));}
 const artwork=!staff&&!mechanic?await bookingArtwork(db,record.registration):{};
 return {...(staff&&!mechanic?{alerts}:{}),booking:{...(mechanic?{}:{...portalBookingPrices(context),bonus_pence:bookingBonusPence(context),bonus_rate_percent:bookingIsTyreOnly(context)?2.5:null}),registration:record.registration,vehicle:record.vehicle,work_required:mechanic?stripPrices(customerWork(record.work_required)):customerWork(record.work_required),...bookingRules(context,now),...artwork},
  preferences:prefs,original:mechanic?null:{created_at:original.created_at||null,booking_date:original.booking_date,work_required:customerWork(original.work_required),legacy:original.legacy===true},
  events:page.map(row=>publicEvent(row,mechanic,staff,record)).sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.seq-b.seq),older_cursor:rows.length>100?String(page.at(-1).seq):null,approvals};
}
export async function portalWrite(db,context,body,actor='customer'){
 const record=recordFor(context),kind=actor==='workshop'?'message':body.kind;
 if(!uuid.test(body.id||'')||!['message','amendment','additional_work','cancelled','preferences'].includes(kind))throw fail('Choose a valid portal action.');
 let message=typeof body.message==='string'?body.message.trim():'',details={};
 if(actor==='workshop'){
  if(body.reply_to_event_ids!==undefined)details.reply_to_event_ids=validateAcknowledgementIds(body.reply_to_event_ids);
  if(cancelled(context.job)){
   if(!cancelledPortalReplyJob(context.job))throw fail('This cancelled booking has no available customer portal.',409);
   details.cancelled_booking_reply=true;
  }
 }
 if(kind==='preferences'){
  if(!globalThis.VectaBookingRules.validCustomerPreferences(body.preferences))throw fail('Choose your parts and repair preferences.');
  details={preferences:{version:1,parts:body.preferences.parts,serious_repairs:body.preferences.serious_repairs}};
  message=globalThis.VectaBookingRules.customerPreferenceLines({customer_preferences:details.preferences}).join('\n');
 }
 if(kind==='amendment'&&body.requested_date){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(body.requested_date)||body.requested_date<=londonDay()||new Date(body.requested_date+'T12:00:00Z').toISOString().slice(0,10)!==body.requested_date)throw fail('Choose a future booking date.');
  details.requested_date=body.requested_date;details.status='requested';
 }
 if(!message||message.length>3000)throw fail(kind==='cancelled'?'Please give a reason for cancelling.':'Enter a message of up to 3,000 characters.');
 const result=await db('rpc/vecta_customer_portal_write',{method:'POST',body:JSON.stringify({p_job_id:context.job?.id||null,p_request_id:context.request?.id||null,p_id:body.id,p_actor:actor,p_kind:kind,p_message:message,p_details:details,p_expected:{registration:normalise(record.registration),email:email(record.customer_email),booking_date:record.booking_date}})});
 if(result.code!==200)throw fail(result.error,result.code);
 if(actor==='customer'&&!result.replayed)await sendPortalPush({audience:'manager',eventId:result.event_id});
 if(actor==='workshop'&&kind==='message')try{
  const {dispatchCustomerMessage}=await import('./customer-app.js');
  await dispatchCustomerMessage(db,context);
 }catch{ /* The scheduled dispatcher retries undelivered messages. */ }
 let alerts;
 if(actor==='workshop')try{alerts=await sendCustomerPortalAlerts(db,result.event_id,{jobId:context.job.id});}catch{alerts={event_id:result.event_id,channels:{email:'unavailable',whatsapp:'unavailable'}};}
 let acknowledgement={};
 if(actor==='workshop')try{
  // Use the saved reply's IDs on retries, not an updated screen or later request.
  // A concurrent customer message and messages on another job remain outstanding.
  const [reply]=await read(db,'customer_portal_events',{id:'eq.'+result.event_id,job_id:'eq.'+context.job.id,actor:'eq.workshop',select:'seq,details',limit:1});
  const ids=reply?.details?.reply_to_event_ids;
  if(ids?.length&&reply.seq!=null)acknowledgement=await acknowledgePortalMessages(db,'manager',ids,{job:context.job,replySeq:reply.seq});
 }catch{acknowledgement={acknowledgement_pending:true};}
 return {ok:true,...result,...(alerts?{alerts}:{}),...acknowledgement};
}
export async function portalQueue(db,role='manager',after,before){
 if(after!==undefined&&!/^\d{1,18}$/.test(String(after)))throw fail('Invalid notification cursor.');
 if(before!==undefined&&!/^\d{1,18}$/.test(String(before)))throw fail('Invalid notification page.');
 const params={select:'*',order:'seq.desc',limit:250};if(before)params.seq='lt.'+before;
 if(role==='mechanic')params.mechanic_at='not.is.null';else params.manager_alert='eq.true';
 // Shared receipts use event UUIDs within each workshop role. Include forwards of
 // older messages: seq is creation order, so don't filter by notification time.
 const rows=await read(db,'customer_portal_events',params);
 const jobIds=[...new Set(rows.map(x=>x.job_id).filter(Boolean))],requestIds=[...new Set(rows.filter(x=>!x.job_id).map(x=>x.request_id).filter(Boolean))];
 const [jobs,requests]=await Promise.all([jobIds.length?read(db,'jobs',{id:'in.('+jobIds.join(',')+')',select:'id,registration,customer_email,customer_name,vehicle'}):[],requestIds.length?read(db,'website_booking_requests',{id:'in.('+requestIds.join(',')+')',select:'id,registration,email'}):[]]);
 const records=new Map([...jobs,...requests].map(x=>[x.id,x]));
 const verified=rows.filter(row=>{const record=records.get(row.job_id||row.request_id);return record&&normalise(record.registration)===row.registration&&email(record.customer_email??record.email)===row.customer_email;}).map(row=>publicEvent(row,role==='mechanic',true,records.get(row.job_id||row.request_id)));
 return {events:verified,older_cursor:rows.length===250?String(rows.at(-1).seq):null};
}
export async function forwardPortalEvent(db,id){
 if(!uuid.test(id||''))throw fail('Choose a message.');
 const [event]=await read(db,'customer_portal_events',{id:'eq.'+id,select:'*',limit:1});
 if(!event)throw fail('Message unavailable.',404);
 const payload={p_id:id,p_message:stripPrices([event.details?.quote_description?'About quote: '+event.details.quote_description:'',event.message].filter(Boolean).join('\n\n'))};
 let rpc='vecta_forward_portal_event';
 if(event.kind==='approval_response'){
  const [job]=await read(db,'jobs',{id:'eq.'+event.job_id,select:'*',limit:1});
  const [approval]=await read(db,'additional_work_approvals',{id:'eq.'+event.details.approval_id,job_id:'eq.'+event.job_id,select:'*',limit:1});
  if(!job||!approval)throw fail('The job or quote is unavailable.',409);
  rpc='vecta_forward_quote_response';
  payload.p_expected=Object.fromEntries(['updated_at','work_required','customer_note','amount_quoted','vat_mode'].map(key=>[key,job[key]??null]));
  payload.p_changes=event.mechanic_at?null:forwardedQuoteChanges(job,approval,event);
 }
 const result=await db('rpc/'+rpc,{method:'POST',body:JSON.stringify(payload)});
 if(result.code!==200)throw fail(result.error,result.code);
 if(!result.already_forwarded)await sendPortalPush({audience:'mechanic',eventId:id});
 return {ok:true};
}
export async function workshopPortalContext(db,id){
 if(!uuid.test(id||''))throw fail('Choose a saved job.');
 const [job]=await read(db,'jobs',{id:'eq.'+id,select:'*',limit:1});
 if(!job)throw fail('Booking unavailable.',404);
 const [request]=await read(db,'website_booking_requests',{job_id:'eq.'+id,registration:'eq.'+job.registration,email:'eq.'+email(job.customer_email),select:'*',limit:1});
 return {job,request};
}
