import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const source=fs.readFileSync('public/js/vecta-job-mot-advisories.js','utf8');
const bookingRules=fs.readFileSync('public/js/vecta-booking-rules.js','utf8');
const html='<main><input id="job_registration"><input type="checkbox" id="job_no_vehicle"><div class="field"><label>Last MOT mileage</label><input type="number" id="job_mileage" value="64000"></div><input id="job_current_mileage" value="65123"><section class="jobMotAdvisories"><h3>Previous MOT advisories</h3><div data-mot-history-body></div></section></main>';
const tests=[
 {completedDate:'2024-04-08',testResult:'PASSED',defects:[{type:'ADVISORY',text:'Older test only'}]},
 {completedDate:'2025-04-10',testResult:'FAILED',defects:[{type:'MAJOR',text:'Major defect'},{type:'ADVISORY',text:'Rear tyre worn <inside>'},{type:'MINOR',text:'Minor defect'}]}
];
function setup(job,fetchVehicle,{online=true,records=[],store=new Map(),requests=[]}={}){
 const {document,window}=parseHTML(html),modal=document.querySelector('main');
 const input=modal.querySelector('#job_registration');input.value=job.registration;
 const timers=new Map(),navigator={onLine:online};let id=0;
 window.app={websiteRequests:requests};
 vm.runInNewContext(bookingRules,{window});
 vm.runInNewContext(source,{window,document,navigator,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},setTimeout(fn){timers.set(++id,fn);return id},clearTimeout:i=>timers.delete(i)});
 const mount=()=>window.VectaJobMotAdvisories.mount(modal,job,{fetchVehicle,localRecords:records});
 mount();
 return {input,window,mount,document,navigator,choice:()=>modal.querySelector('.jobMotAdvisories').dataset.advisoryChoice,heading:()=>modal.querySelector('.jobMotAdvisories h3').textContent,mileage:modal.querySelector('#job_last_mot_mileage'),body:()=>modal.querySelector('[data-mot-history-body]').textContent,async flush(){const pending=[...timers.values()];timers.clear();await Promise.all(pending.map(f=>f()))}};
}
test('every fresh card shows advisories from the latest test, even after a failed MOT; reopening uses the recent result',async()=>{
 let count=0;const t=setup({registration:'AB12 CDE'},async()=>{count++;return {registration:'AB12CDE',motTests:tests}});
 await t.flush();t.mount();await t.flush();assert.equal(count,1);
 assert.match(t.body(),/10\/04\/2025.*Rear tyre worn <inside>/);
 assert.doesNotMatch(t.body(),/Older test|Major defect|Minor defect/);
});
test('no MOT history, a clear latest MOT, and an unavailable lookup render different messages',async()=>{
 const none=setup({registration:'AB12CDE'},async()=>({motTests:[]}));await none.flush();assert.match(none.body(),/No MOT test history/);
 const clear=setup({registration:'AB12CDE'},async()=>({motTests:[tests[0],{completedDate:'2026-10-10',defects:[]}]}));await clear.flush();assert.match(clear.body(),/No advisories/);assert.doesNotMatch(clear.body(),/Older test/);
 const unavailable=setup({registration:'AB12CDE'},async()=>{throw Error('offline')});await unavailable.flush();assert.match(unavailable.body(),/unavailable/);assert.doesNotMatch(unavailable.body(),/No advisories/);
});
test('saved advisories on another job are available offline only for the matching registration',async()=>{
 const t=setup({registration:'AB12 CDE'},()=>assert.fail('Offline lookup'),{online:false,records:[{registration:'AB12CDE',mot_advisories:'Bearing play'},{registration:'OTHER',mot_advisories:['Other car']}]});
 assert.match(t.body(),/Bearing play/);assert.doesNotMatch(t.body(),/Other car/);
 t.input.value='CD34EFG';t.input.dispatchEvent(new t.window.Event('input'));assert.match(t.body(),/unavailable while offline/);assert.doesNotMatch(t.body(),/Bearing play/);
});
test('a delayed first registration cannot overwrite the replacement vehicle',async()=>{
 let release;const pending=new Promise(resolve=>{release=resolve});
 const t=setup({registration:'AB12CDE'},async reg=>reg==='AB12CDE'?pending:{registration:reg,motTests:[]});
 const first=t.flush();t.input.value='CD34EFG';t.input.dispatchEvent(new t.window.Event('input'));await t.flush();
 release({registration:'AB12CDE',motTests:[{...tests[1],odometerValue:'90000',odometerUnit:'MI'}]});await first;
 assert.equal(t.mileage.value,'');assert.equal(t.mileage.placeholder,'No reading');
 assert.match(t.body(),/No MOT test history/);assert.doesNotMatch(t.body(),/Rear tyre worn/);
});
test('a reopened job upgrades its advisories-only cache and keeps the DVSA reading apart from job and current mileage',async()=>{
 const registration='AB12CDE',key='vecta_job_mot_advisories_v1';
 const store=new Map([[key,JSON.stringify({[registration]:{checked:Date.now(),date:'2025-04-10',lines:[]}})]]);
 let requests=0;
 const t=setup({registration},async()=>{requests++;return {registration,motTests:[{...tests[1],odometerValue:'60734',odometerUnit:'MI'}, {...tests[0],odometerValue:'50000',odometerUnit:'MI'}]};},{store});
 await t.flush();
 assert.equal(requests,1);assert.equal(t.mileage.value,'60,734 mi');assert.equal(t.mileage.readOnly,true);
 assert.equal(t.document.querySelector('#job_current_mileage').value,'65123');assert.equal(t.document.querySelector('#job_mileage').value,'64000');
 const reopened=setup({registration},()=>assert.fail('Offline lookup'),{online:false,store});
 assert.equal(reopened.mileage.value,'60,734 mi');
});
test('an unreadable latest test never displays an older reading, a booking estimate or zero by default',async()=>{
 const t=setup({registration:'AB12CDE'},async()=>({motTests:[{...tests[0],odometerValue:'50000'},{...tests[1],odometerResultType:'NO_ODOMETER',odometerValue:'0'}]}));
 await t.flush();assert.equal(t.mileage.value,'');assert.equal(t.mileage.placeholder,'No reading');
});
test('reconnection fills an offline empty box and preserves a genuine zero and its kilometre unit',async()=>{
 const t=setup({registration:'AB12CDE'},async()=>({motTests:[{...tests[1],odometerValue:0,odometerUnit:'KM',odometerResultType:'READ'}]}),{online:false});
 assert.equal(t.mileage.placeholder,'Unavailable');t.navigator.onLine=true;t.window.dispatchEvent(new t.window.Event('online'));
 await t.flush();assert.equal(t.mileage.value,'0 km');
});

