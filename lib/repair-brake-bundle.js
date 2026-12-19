// Offline contract for a combined front-axle job. Not connected to live quoting.
// Inputs must come from reviewed provider evidence, never from a booking form.
import {REPAIR_POLICY,repairPartsPrice,roundedRepairTotal} from './repair-quote.js';
const operation='front-brake-discs-and-pads-replacement';
const fail=code=>{throw Object.assign(Error(code),{code});};
const tidy=(v,max)=>typeof v==='string'&&v.trim()&&v.length<=max?v.trim():'';
const validTime=(v,now)=>{const t=Date.parse(v);return t>=now-REPAIR_POLICY.validForMs&&t<=now+60000;};
const spec={discs:{unit:'disc',required:2,pack:[1,2]},pads:{unit:'axle-pad-set',required:1,pack:[1]}};
const sortedUniqueParts=(parts,scope,identity,now)=>{
 const rule=spec[scope],seen=new Set();
 if(!parts||parts.complete!==true||!Array.isArray(parts.options)||!parts.options.length||parts.options.length>100||parts.options.length!==parts.total)fail('PARTS_REVIEW_REQUIRED');
 const options=parts.options.map(p=>{
  const sku=tidy(p?.sku,80),brand=tidy(p?.brand,80),key=sku.toUpperCase();
  if(!p||!sku||!brand||seen.has(key)||p.axle!=='front'||p.brakeSetupKey!==identity.brakeSetupKey||
   p.fitmentConfirmed!==true||p.scope!==scope||p.unit!==rule.unit||!rule.pack.includes(p.unitsPerPack)||
   !validTime(p.checkedAt,now)||p.vatBasis!=='EX_VAT'||!Number.isSafeInteger(p.netPackPence)||p.netPackPence<1||p.netPackPence>10000000||
   !Number.isSafeInteger(p.availablePacks)||p.availablePacks<0||p.availablePacks>100000)fail('PARTS_REVIEW_REQUIRED');
  seen.add(key);
  const quantity=rule.required/p.unitsPerPack;
  return {sku,brand,scope,quantity,unitsPerPack:p.unitsPerPack,netPackPence:p.netPackPence,
   partsPence:repairPartsPrice(p.netPackPence)*quantity,availablePacks:p.availablePacks,checkedAt:p.checkedAt};
 });
 return options;
};
export function calculateFrontBrakeBundle({registration,parts,labour}={},now=Date.now()){
 const shared=[parts,labour];
 if(!/^[A-Z0-9]{2,8}$/.test(registration||'')||!shared.every(source=>source?.registration===registration&&source.selectedVehicle===true&&validTime(source.checkedAt,now))||
  !/^[A-HJ-NPR-Z0-9]{17}$/.test(parts.vin||'')||parts.vin!==labour.vin||
  !tidy(parts.brakeSetupKey,100)||parts.brakeSetupKey!==labour.brakeSetupKey)fail('VEHICLE_REVIEW_REQUIRED');
 if(labour.complete!==true||!Array.isArray(labour.operations)||!labour.operations.length||labour.operations.length>100)fail('LABOUR_REVIEW_REQUIRED');
 const exact=labour.operations.filter(row=>row?.operation===operation&&row.axle==='front');
 if(exact.length!==1)fail('LABOUR_REVIEW_REQUIRED');
 const row=exact[0];
 if(row.scopeConfirmed!==true||row.brakeSetupKey!==labour.brakeSetupKey||!Array.isArray(row.includes)||row.includes.length!==2||
  !row.includes.includes('discs')||!row.includes.includes('pads')||row.unit!=='hours'||
  !Number.isInteger(row.hoursMilli)||row.hoursMilli<1||row.hoursMilli>100000||
  !tidy(row.operationId,100)||!validTime(row.checkedAt,now))fail('LABOUR_REVIEW_REQUIRED');
 const choices={discs:sortedUniqueParts(parts.discs,'discs',parts,now),pads:sortedUniqueParts(parts.pads,'pads',parts,now)};
 // An identical SKU cannot represent two different product types for this bundle.
 const discSkus=new Set(choices.discs.map(p=>p.sku.toUpperCase()));
 if(choices.pads.some(p=>discSkus.has(p.sku.toUpperCase())))fail('PARTS_REVIEW_REQUIRED');
 const chosen=['discs','pads'].map(type=>{
  const choice=choices[type].filter(p=>p.availablePacks>=p.quantity).sort((a,b)=>a.partsPence-b.partsPence||a.sku.localeCompare(b.sku))[0];
  if(!choice)fail('OUT_OF_STOCK');
  return choice;
 });
 const partsPence=chosen.reduce((sum,line)=>sum+line.partsPence,0);
 const chargedHoursMilli=Math.ceil(row.hoursMilli/REPAIR_POLICY.labourIncrementMilli)*REPAIR_POLICY.labourIncrementMilli;
 const labourPence=chargedHoursMilli*REPAIR_POLICY.labourRatePence/1000;
 const expiry=Math.min(...[parts.checkedAt,labour.checkedAt,row.checkedAt,...chosen.map(line=>line.checkedAt)].map(x=>Date.parse(x)))+REPAIR_POLICY.validForMs;
 return {registration,operation,components:chosen,partsPence,labourPence,chargedHoursMilli,
  labour:{operationId:row.operationId,hoursMilli:row.hoursMilli},...roundedRepairTotal(partsPence+labourPence),expiresAt:new Date(expiry).toISOString()};
}
