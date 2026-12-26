import {isDeepStrictEqual} from 'node:util';
import {bookingAnalyticsReceipt} from '../lib/website-analytics-receipt.js';
import {waitUntil} from '@vercel/functions';
import {managerAuthorised} from './message-centre.js';
import {bookingPhotos,readBookingPhotos} from './_booking-photos.js';
import {bookingTypes,hasCombinedServiceMot} from '../lib/booking-input.js';
import {sendBookingBadges} from './_push.js';
import {databaseEnvironment} from './_database-environment.js';
import {bookingServicePrice} from '../lib/booking-service-price.js';
import {bookingTyreParts} from '../lib/tyre-cost-token.js';
import {bookingServiceParts} from '../lib/booking-service-parts.js';
import {bookingBrakeFluid,bookingServiceExtra,serviceExtraSnapshot} from '../lib/service-extras.js';
import {bookingBonusPence} from '../lib/customer-portal.js';
import {emailNewBookingPortal} from '../lib/portal-entry.js';
import {requestProgressJob,requestTrackingPath} from '../lib/job-progress.js';
import '../public/js/vecta-booking-rules.js';
import '../public/js/vecta-retail-rates.js';

const pendingServiceLine='\n\nService price to be confirmed.';
const guideTotalLine=amount=>'\n\nBooking guide total: £'+amount.toFixed(2)+' including VAT.\nGuide price based on engine size.';
const miniValetLine='\n\nMini valet · £30 including VAT: snow-foam pressure wash, hoover inside, Dashboard & Media screens cleaned.';
function cfg(){return databaseEnvironment({requireService:true})}
function bookingEmailValid(value){const email=String(value??'').trim();return email.length<=254&&/^[a-zA-Z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(email)}
function reg(v){return String(v||'').toUpperCase().replace(/\s+/g,' ').trim()}
async function rest(url,key,path,method='GET',body,prefer='return=representation'){const r=await fetch(`${url}/rest/v1/${path}`,{method,headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json',Prefer:prefer},body:body?JSON.stringify(body):undefined});if(!r.ok)throw new Error(await r.text());return r.status===204?null:r.json().catch(()=>null)}
// Compare the values Postgres persists, including JSONB objects whose keys may be reordered.
function sameBookingField(field, saved, submitted) {
  if(field==='customer_preferences'&&saved&&submitted){
    const {booking_phone:oldPhone,...original}=saved,{booking_phone:newPhone,...incoming}=submitted;
    // Older reservations did not persist this optional answer. A retry must
    // reuse that reservation, never invent a historic choice or rewrite it.
    // New reservations compare the recorded answer and complete snapshot.
    if(!Object.hasOwn(original,'mot_advisory_choice'))delete incoming.mot_advisory_choice;
    return isDeepStrictEqual(original,incoming);
  }
  if (field === 'gsf_parts') {
    if(isDeepStrictEqual(saved??[],submitted??[]))return true;
    // A retry may cross the release that adds server-derived tyre metadata.
    // Compare every old field, and do not waive changes to a saved signed price.
    if(!Array.isArray(saved)||!Array.isArray(submitted)||saved.length!==submitted.length)return false;
    return isDeepStrictEqual(saved,submitted.map((part,index)=>{
      if(part?.id!=='tyre-booking'||saved[index]?.id!=='tyre-booking'||saved[index].tyre_invoice)return part;
      const {tyre_invoice,...legacy}=part;return legacy;
    }));
  }
  if (field === 'approximate_cost' && saved != null && submitted != null) {
    return Number(saved) === Number(submitted);
  }
  return isDeepStrictEqual(saved ?? null, submitted ?? null);
}
export default async function handler(req,res){
 if(req.method==='GET'&&req.query?.receipts==='1'){
  if(!process.env.CRON_SECRET||req.headers?.authorization!=='Bearer '+process.env.CRON_SECRET)return res.status(401).json({error:'Unauthorized'});
  return res.status(200).json({sent:0,skipped:'Booking confirmation emails are prepared manually in Workshop Pro.'});
 }
 const {url,key}=cfg();if(!url||!key)return res.status(500).json({error:'Booking service is not configured'});
 if(req.method==='GET'&&req.query?.receiptIssues==='1'){
  res.setHeader('Cache-Control','no-store');
  if(!await managerAuthorised(req))return res.status(401).json({error:'Manager sign-in required.'});
  try{
   const params=new URLSearchParams({select:'id,status,created_at,error,snapshot',status:'in.(pending,sending,failed,needs_review)',order:'created_at.asc',limit:'50'});
   const rows=await rest(url,key,'website_booking_receipts?'+params);
   return res.status(200).json({receipts:(rows||[]).map(r=>({id:r.id,status:r.status,created_at:r.created_at,error:r.error,registration:r.snapshot?.registration,email:r.snapshot?.email,date:r.snapshot?.confirmed_date}))});
  }catch{return res.status(503).json({error:'Email delivery details unavailable.'});}
 }
 if(req.method==='GET'&&req.query?.photos)return readBookingPhotos(req,res,{url,key});
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 try{
  const b=req.body||{};for(const f of ['customer_name','email','phone','registration','vehicle','work_required'])if(!String(b[f]||'').trim())return res.status(400).json({error:`Missing ${f}`});
  for(const [field,limit] of Object.entries({customer_name:200,email:254,phone:40,registration:12,vehicle:200,work_required:10000,mileage:20,completion_deadline:500,contact_preference:30})){
   if(b[field]!=null&&(typeof b[field]!=='string'||b[field].length>limit))return res.status(400).json({error:'Invalid '+field});
  }
  if(!bookingEmailValid(b.email))return res.status(400).json({error:'Enter a valid email address.'});
  const preferences=b.customer_preferences;
  if(preferences!=null&&!globalThis.VectaBookingRules.validCustomerPreferences(preferences))return res.status(400).json({error:'Choose your parts preference and serious-repair instruction.'});
  const photos=bookingPhotos(b.work_photos);
  const types=bookingTypes(b);
  const extra=bookingServiceExtra(b),brakeFluid=bookingBrakeFluid(b,types);
  let servicePrice;
  try {servicePrice=bookingServicePrice(b,types);}catch{return res.status(409).json({code:'BOOKING_SERVICE_PRICE_CHANGED',error:'Your service price has expired or the service details have changed. Please review the service price and try again.'});}
  let tyreParts;
  try{tyreParts=bookingTyreParts(b,types);}catch{return res.status(409).json({error:'Your tyre selection has changed or expired. Please refresh the tyre prices and try again.'});}
  const appointment=String(b.appointment_date||b.preferred_date_1||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(appointment)||!Number.isFinite(Date.parse(appointment+'T12:00:00Z'))||new Date(appointment+'T12:00:00Z').toISOString().slice(0,10)!==appointment)return res.status(400).json({error:'Choose an available appointment date'});
  if(b.appointment_time&&!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(String(b.appointment_time)))return res.status(400).json({error:'Invalid appointment time'});
  const id=b.request_id||crypto.randomUUID();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return res.status(400).json({error:'Invalid booking request identity'});
  // The database reserves a one-hour provisional planner job atomically.
  // Only the workshop can confirm it internally. The successful reservation confirms the customer’s appointment.
  const suppliedTotal=b.approximate_cost;
  const hasTotal=(typeof suppliedTotal==='number'||(typeof suppliedTotal==='string'&&suppliedTotal.trim()!==''))&&Number.isFinite(Number(suppliedTotal))&&Number(suppliedTotal)>=0;
  const request={id,customer_name:String(b.customer_name).trim(),email:String(b.email).trim(),phone:String(b.phone).trim(),registration:reg(b.registration),vehicle:String(b.vehicle).trim(),mileage:String(b.mileage||'').trim(),mot_due:b.mot_due||null,job_types:types,work_required:String(b.work_required).trim(),preferred_date_1:appointment,preferred_date_2:null,preferred_date_3:null,completion_deadline:String(b.completion_deadline||'').trim(),contact_preference:String(b.contact_preference||'Email'),source:'Website booking',status:'awaiting_review',confirmed_date:appointment,confirmed_time:b.appointment_time||null,approximate_cost:hasTotal?Number(suppliedTotal):null,created_at:new Date().toISOString()};
  if(preferences){
   request.customer_preferences={version:1,parts:preferences.parts,serious_repairs:preferences.serious_repairs};
   const advisoryChoice=globalThis.VectaBookingRules.bookingMotAdvisoryChoice(b);
   if(advisoryChoice)request.customer_preferences.mot_advisory_choice=advisoryChoice;
  }
  const priceVersion=b.service_estimate_version;
  const currentPrices=priceVersion===3||priceVersion===4||priceVersion===5;
  const combinedMot=hasCombinedServiceMot(types)||(currentPrices&&types.includes('MOT')&&types.includes('EV Servicing'));
  if(currentPrices&&types.includes('MOT')&&!preferences)return res.status(400).json({error:'Reload the booking page and choose your parts and repair preferences.'});
  if(currentPrices&&types.includes('MOT')){
   const motPence=globalThis.VectaRetailRates.motPence(combinedMot,priceVersion);
   // The version is saved with the booking, not inferred from dates or a later tariff.
   if(preferences)request.customer_preferences.mot_package_pence=motPence;
   if(!combinedMot)request.approximate_cost=motPence/100;
  }
  if(preferences&&(b.booking_phone==='android'||/android/i.test(req.headers?.['user-agent']||'')))request.customer_preferences.booking_phone='android';
  // The primary key makes concurrent retries atomic without overwriting a request.
  if(servicePrice){
   request.approximate_cost=servicePrice.approximateCost;request.work_required+=servicePrice.snapshot;
   const quote=servicePrice.quote;
   const filter=new URLSearchParams({status:'eq.MATCHED','request->>registration':'eq.'+quote.request.registration,'request->>range':'eq.'+quote.request.range,'result->>checkedAt':'eq.'+quote.checkedAt,select:'result',limit:'5'});
   const costs=quote.costSnapshot?[]:await rest(url,key,'gsf_service_jobs?'+filter);
   request.gsf_parts=bookingServiceParts(quote,costs||[]);
  }
  if(tyreParts.length)request.gsf_parts=[...(request.gsf_parts||[]),...tyreParts];
  // A £60 or £65 unsigned combined subtotal is just the MOT on older clients.
  // Do not label a known component as an engine-size estimate for the service.
  const pendingService=!servicePrice&&combinedMot&&
   (b.service_price_pending===true||(!currentPrices&&(request.approximate_cost===60||request.approximate_cost===65)));
  if(pendingService&&(currentPrices||!(request.approximate_cost>65)))request.approximate_cost=globalThis.VectaRetailRates.motPence(true,priceVersion??0)/100;
  // Apply fixed extras after verifying the service quote or known subtotal.
  const baseEstimate=request.approximate_cost;
  if(brakeFluid?.addedPence)request.approximate_cost=(Math.round((request.approximate_cost||0)*100)+brakeFluid.addedPence)/100;
  if(b.mini_valet===true){
   // Keep the paid extra in the receipt and distinguish this from an MOT-only job.
   request.job_types=[...types,'Mini valet'];
   request.approximate_cost=(Math.round((request.approximate_cost||0)*100)+3000)/100;
   request.work_required+=miniValetLine;
  }
  const pendingBaseWork=request.work_required;
  const extraSnapshot=serviceExtraSnapshot(extra,null);
  if(!servicePrice){
   if(pendingService)request.work_required+=pendingServiceLine;
   else if(types.some(type=>/Service|Oil & Filter/i.test(type))&&baseEstimate>0)request.work_required+=guideTotalLine(request.approximate_cost);
   request.work_required+=extraSnapshot;
  }
  if(brakeFluid)request.work_required+=brakeFluid.snapshot;
  // approximate_cost remains the non-tyre estimate. The signed fitted price
  // is separately itemised in Workshop Pro, with the original base bound to it.
  for(const part of tyreParts)if(part.tyre_invoice){
   if(currentPrices||servicePrice||request.approximate_cost===null)part.tyre_invoice.base_pence=request.approximate_cost===null?null:Math.round(request.approximate_cost*100);
   else delete part.tyre_invoice;
  }
  const previousFormatWork=request.work_required;
  request.work_required=globalThis.VectaBookingRules.bookingWorkDescription(previousFormatWork);
  const inserted=photos.length
   ? await rest(url,key,'rpc/insert_website_booking_with_photos','POST',{p_request:request,p_photos:photos})
   : await rest(url,key,'website_booking_requests?on_conflict=id','POST',request,'resolution=ignore-duplicates,return=representation');
  const created=Array.isArray(inserted)&&inserted.length>0;let receipt=inserted?.[0];
  if(!created){
   const rows=await rest(url,key,`website_booking_requests?id=eq.${id}&limit=1`);
   const existing=rows?.[0];receipt=existing;
   // A retry can straddle the wording change. Compare the generated note only,
   // so an edit to the customer's own description still conflicts.
   if(existing && existing.work_required!==request.work_required){
    const legacyDescriptions=[previousFormatWork];
    if(b.mini_valet===true){
     const customerWork=b.work_required.trim();
     const olderValetLine=miniValetLine.replace('Dashboard & Media','dash &');
     legacyDescriptions.push(customerWork+previousFormatWork.slice(customerWork.length).replace(miniValetLine,olderValetLine));
    }
    if(legacyDescriptions.includes(existing.work_required))request.work_required=existing.work_required;
   }
   if(existing&&pendingService&&baseEstimate===60&&!brakeFluid){
    // Recover a reservation created by the previous calculator. Only the exact
    // generated old note and its paired amount may differ; compare all other fields as before.
    for(const legacyBase of [60,65]){
     const legacyAmount=legacyBase+(b.mini_valet===true?30:0);
     if(Number(existing.approximate_cost)!==legacyAmount)continue;
     const raw=pendingBaseWork+guideTotalLine(legacyAmount)+extraSnapshot;
     const legacyWork=[raw,globalThis.VectaBookingRules.bookingWorkDescription(raw)];
     if(b.mini_valet===true){
      const prefix=b.work_required.trim();
      legacyWork.push(prefix+raw.slice(prefix.length).replace(miniValetLine,miniValetLine.replace('Dashboard & Media','dash &')));
     }
     if(legacyWork.includes(existing.work_required)){
      request.work_required=existing.work_required;
      request.approximate_cost=legacyAmount;
     }
    }
   }
   // Earlier bookings recorded the valet in work_required only. The work and price still have to match.
   const comparison=b.mini_valet===true&&Array.isArray(existing?.job_types)&&!existing.job_types.includes('Mini valet')
    ? {...request,job_types:types} : request;
   const fields=['customer_name','email','phone','registration','vehicle','mileage','mot_due','job_types','work_required','preferred_date_1','completion_deadline','contact_preference','approximate_cost','gsf_parts','customer_preferences'];
   if(photos.length!==Number(existing?.work_photo_count||0))return res.status(409).json({error:'This request identity belongs to different booking photos'});
   if(photos.length){const saved=await rest(url,key,`website_booking_photos?request_id=eq.${id}&select=photos&limit=1`);if(!isDeepStrictEqual(saved?.[0]?.photos,photos))return res.status(409).json({error:'This request identity belongs to different booking photos'});}
   if(!existing||(b.appointment_time&&String(existing.confirmed_time||'').slice(0,5)!==b.appointment_time)||fields.some(field=>!sameBookingField(field,existing[field],comparison[field])))return res.status(409).json({error:'This request identity belongs to different booking details'});
   if(requestProgressJob(existing).status==='cancelled')return res.status(409).json({error:'This booking has been cancelled. Please choose an available date to book again.'});
  }
  // The workshop sends the final confirmation separately from immediate portal access.
  if(created)waitUntil(sendBookingBadges());
  const receipt_email='manual';
  let tracking_url;try{tracking_url=requestTrackingPath(receipt||request);}catch{/* A past receipt must not turn a saved booking into a failed submission. */}
  const recentSave=created||Date.now()-Date.parse(receipt?.created_at)<10*60*1000;
  if(recentSave&&tracking_url&&process.env.RESEND_API_KEY&&['awaiting_review','contacted'].includes(receipt?.status||request.status)){
   waitUntil(emailNewBookingPortal(receipt||request,tracking_url,{db:path=>rest(url,key,path)}).catch(()=>console.warn('Booking portal email delivery could not be confirmed.')));
  }
  let analytics_receipt;try{analytics_receipt=bookingAnalyticsReceipt(receipt||request,key);}catch{/* Analytics must never affect a saved booking. */}
  return res.status(created?201:200).json({bonus_pence:bookingBonusPence({request:{...request,...receipt}}),analytics_receipt,receipt_email,ok:true,confirmed:false,request_id:id,date:receipt?.confirmed_date||appointment,time:String(receipt?.confirmed_time||b.appointment_time||'').slice(0,5)||null,tracking_url});
 }catch(e){if(e.message==='INVALID_SERVICE_EXTRA')return res.status(400).json({error:'Select a valid optional service item.'});if(e.code==='BOOKING_INPUT')return res.status(400).json({error:e.message});if(String(e.message).includes('VECTA_BOOKING_UNAVAILABLE'))return res.status(409).json({code:'BOOKING_DATE_UNAVAILABLE',error:'That appointment is no longer available or does not meet the booking notice period. Please choose another available date.'});if(String(e.message).includes('VECTA_BOOKING_MONDAY'))return res.status(409).json({code:'BOOKING_DATE_UNAVAILABLE',error:'Mondays are not available for online bookings. Please choose another day.'});if(String(e.message).includes('VECTA_BOOKING_FRIDAY_CAPACITY'))return res.status(409).json({code:'BOOKING_DATE_UNAVAILABLE',error:'Alfie’s Friday online booking capacity is now full. Please choose another date.'});console.error(e);return res.status(500).json({error:'Unable to complete booking'});}
}
