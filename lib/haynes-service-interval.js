// Haynes maintenance-period labels describe cumulative milestones, not the
// miles to add to the last service. Only derive a recurring increment from
// the selected, vehicle-specific schedule; never from an individual part's
// replacement text or a different schedule/visit.
const periodId = /^mp_\d+$/;
const mileageLabel = /^(every\s+)?(\d{1,7}|\d{1,3}(?:,\d{3})+)\s+miles(?:\s*\/\s*(\d{1,4})\s+months)?$/i;
function parseMileageLabel(label) {
 if(typeof label!=='string')return null;
 const match=label.trim().replace(/\s*\((?:OEM|OE):\s*[^()]+\)\s*$/i,'').match(mileageLabel);
 if(!match)return null;
 const miles=Number(match[2].replaceAll(',','')),months=match[3]?Number(match[3]):null;
 return miles>0&&miles<=2000000&&(months===null||months>0)?{miles,months,recurring:!!match[1]}:null;
}
const usableInterval=miles=>Number.isSafeInteger(miles)&&miles>=1000&&miles<=100000;

export function haynesServiceInterval(data,registration,serviceMileage) {
 if(data?.source!=='HaynesPro'||data.vehicle?.source!=='HaynesPro'||data.vehicle.registration!==registration||
  !/^t_\d+$/.test(data.vehicle.typeId||'')||!/^ms_\d+$/.test(data.system||'')||!periodId.test(data.period||'')||
  data.mileage!==serviceMileage||!Array.isArray(data.parts)||!data.parts.length||!Array.isArray(data.periods)||
  !data.periods.length||data.periods.length>100||!Number.isFinite(Date.parse(data.fetchedAt)))return null;
 const ids=new Set(),periods=[];
 for(const row of data.periods){
  if(!periodId.test(row?.id||'')||ids.has(row.id))return null;
  ids.add(row.id);
  // Haynes includes explicitly separate inspection offers in the same menu.
  // They are not maintenance milestones; never treat an offer as the selected service.
  if(typeof row.label==='string'&&/^Special offer:\s+\S/i.test(row.label.trim())){if(row.id===data.period)return null;continue;}
  const parsed=parseMileageLabel(row.label);if(!parsed)return null;
  periods.push({id:row.id,...parsed});
 }
 const selected=periods.find(p=>p.id===data.period),label=parseMileageLabel(data.schedule);
 if(!selected||!label||selected.miles!==label.miles||selected.months!==label.months||selected.recurring!==label.recurring)return null;
 // A single explicitly recurring choice is sufficient. Conflicting choices
 // or mixed recurring and milestone labels are not interchangeable.
 if(selected.recurring)return periods.every(p=>p.recurring&&p.miles===selected.miles&&p.months===selected.months)&&usableInterval(selected.miles)?selected.miles:null;
 if(periods.some(p=>p.recurring))return null;
 periods.sort((a,b)=>a.miles-b.miles);
 if(periods.some((p,i)=>i>0&&p.miles===periods[i-1].miles))return null;
 const index=periods.findIndex(p=>p.id===data.period);
 // If the work was done at the exact selected scheduled odometer, even an
 // irregular next explicit milestone is usable. Otherwise require a clear
 // recurring series (at least three consecutive, equally spaced milestones).
 if(serviceMileage===selected.miles&&index<periods.length-1){
  const next=periods[index+1];
  if((selected.months===null&&next.months===null||selected.months!==null&&next.months!==null&&next.months>selected.months)&&usableInterval(next.miles-selected.miles))return next.miles-selected.miles;
 }
 if(periods.length<3)return null;
 const interval=periods[1].miles-periods[0].miles;
 const months=periods[0].months===null?null:periods[1].months===null?NaN:periods[1].months-periods[0].months;
 if(!usableInterval(interval)||months!==null&&!(months>0))return null;
 if(!periods.every((p,i)=>p.miles===periods[0].miles+i*interval&&(months===null?p.months===null:p.months===periods[0].months+i*months)))return null;
 return interval;
}

