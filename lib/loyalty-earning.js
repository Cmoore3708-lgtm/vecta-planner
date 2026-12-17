import '../public/js/vecta-loyalty-rates.js';

export const tyreRateStartsOn='2026-12-18';
export const loyaltyOffer='Earn up to 5% back on eligible paid work, including 2.5% on tyres';
export const bonusPence=globalThis.VectaLoyaltyRates.bonusPence;
const tyreOnly=/^tyres?$/i;
const generic=/^(?:|work|general|parts|labour|labor|work carried out|supply (?:&|and) fit|invoice)$/i;
const notTyreSale=/(?:^|[^a-z])(?:inspection|inspect|advisory|advisories|check|checks|pressure|tpms|sensor|sensors|puncture|rotation|tracking|alignment|disposal|service|servicing|mot|brakes?|clutch|diagnostics?|battery|suspension|oil|filters?)(?:$|[^a-z])/i;
const tyreLabel=/^\s*(?:tyres?|tires?)(?:$|[^a-z])/i;
const tyreVerb=/\b(?:supply|supplied|fit|fitted|replace|replaced|replacement|mount|mounted|install|installed|new)\b[^\n]{0,100}\b(?:tyres?|tires?)\b/i;
const tyreSize=/^\s*(?:[0-9]+\s*[×x]\s*)?[0-9]{3}\/[0-9]{2}\s*[zr]{1,2}\s*[0-9]{2}(?:$|[^0-9])/i;
// A manual line can name the position first without implying other work.
const positionedTyre=/^(?:(?:[0-9]+[ \t]*[x×]?|one|two|three|four)[ \t]+)?(?:(?:front|rear|left|right|near[ -]?side|off[ -]?side|driver(?:'s)?|passenger(?:'s)?|[on][/-]?s(?:[/-]?[fr])?)[ \t-]+){1,3}(?:tyres?|tires?)\.?$/i;
export function tyreSale(line){
 const description=String(line?.description||'').trim(),marker=String(line?.work_description||'');
 if(line?.tyre_invoice===true||line?.tyre_invoice&&typeof line.tyre_invoice==='object'&&!Array.isArray(line.tyre_invoice)||/^\[\[VECTA_BOOKED_TYRE_LINE:/.test(marker))return true;
 return !notTyreSale.test(description)&&(tyreLabel.test(description)||tyreVerb.test(description)||tyreSize.test(description)||positionedTyre.test(description.replace(/[‐‑–—]/g,'-')));
}
export function tyreOnlyWork(job){
 const type=String(job?.job_type||'').trim(),work=String(job?.work_required||'').trim();
 return tyreOnly.test(type)&&(generic.test(work)||tyreSale({description:work}));
}
function grossLinePence(line){
 const raw=String(line?.amount??'');
 if(!/^\d{1,8}(?:\.\d{1,8})?$/.test(raw))return 0;
 const [whole,frac='']=raw.split('.'),scale=10n**BigInt(frac.length);
 const units=BigInt(whole)*scale+BigInt(frac||'0');
 return Number((units*(line?.vat_mode==='ex_vat'?120n:100n)+scale/2n)/scale);
}
export function lineMix(lines,job,paidPence){
 let gross=0,tyres=0,allGeneric=true;
 for(const line of Array.isArray(lines)?lines:[]){
  const price=grossLinePence(line);
  if(price<=0)continue;
  gross+=price;
  if(tyreSale(line))tyres+=price;
  if(!generic.test(String(line?.description||'').trim()))allGeneric=false;
 }
 if(!tyres&&allGeneric&&tyreOnlyWork(job))return {gross:paidPence,tyres:paidPence};
 return gross?{gross,tyres}:{gross:paidPence,tyres:0};
}
export function invoiceBonusPence(invoice,job,paidPence,paidOn=tyreRateStartsOn){
 if(paidOn<tyreRateStartsOn)return bonusPence(paidPence,0);
 const {gross,tyres}=lineMix(invoice?.lines,job,paidPence);
 return bonusPence(gross,tyres,paidPence);
}
