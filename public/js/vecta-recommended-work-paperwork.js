// Only render the vetted, structured recommendations supplied by the workshop.
// This is not a source of service checklist ticks or customer-facing notes.
const marker = '[data-vecta-recommended-paperwork]';
const stateLabels = new Map([
 ['approved','Approved'], ['completed','Completed'], ['suggested','Suggested'],
 ['checked','Checked'], ['deferred','Deferred'], ['declined','Declined'], ['draft','Awaiting quote'], ['awaiting','Awaiting approval'],
]);
const stableKey = /^[a-z0-9][a-z0-9_.:/-]{0,179}$/i;
const printText = (value,max) => typeof value==='string'?value.trim().replace(/\s+/g,' ').slice(0,max).trimEnd():'';

export function renderRecommendedWorkOnSheet(sheet,{items}={}){
 if(!sheet?.querySelector)return null;
 const previous=sheet.querySelector(marker);
 const footer=sheet.querySelector('.ssFooter');
 if(!footer){previous?.remove();return null;}

 const unique=new Map();
 for(const item of Array.isArray(items)?items:[]){
  if(!item||typeof item.key!=='string'||!stableKey.test(item.key)||!stateLabels.has(item.state))continue;
  const label=printText(item.label,120);
  if(!label)continue;
  const key=item.key.toLowerCase(), old=unique.get(key);
  // A duplicate completed entry must not regress to approved or suggested.
  if(!old||old.state!=='completed')unique.set(key,{key,label,reason:printText(item.reason,200),state:item.state});
 }
 if(!unique.size){previous?.remove();return null;}
 const document=sheet.ownerDocument;
 const element=(tag,className,text)=>{
  const node=document.createElement(tag);
  node.className=className;
  if(text)node.textContent=text;
  return node;
 };
 const container=element('section','ssRecommendedWork');
 container.setAttribute('data-vecta-recommended-paperwork','');
 container.setAttribute('aria-label','Recommended work');
 container.dataset.recommendationCount=String(unique.size);
 const work=[],advisories=[];
 for(const item of unique.values())(item.state==='approved'||item.state==='completed'?work:advisories).push(item);
 for(const [heading,rows] of [['Work to carry out',work],['Advisories',advisories]]){
  if(!rows.length)continue;
  const group=element('div','ssRecommendedWorkGroup');
  const list=element('ul','ssRecommendedWorkList');
  group.append(element('h3','ssRecommendedWorkHeading',heading),list);
  for(const {key,label,reason,state} of rows){
   const row=element('li','ssRecommendedWorkItem');row.dataset.recommendationKey=key;
   row.append(element('strong','ssRecommendedWorkLabel',label),document.createTextNode(' '),element('span','ssRecommendedWorkState','('+stateLabels.get(state)+')'));
   if(reason)row.append(document.createTextNode(' — '),element('span','ssRecommendedWorkReason',reason));
   list.append(row);
  }
  container.append(group);
 }
 previous?.remove();
 footer.before(container);
 return container;
}