// The current Haynes worker can return the UK interval menu before it can
// open the full parts sheet. Capture a regular sequence from that menu alone,
// never a selected cumulative mileage or a special inspection offer.
export function haynesMenuInterval(menu){
 if(!/^(?:Service type\s*\/\s*interval|Service interval|Maintenance schedule)$/i.test(String(menu?.label||'').trim())||
  !Array.isArray(menu.options)||menu.options.length<1||menu.options.length>100)return null;
 const ids=new Set(),periods=[];
 for(const row of menu.options){
  if(!/^ho_[a-f0-9]{24}$/.test(row?.id||'')||ids.has(row.id))return null;
  ids.add(row.id);
  if(typeof row.label==='string'&&/^Special offer:\s+\S/i.test(row.label.trim()))continue;
  const parsed=parseMileageLabel(row.label);if(!parsed)return null;
  periods.push(parsed);
 }
 if(!periods.length)return null;
 if(periods.every(p=>p.recurring))return periods.every(p=>p.miles===periods[0].miles&&p.months===periods[0].months)&&usableInterval(periods[0].miles)?periods[0].miles:null;
 if(periods.length<3||periods.some(p=>p.recurring))return null;
 periods.sort((a,b)=>a.miles-b.miles);
 const {miles,months}=periods[0];
 if(!usableInterval(miles)||!periods.every((p,i)=>p.miles===miles*(i+1)&&(months===null?p.months===null:p.months===months*(i+1))))return null;
 return miles;
}
const menuSource=(result,request,typeId)=>result?.kind==='menu_choice'&&result.menuFlow==='guided'&&result.source==='HaynesPro'&&
 result.vehicle?.source==='HaynesPro'&&result.vehicle.registration===request.registration&&result.vehicle.typeId===typeId&&
 /^t_\d+$/.test(typeId||'')&&result.mileage===request.mileage&&result.resetFrom===request.menuChoices.length&&
 Number.isFinite(Date.parse(result.fetchedAt));
function ukPath(path){
 let uk=false,countryRange=false,country=false;
 for(const row of path){
  const label=String(row.label||'').trim(),option=String(row.option||'').trim();
  if(/^Service options\s*—\s*choose an option range$/i.test(label)){countryRange=true;continue;}
  if(/^Service options$/i.test(label)){
   if(!/^United Kingdom$/i.test(option))return false;
   uk=true;country=true;continue;
  }
  if(/\(United Kingdom\)\s*$/i.test(option)||/^United Kingdom$/i.test(option))uk=true;
  if(/\b(?:special offer|severe)\b/i.test(option))return false;
 }
 return uk&&(!countryRange||country);
}
export async function confirmedHaynesMenuInterval(result,request,readPrior){
 const interval=haynesMenuInterval(result?.menu),typeId=result?.vehicle?.typeId;
 if(!interval||!Array.isArray(request.menuChoices)||!request.menuChoices.length||
  request.menuChoices.length>8||!menuSource(result,request,typeId))return null;
 const path=[];
 const prefixes=request.menuChoices.map((_,i)=>({...request,menuChoices:request.menuChoices.slice(0,i)}));
 const replies=await Promise.all(prefixes.map(readPrior));
 for(let i=0;i<request.menuChoices.length;i++){
  const prefix=prefixes[i],choice=request.menuChoices[i];
  const prior=replies[i],data=prior?.result;
  if(prior?.status!=='MATCHED'||!menuSource(data,prefix,typeId)||data.menu?.id!==choice.menu)return null;
  const picked=data.menu.options?.filter(o=>o.id===choice.option);
  if(picked?.length!==1)return null;
  path.push({label:data.menu.label,option:picked[0].label});
 }
 if(!ukPath(path))return null;
 return {source:'HaynesPro',registration:request.registration,typeId,mileage:request.mileage,interval,menu:result.menu,path,fetchedAt:result.fetchedAt};
}
export function savedHaynesMenuInterval(value,registration,mileage,job){
 if(value?.source!=='HaynesPro'||value.registration!==registration||value.mileage!==mileage||
  job!==undefined&&(value.job_id!==job||value.scope!=='full')||
  !/^t_\d+$/.test(value.typeId||'')||!Array.isArray(value.path)||!value.path.length||value.path.length>8||
  !Number.isFinite(Date.parse(value.fetchedAt))||!ukPath(value.path))return null;
 const interval=haynesMenuInterval(value.menu);
 return interval&&interval===value.interval?interval:null;
}
