// Interpret only explicit manufacturer renewal instructions, not parts lists,
// summary service mileages, or age/mileage defaults. This is schedule guidance,
// not a statement of which maintenance has already been carried out.
const subjects = {
  'timing-belt': '(?:engine )?(?:(?:(?:camshaft )?timing|camshaft(?: drive)?|cam)[ -]belt|camshaft toothed[ -]belt|toothed[ -]belt\\s*\\(camshaft\\))(?:\\s+and\\s+(?:(?:the|its|belt)\\s+)*(?:tensioners?|idlers?|rollers?)(?:\\s+rollers?)?)?',
  'fuel-filter': '(?:(?:diesel )?fuel filters?|diesel filters?)',
  'spark-plugs': 'spark[ -]plugs?',
  'brake-fluid': 'brake[ -]fluid',
  'cabin-filter': '(?:cabin|pollen|dust and pollen)(?: air)? filter',
  'air-filter': '(?:engine )?air filter(?: element)?',
  'coolant': '(?:engine )?coolant',
  'auxiliary-belt': '(?:auxiliary|ancillary|accessory)(?: drive)? belt'
};
const number = '(\\d{1,3}(?:[, ]\\d{3})+|\\d+)';
const ageUnits = '(months?|years?|yrs?)';
const spelledAge = {one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12};
const numericAge = value => value.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?=\s+(?:months?|years?|yrs?)\b)/gi, word => spelledAge[word.toLowerCase()]);
const namedPlans = new Set(['schedule_choices', 'period_choices', 'menu_choice', 'manual_step', 'lubricants', 'indicator-reset']);
const tidy = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
const whole = value => Number(value.replace(/[, ]/g, ''));
const validMileage = value => Number.isSafeInteger(value) && value >= 0 && value <= 2000000;
const unknown = (evidence, extra = {}) => ({status:'unknown',dueMileage:null,evidence,...extra});
const miles = (amount,unit) => /^m(?:iles?|i\.?)$/i.test(unit) ? amount : amount / 1.609344;
const mileageFloor = amount => Math.floor(amount + 1e-9);

function explicitRule(suffix) {
  // An exact operation is not enough: read only a single unconditional
  // numerical limit or recurrence, with an explicit distance unit.
  const pattern = new RegExp(
    '^(every|each|first at|initially at|at|after)\\s*'+number+'\\s*(miles?|mi\\.?|kilomet(?:re|er)s?|km)' +
    '(?:\\s*(/|or|and|,|\\()\\s*(?:(?:every|at|after)\\s+)?'+number+'\\s*'+ageUnits+'\\)?)?' +
    '(?:\\s*[;,]?\\s*(?:whichever (?:occurs|comes) first))?$', 'i');
  const m = numericAge(suffix).replace(/^[\s:–—,-]+|[\s.;]+$/g, '').match(pattern);
  if (!m) return null;
  const distance = miles(whole(m[2]),m[3]);
  if (!Number.isFinite(distance) || distance < 1 || distance > 2000000) return null;
  const dueMonths = m[5] ? whole(m[5]) * (/^(?:year|yr)/i.test(m[6]) ? 12 : 1) : null;
  if (dueMonths !== null && !(dueMonths > 0 && dueMonths <= 1200)) return null;
  return {distance,dueMonths,recurs:/^(?:every|each)$/i.test(m[1]),both:/^and$/i.test(m[4]||'')&&!/whichever (?:occurs|comes) first/i.test(suffix)};
}

// A brake-fluid replacement rule can be on age alone. In particular, a
// first change followed by a different repeat interval is not one cadence.
function brakeAgeRule(suffix) {
  const tail=numericAge(suffix).trim().replace(/^[\s:–—,-]+|[\s.;]+$/g,'').replace(/^\((.*)\)$/,'$1').trim();
  const match=tail.match(new RegExp('^(every|each|first (?:at|after)|initially (?:at|after)|at|after)\\s*'+number+'\\s*'+ageUnits+
    '(?:\\s*(?:[,;]\\s*)?(?:and\\s+)?then\\s+(?:every|each)\\s*'+number+'\\s*'+ageUnits+')?$', 'i'));
  if(!match)return null;
  const months=(amount,unit)=>whole(amount)*(/^(?:year|yr)/i.test(unit)?12:1);
  const first=months(match[2],match[3]);
  const repeating=/^(?:every|each)$/i.test(match[1]);
  if(repeating&&match[4])return null;
  const interval=match[4]?months(match[4],match[5]):repeating?first:null;
  if(!Number.isSafeInteger(first)||first<1||first>1200||interval!==null&&(!Number.isSafeInteger(interval)||interval<1||interval>1200))return null;
  return {distance:null,dueMonths:first,recurs:interval!==null,both:false,intervalMonths:interval};
}

