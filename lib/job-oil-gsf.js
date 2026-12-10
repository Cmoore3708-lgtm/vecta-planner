import {createHash} from 'node:crypto';
import {gsfQueue} from './gsf-queue.js';
import {servicePriceRequest,cleanServiceQuoteCosts,cleanPartialServiceCosts} from './service-pricing.js';

// Stable, separate workshop allowance. The shared GSF queue still enforces
// its existing hourly/global limits and serialises against other GSF work.
const actor=createHash('sha256').update('vecta:workshop:engine-oil:v1').digest('hex');
const gradePattern=/\b(\d{1,2})\s*W\s*[-–/]?\s*(\d{2})\b/gi;
function grades(value){
 return [...new Set([...String(value||'').matchAll(gradePattern)].map(([,winter,summer])=>winter+'W-'+summer))];
}
export function completeJobOil(row){
 if(!grades(row?.specification).length)return false;
 const capacity=String(row?.capacity||'');
 if(/(?:\bwithout\b|\bexcluding\b|\bpack\b)/i.test(capacity))return false;
 const amounts=[...capacity.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:\(l\)|l(?:itres?|iters?)?\b)/gi)].map(m=>Number(m[1].replace(',','.')));
 return amounts.length>0&&amounts[0]>0&&amounts[0]<=30&&amounts.every(n=>n===amounts[0]);
}
export function gsfOilResult(raw,request,now=Date.now()){
 try{
  // These are the private worker's exact-vehicle catalogue results, not
  // public priced quotes, guide estimates, rounded quantities or bottle sizes.
  if(raw?.oilVerified!==true||(raw.fitmentVerified!==true&&raw.recipeId!=='gsf-selected-vehicle-v1'))return null;
  const result=(raw.partial?cleanPartialServiceCosts:cleanServiceQuoteCosts)(raw,request,now);
  const oil=result.items.find(item=>item.kind==='oil');
  if(!oil||oil.estimated||!oil.sku)return null;
  const explicit=grades(result.oilSpecification),title=grades(oil.description);
  const found=explicit.length?explicit:title;
  if(found.length!==1||title.length>1||(explicit.length&&title.length&&explicit[0]!==title[0]))return null;
  // Keep technical wording from the verified oil listing. Its trailing pack
  // size is not the engine refill; the refill still comes from quantityMilli.
  const listing=oil.description.replace(/\s*[-–—,:·]?\s*\(?\d+(?:[.,]\d+)?\s*(?:litres?|liters?|l)\)?\s*$/i,'')
    .replace(/^(?:Engine|Motor)\s+oil\s*[:–—-]?\s*/i,'').trim();
  const describesOil=text=>Boolean(text.replace(gradePattern,'').replace(/\bSAE\b|[\s,;:.·/()–—-]/gi,''));
  const specification=explicit.length&&describesOil(result.oilSpecification)?result.oilSpecification:
    title.length&&describesOil(listing)?listing:explicit.length?result.oilSpecification:found[0];
  const row={specification,capacity:(oil.quantityMilli/1000)+' L',applicability:''};
  return completeJobOil(row)?row:null;
 }catch{return null;}
}
export const gsfOilRequest=reg=>servicePriceRequest({registration:reg,service:'Oil & Filter Change',mileage:null,range:'Mid Range'});
export async function lookupGsfOil(request,queue=gsfQueue){
 try{
  const reply=await queue('enqueue',{request,actor});
  if(reply.status==='PENDING')return {status:'PENDING',id:'gsf-oil'};
  if(reply.status==='MATCHED'){
   const row=gsfOilResult(reply.result,request);
   return row?{status:'MATCHED',result:row}:{status:'REVIEW_REQUIRED'};
  }
  return {status:reply.status==='OFFLINE'?'OFFLINE':'UNAVAILABLE'};
 }catch{return {status:'UNAVAILABLE'};}
}
