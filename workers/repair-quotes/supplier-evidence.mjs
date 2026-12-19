// Read-only, provider-layout adapter for use in page.evaluate after navigation.
// Selectors are calibrated once per supplier layout, never supplied by quote text.
// Returns ephemeral identity evidence: never log/persist this result as-is.
export function readSupplierRepairEvidence(input, doc=globalThis.document){
 const {source,registration,selectors:s}=input||{};
 const labour=source==='haynes';
 const fail=reason=>{throw Error((labour?'LABOUR_REVIEW_REQUIRED':'REVIEW_REQUIRED')+':'+reason);};
 if(!['gsf','haynes'].includes(source)||!/^[A-Z0-9]{2,8}$/.test(registration||'')||!s)fail('INVALID_CAPTURE');
 const clean=x=>String(x??'').replace(/\s+/g,' ').trim();
 const visible=el=>{
  for(let node=el;node&&node.nodeType===1;node=node.parentElement){
   if(node.hidden||node.getAttribute('aria-hidden')==='true'||node.hasAttribute('inert'))return false;
   const style=doc.defaultView?.getComputedStyle?.(node);
   if(style&&(style.display==='none'||['hidden','collapse'].includes(style.visibility)))return false;
  }
  return true;
 };
 const find=(parent,key,hidden=false)=>{
  if(typeof s[key]!=='string'||!s[key].trim()||s[key].length>250)fail('MISSING_CALIBRATION');
  return [...parent.querySelectorAll(s[key])].filter(el=>hidden||visible(el));
 };
 const one=(parent,key)=>{
  const matches=find(parent,key);
  if(matches.length!==1)fail('AMBIGUOUS_'+key.toUpperCase());
  return matches[0];
 };
 const value=(parent,key)=>{
  const text=clean(one(parent,key).textContent);
  if(!text||text.length>250)fail('INVALID_'+key.toUpperCase());
  return text;
 };
 const root=one(doc,'root'),identity=one(root,'identity'),results=one(root,'results');
 if(identity.contains(results)||results.contains(identity))fail('UNSCOPED_LAYOUT');
 const plate=value(identity,'registration').toUpperCase().replace(/\s/g,'');
 const vin=value(identity,'vin').toUpperCase();
 if(plate!==registration||!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin))fail('WRONG_VEHICLE');
 // Positively verify the complete-results indicator; matching a count on a partial
 // page is not proof. Rejected layouts include still-loading and clipped groups.
 if(!['COMPLETE','ALL RESULTS'].includes(value(results,'complete').toUpperCase())
  ||find(results,'unresolved').length)fail('INCOMPLETE_RESULTS');
 const count=value(results,'total'), rows=find(results,'row',true), shown=rows.filter(visible);
 if(!/^\d{1,3}$/.test(count)||+count<1||+count>100||+count!==rows.length||shown.length!==rows.length
   ||rows.some(row=>rows.some(other=>other!==row&&row.contains(other))))fail('INCOMPLETE_RESULTS');
 const identityEvidence={registration:plate,vin,selectedVehicle:true,checkedAt:new Date().toISOString()};
 if(labour){
  if(value(results,'units').toUpperCase()!=='HOURS')fail('UNVERIFIED_UNITS');
  const operations=rows.map(row=>{
   const label=value(row,'label'),id=value(row,'id'),time=value(row,'hours');
   if(!/^[0-9][A-Z0-9]{9,23}$/.test(id)||!/^\d{1,3}(?:[.,]\d{1,3})?$/.test(time))fail('UNVERIFIED_OPERATION');
   const hoursMilli=Math.round(Number(time.replace(',','.'))*1000);
   if(!Number.isInteger(hoursMilli)||hoursMilli<1||hoursMilli>100000)fail('UNVERIFIED_OPERATION');
   return {label,id,hoursMilli,unit:'hours'};
  });
  return {...identityEvidence,variant:value(identity,'variant'),operationsComplete:true,operations};
 }
 const parts=rows.map(row=>{
  const sku=value(row,'sku'),scopeLabel=value(row,'description');
  const amount=value(row,'price').match(/^£\s*(\d{1,3}(?:,\d{3})*|\d+)\.(\d{2})$/);
  const stock=value(row,'stock').toUpperCase(),pack=value(row,'pack');
  if(value(row,'fitment').toUpperCase()!=='FITS SELECTED VEHICLE'||value(row,'vat').toUpperCase()!=='EX VAT'
   ||!amount||!['IN STOCK','OUT OF STOCK'].includes(stock)||!/^\d{1,2}$/.test(pack)||+pack<1)fail('UNVERIFIED_PART');
  // Keep explicit unavailable placeholders in the verified count, never as purchasable offers.
  const costPence=Number(amount[1].replaceAll(',',''))*100+Number(amount[2]);
  if(!Number.isSafeInteger(costPence)||costPence<0||costPence>10000000||(costPence===0&&stock!=='OUT OF STOCK'))fail('UNVERIFIED_PART');
  return {sku,scopeLabel,fitmentConfirmed:true,vatBasis:'EX_VAT',inStock:stock==='IN STOCK',stockEvidence:'EXPLICIT',packUnits:+pack,costPence};
 });
 return {...identityEvidence,catalogueComplete:true,resultCount:rows.length,parts};
}
