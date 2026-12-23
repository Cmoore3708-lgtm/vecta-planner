// Offline, deliberately not imported by a route, website, or workshop editor.
// Only a trusted adapter may construct evidence. Matching IDs and fields checks
// consistency, not provenance. Keep the customer's request and the worker result separate.
import {calculateFrontBrakeBundle} from './repair-brake-bundle.js';
import {REPAIR_POLICY} from './repair-quote.js';

const operation='front-brake-discs-and-pads-replacement';
const noEstimate=()=>({status:'review_required'});
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,80}$/.test(value);
const validRegistration=value=>typeof value==='string'&&/^[A-Z0-9]{2,8}$/.test(value);

export function previewPublicRepairEstimate(request,result,now=Date.now()){
 try {
  if(!Number.isSafeInteger(now)||!validId(request?.requestId)||!validRegistration(request.registration)||
   request.operation!==operation||result?.status!=='complete'||
   result.requestId!==request.requestId||result.registration!==request.registration||result.operation!==operation)return noEstimate();
  const {parts,labour}=result;
  if(parts?.source!=='GSF'||labour?.source!=='HAYNES_PRO')return noEstimate();
  const bundle=calculateFrontBrakeBundle({registration:request.registration,parts,labour},now);
  const observed=[];
  function recordTime(value){
   const time=typeof value==='string'?Date.parse(value):NaN;
   if(!Number.isFinite(time)||time>now||time<=now-REPAIR_POLICY.validForMs)throw Error('Stale evidence');
   observed.push(time);
  }
  recordTime(result.checkedAt);
  recordTime(parts.checkedAt);
  recordTime(labour.checkedAt);
  recordTime(labour.operations.find(row=>row?.operation===operation&&row.axle==='front').checkedAt);
  for(const scope of ['discs','pads']){
   const options=parts[scope].options;
   for(const row of options)recordTime(row.checkedAt);
   const selected=bundle.components.find(row=>row.scope===scope);
   const item=options.find(row=>row.sku.trim()===selected.sku);
   // An omitted amount (or a default 0 without affirmative evidence) is unknown.
   // For this pilot no positive/unresolved supplier deposit or additional cost is priced.
   const charges=item.charges;
   if(charges?.exchange!=='confirmed-none'||charges.exchangeDepositPence!==0||
    charges.unavoidableCustomerExtras!=='confirmed-none')return noEstimate();
   recordTime(charges.checkedAt);
   if(scope==='pads'){
    const sensor=item.wearSensor;
    if(!sensor||sensor.axle!=='front'||sensor.brakeSetupKey!==parts.brakeSetupKey||
     sensor.padSku!==selected.sku||
     !((sensor.required===false&&sensor.includedInPack===false)||
      (sensor.required===true&&sensor.includedInPack===true)))return noEstimate();
    recordTime(sensor.checkedAt);
   }
  }
  // Construct a new, allowlisted result. Do not expose a registration, evidence,
  // supplier prices, stock, deposit, labour breakdown, or an internal error.
  return {status:'estimate',totalIncVatPence:bundle.totalIncVatPence,currency:'GBP',
   expiresAt:new Date(Math.min(...observed)+REPAIR_POLICY.validForMs).toISOString()};
 }catch{
  return noEstimate();
 }
}
