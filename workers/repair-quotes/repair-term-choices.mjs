import {discoverReplacement,partScope} from './discovered-repair.mjs';

// Non-binding wording choices from a selected vehicle's compatible catalogue.
// They do not allow a quote, substitute a repair, or prove any labour match.
export function observedRepairTerms({registration,work,catalogue}={},now=Date.now()){
 const scope=discoverReplacement(work);
 if(!scope||!/^[A-Z0-9]{2,8}$/.test(registration||'')||catalogue?.registration!==registration||
    catalogue.selectedVehicle!==true||catalogue.resultsVehicleScoped!==true||catalogue.complete!==true||
    !Array.isArray(catalogue.results)||catalogue.results.length>100||catalogue.results.length!==catalogue.total)return [];
 const checkedAt=Date.parse(catalogue.checkedAt);
 if(!Number.isFinite(checkedAt)||checkedAt<now-15*60*1000||checkedAt>now+60000)return [];
 const [requiredPositions]=scope.signature.split('|'),choices=new Map();
 for(const row of catalogue.results){
  if(row?.fitmentConfirmed!==true||row.relation!=='selected-catalogue-related-term')continue;
  const option=partScope(row.scopeLabel);
  if(!option||option.signature===scope.signature||option.signature.split('|')[0]!==requiredPositions)continue;
  if(!choices.has(option.signature))choices.set(option.signature,option.searchTerm);
 }
 return [...choices.values()].sort().slice(0,5).map(searchTerm=>({searchTerm,requiresConfirmation:true}));
}
