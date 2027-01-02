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
