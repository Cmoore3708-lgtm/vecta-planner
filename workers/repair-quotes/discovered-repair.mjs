// Discovery pilot: source evidence only. Not wired to the live quote endpoint.
// A supplier adapter must prove these fields from the selected vehicle pages.
const refuse=code=>{throw Object.assign(Error(code),{code});};
const normal=value=>typeof value==='string'?value.toLowerCase().trim().replace(/[-‐‑]/g,' ').replace(/\s+/g,' '):'';
const asVehicleId=v=>typeof v==='string'&&/^[A-HJ-NPR-Z0-9]{17}$/.test(v)?v:'';
const positions=new Set(['front','rear','left','right','upper','lower','inner','outer']);
export function partScope(value){
 const norm=normal(value).replace(/^(?:an?|the)\s+/,'').replace(/\bnear side\b|\bnearside\b/g,'left').replace(/\boff side\b|\boffside\b/g,'right');
 if(norm.length<3||norm.length>100||!/^[a-z0-9][a-z0-9 /]*$/.test(norm)
  ||/\b(?:and|or|both|pair|check|if|with|without|also|diagnose|repair|remove|refit|clean|service|supply|fit|replace|approx|test)\b/.test(norm)
  ||/^(?:\d+|one|two|three|four|five|six)\b/.test(norm)||norm.includes('/'))return null;
 const qualifiers=[],parts=[];
 for(const word of norm.split(' '))(positions.has(word)?qualifiers:parts).push(word);
 if(!parts.length||new Set(qualifiers).size!==qualifiers.length
  ||[['front','rear'],['left','right'],['upper','lower'],['inner','outer']].some(pair=>pair.every(x=>qualifiers.includes(x))))return null;
 return {searchTerm:norm,signature:[qualifiers.sort().join(' '),parts.join(' ')].join('|')};
}
export function discoverReplacement(work){
 if(typeof work!=='string'||/[\r\n]/.test(work))return null;
 const phrase=work.trim().replace(/[.!]$/,'');
 const match=phrase.match(/^(?:supply\s*(?:and|&)\s*fit|replace|fit|renew|change)\s+(.+)$/i);
 return match?partScope(match[1]):null;
}
const sameScope=(scope,description)=>scope.signature===partScope(description)?.signature;
const stampRecent=(t,now)=>Date.parse(t)>=now-15*60*1000&&Date.parse(t)<=now+60000;
// VIN is checked in-memory and is never included in the result or errors.
// Exact registration alone does not prove the same selected fitment variant.
export function reconcileDiscoveredRepair({registration,work,gsf,haynes},now=Date.now()){
 const scope=discoverReplacement(work);
 if(!scope||!/^[A-Z0-9]{2,8}$/.test(registration))refuse('UNSUPPORTED_OPERATION');
 if(gsf?.registration!==registration||haynes?.registration!==registration||gsf.selectedVehicle!==true||haynes.selectedVehicle!==true
  ||!asVehicleId(gsf.vin)||gsf.vin!==haynes.vin||typeof haynes.variant!=='string'||!haynes.variant.trim()||haynes.variant.length>250
  ||!stampRecent(gsf.checkedAt,now)||!stampRecent(haynes.checkedAt,now))refuse('REVIEW_REQUIRED');
 if(gsf.catalogueComplete!==true||!Array.isArray(gsf.parts)||!gsf.parts.length||gsf.parts.length>100||gsf.resultCount!==gsf.parts.length)refuse('REVIEW_REQUIRED');
 const ids=new Set(),available=[];
 for(const p of gsf.parts){
  if(!p||p.fitmentConfirmed!==true||p.packUnits!==1||!sameScope(scope,p.scopeLabel)||typeof p.inStock!=='boolean'
   ||p.vatBasis!=='EX_VAT'||!Number.isInteger(p.costPence)||p.costPence<0||p.costPence>10000000||(p.costPence===0&&(p.inStock!==false||p.stockEvidence!=='EXPLICIT'))
   ||typeof p.sku!=='string'||!p.sku.trim()||p.sku.length>80||ids.has(normal(p.sku)))refuse('REVIEW_REQUIRED');
  ids.add(normal(p.sku));if(p.inStock)available.push(p);
 }
 if(!available.length)refuse('OUT_OF_STOCK');
 if(haynes.operationsComplete!==true||!Array.isArray(haynes.operations)||!haynes.operations.length||haynes.operations.length>100)refuse('LABOUR_REVIEW_REQUIRED');
 const candidates=haynes.operations.filter(row=>row?.label&&/^(?:renew|replace)\s+/i.test(row.label)&&sameScope(scope,row.label.replace(/^(?:renew|replace)\s+/i,'')));
 if(candidates.length!==1)refuse('LABOUR_REVIEW_REQUIRED');
 const labour=candidates[0];
 if(!/^[0-9][A-Z0-9]{9,23}$/.test(labour.id||'')||!Number.isInteger(labour.hoursMilli)||labour.hoursMilli<1||labour.hoursMilli>100000||labour.unit!=='hours')refuse('LABOUR_REVIEW_REQUIRED');
 available.sort((a,b)=>a.costPence-b.costPence||a.sku.localeCompare(b.sku));
 // A minimal, internal evidence envelope: no customer identifiers besides request registration.
 return {registration,variant:haynes.variant,scope:scope.searchTerm,part:{sku:available[0].sku,description:available[0].scopeLabel,costPence:available[0].costPence},labour:{id:labour.id,label:labour.label,hoursMilli:labour.hoursMilli,unit:labour.unit},checkedAt:new Date(Math.min(Date.parse(gsf.checkedAt),Date.parse(haynes.checkedAt))).toISOString()};
}