const chosenLines=['Rear tyre worn <inside>','Minor defect'];
const chosenDate='2025-04-10';
const structuredChoice=(answer,overrides={})=>({version:1,parts:'budget',serious_repairs:'book_later',mot_advisory_choice:{answer,registration:'AB12CDE',test_date:chosenDate,advisories:chosenLines,...overrides}});
const choiceJob=(answer,overrides={})=>({registration:'AB12 CDE',id:'job1',website_request_id:'request1',customer_note:'[[VECTA_WEB_DETAILS:'+encodeURIComponent(JSON.stringify({customer_preferences:structuredChoice(answer,overrides)}))+']]'});
const matchingLookup=async()=>({registration:'AB12CDE',motTests:tests});
test('the job card renders explicit yes green and no red with unambiguous headings and no repair authorisation',async()=>{
 for(const answer of ['yes','no']){
  const t=setup(choiceJob(answer),matchingLookup);
  await t.flush();
  assert.equal(t.choice(),answer);
  assert.equal(t.heading(),answer==='yes'?'Customer would like these done':'Customer does not want these done');
  assert.match(t.body(),answer==='yes'?/Check first; confirm any additional repairs/:/Check and advise if repairs are needed/);
  assert.match(t.body(),/Rear tyre worn <inside>/);
  assert.doesNotMatch(t.body(),/Major defect|Minor defect/);
 }
 const css=fs.readFileSync('public/js/job-card-compact.css','utf8');
 assert.match(css,/\#jobModal \.jobMotAdvisories\{--job-section-bg:#f1f3f5;--job-section-border:#cbd5e1/);
 assert.match(css,/\#jobModal \.jobMotAdvisories\[data-advisory-choice="no"\]\{--job-section-bg:#fff5f5;--job-section-border:#dc2626/);
 assert.match(css,/\#jobModal \.jobMotAdvisories\[data-advisory-choice="yes"\]\{--job-section-bg:#ecfdf5;--job-section-border:#15803d/);
});
test('new, missing, changed date, mixed findings, invalid registration or unconfirmed complete history cannot inherit a decision',async()=>{
 for(const override of [{registration:'CD34EFG'},{test_date:'2024-04-08'},{test_date:''},{advisories:['Rear tyre worn <inside>']},{advisories:[...chosenLines,'Extra advisory']},{advisories:['Different']}]) {
  const t=setup(choiceJob('yes',override),matchingLookup);await t.flush();
  assert.equal(t.choice(),'unknown');assert.equal(t.heading(),'Previous MOT advisories');
  assert.match(t.body(),/Customer choice not confirmed/);
 }
 for(const lookup of [async()=>({registration:'AB12CDE',advisories:chosenLines}),async()=>({motTests:tests}),async()=>({registration:'AB12CDE',motTests:[{...tests[1],completedDate:'2025-04-11'}]}),async()=>({registration:'AB12CDE',motTests:[{...tests[1],defects:[]}]})]){
  const t=setup(choiceJob('yes'),lookup);await t.flush();assert.equal(t.choice(),'unknown');
 }
});
test('explicit yes remains in the saved job snapshot offline, but old incomplete cache, changed vehicle and missing data stay neutral',async()=>{
 const store=new Map(),online=setup(choiceJob('yes'),matchingLookup,{store});await online.flush();assert.equal(online.choice(),'yes');
 const offline=setup(choiceJob('yes'),()=>assert.fail('offline'),{online:false,store});
 assert.equal(offline.choice(),'yes');assert.match(offline.body(),/Showing saved MOT history while offline/);
 offline.input.value='CD34EFG';offline.input.dispatchEvent(new offline.window.Event('input'));assert.equal(offline.choice(),'unknown');
 offline.input.value='AB12 CDE';offline.input.dispatchEvent(new offline.window.Event('input'));assert.equal(offline.choice(),'yes');
 const oldCache=new Map([['vecta_job_mot_advisories_v1',JSON.stringify({AB12CDE:{checked:Date.now(),date:chosenDate,mileage:'100 mi',lines:[chosenLines[0]]}})]]);
 const stale=setup(choiceJob('yes'),()=>assert.fail('offline'),{online:false,store:oldCache});assert.equal(stale.choice(),'unknown');
 const no=setup({registration:'AB12CDE'},matchingLookup);await no.flush();assert.equal(no.choice(),'unknown');
});
test('legacy yes is recognised only from the exact linked original booking registration and complete list, never edited work or absence',async()=>{
 const work='MOT Advisories, customer would like these done: '+chosenLines.join('; ')+'\n\nFull Service';
 const request={id:'request1',job_id:'job1',registration:'AB12 CDE',work_required:work,created_at:'2025-04-11T09:00:00Z'};
 const job={registration:'AB12 CDE',id:'job1',website_request_id:'request1',work_required:work};
 for(const [requests,expected] of [[[request],'yes'],[[],'unknown'],[[{...request,registration:'CD34EFG'}],'unknown'],[[{...request,work_required:'Full Service'}],'unknown'],[[{...request,work_required:work.replace('Minor defect','Another') }],'unknown'],[[{...request,id:'request2'}],'unknown'],[[{...request,created_at:'2025-04-09T09:00:00Z'}],'unknown'],[[{...request,created_at:'2025-04-10T09:00:00Z'}],'unknown'],[[{...request,created_at:''}],'unknown'],[[{...request,created_at:'invalid'}],'unknown'],[[{...request,created_at:'2025-04-31T09:00:00Z'}],'unknown']]){
  const t=setup(job,matchingLookup,{requests});await t.flush();assert.equal(t.choice(),expected);
 }
 const conflict=setup(choiceJob('yes'),matchingLookup,{requests:[{...request,customer_preferences:structuredChoice('no')}]});
 await conflict.flush();assert.equal(conflict.choice(),'unknown');
});
test('a delayed or newer different lookup clears the previous green state',async()=>{
 const store=new Map(),online=setup(choiceJob('yes'),matchingLookup,{store});await online.flush();
 const refreshed=setup(choiceJob('yes'),async()=>({registration:'AB12CDE',motTests:[{...tests[1],completedDate:'2025-04-11',defects:[{type:'ADVISORY',text:'Another finding'}]}]}),{store});
 // The short fresh-cache window in the original renderer suppresses lookups;
 // explicitly accept a newer matching-registration result as the live lookup does.
 refreshed.window.VectaJobMotAdvisories.accept('AB12 CDE',{registration:'AB12CDE',motTests:[{...tests[1],completedDate:'2025-04-11',defects:[{type:'ADVISORY',text:'Another finding'}]}]});
 assert.equal(refreshed.choice(),'unknown');assert.match(refreshed.body(),/Another finding/);
});

test('local partial DVSA records and cached incomplete findings cannot colour an advisory choice',()=>{
 const job={...choiceJob('yes'),lookupPartial:true,dvsa_mot_tests:tests};
 const t=setup(job,()=>assert.fail('offline'),{online:false});
 assert.match(t.body(),/Rear tyre worn/);assert.equal(t.choice(),'unknown');
});