export function renewalDecision(data,kind,mileage) {
  if (!Object.hasOwn(subjects,kind) || !validMileage(mileage) || mileage===0) return unknown('Enter the current mileage to check Haynes.');
  if ((data?.mileage!=null && (!validMileage(data.mileage) || data.mileage!==mileage)) || namedPlans.has(data?.kind) || (data?.source&&data.source!=='HaynesPro')) return unknown('No verified Haynes schedule for this mileage.');
  const starts = new RegExp('^(?:renew|replace|change)\\s+(?:the\\s+)?'+subjects[kind]+'(?=$|[\\s:–—,-])', 'i');
  const lines = [...(Array.isArray(data?.additional)?data.additional:[]),...(Array.isArray(data?.operations)?data.operations:[])].map(tidy).filter(Boolean);
  const rules = [];
  let ambiguousRule=false;
  for(const evidence of new Set(lines)) {
    const prefix=evidence.match(starts);
    if(!prefix)continue;
    const tail=evidence.slice(prefix[0].length);
    const rule=explicitRule(tail)||(['brake-fluid','coolant','cabin-filter','air-filter','auxiliary-belt'].includes(kind)?brakeAgeRule(tail):null);
    if(rule)rules.push({...rule,evidence});
    else if(tail && /\d|if\b|unless\b|whichever\b|severe\b|except\b/i.test(numericAge(tail)))ambiguousRule=true;
  }
  if (!rules.length) return unknown('Haynes did not give a verified renewal mileage.');
  const first=rules[0];
  if (ambiguousRule || rules.some(rule => rule.distance!==first.distance || rule.recurs!==first.recurs || rule.dueMonths!==first.dueMonths || rule.both!==first.both || rule.intervalMonths!==first.intervalMonths)) return unknown('Haynes lists different or conditional renewal intervals. Check the matched schedule.');
  const {distance,dueMonths,recurs,both,evidence}=first;
  if(distance===null){
    const result={status:'unknown',dueMileage:null,evidence,dueMonths,firstDueMonths:dueMonths,intervalMonths:first.intervalMonths};
    const age=data?.ageMonths;
    if(!Number.isSafeInteger(age)||age<0||age>1200)return result;
    if(age<dueMonths){result.status='no';return result;}
    if(!recurs){result.status='yes';return result;}
    const elapsed=age-dueMonths;
    result.dueMonths=dueMonths+Math.floor(elapsed/first.intervalMonths)*first.intervalMonths;
    if(elapsed%first.intervalMonths===0)result.status='yes';
    else result.historyNeeded=true;
    return result;
  }
  const firstMileage=mileageFloor(distance);
  const result={status:'unknown',dueMileage:firstMileage,evidence,dueMonths,...(recurs?{intervalMileage:firstMileage}:{}),...(both?{both:true}:{})};
  const knownAge=Number.isSafeInteger(data?.ageMonths)&&data.ageMonths>=0&&data.ageMonths<=1200;
  const ageReached=dueMonths!==null&&knownAge&&data.ageMonths>=dueMonths;
  const ageAtLimit=ageReached&&data.ageMonths===dueMonths;
  const reached=mileage>=firstMileage;

  if (!recurs) {
    if ((reached && (!both || dueMonths===null || ageReached)) || (!both && ageReached)) result.status='yes';
    else if (dueMonths===null || knownAge) result.status='no';
    return result;
  }
  if (!reached) {
    if (ageAtLimit&&!both) result.status='yes';
    else if (ageReached&&!both) result.historyNeeded=true;
    else if(dueMonths===null||knownAge) result.status='no';
    return result;
  }
  // Exact published mileage milestones are due by the schedule. Between
  // milestones Haynes cannot tell us when the vehicle was actually serviced.
  const steps=Math.floor((mileage + 0.999999999) / distance);
  result.dueMileage=mileageFloor(Math.max(1,steps)*distance);
  if(both&&dueMonths!==null&&!knownAge)return result;
  const ageReachedForMilestone=dueMonths===null||(knownAge&&data.ageMonths>=steps*dueMonths);
  if(result.dueMileage===mileage&&(!both||ageReachedForMilestone))result.status='yes';
  else if(both&&!ageReachedForMilestone)result.status='no';
  else result.historyNeeded=true;
  return result;
}
