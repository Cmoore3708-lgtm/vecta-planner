import test from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/vecta-booking-rules.js';
import {parseHTML} from 'linkedom';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {customerWork} from '../../lib/customer-portal.js';
const source=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const gather=source.slice(source.indexOf('function gatherJob(id){'),source.indexOf('\nvar VECTA_DELETED_JOB_IDS_KEY'));
const escape=text=>String(text??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
const {serviceCardDescription:format}=globalThis.VectaBookingRules;
const offer='MOT + Service offer: £5 discount.';
const quote='Service price agreed: £130.00 including VAT.\nQuote: sample · Policy: sample\nOil specification: GSF vehicle-applied oil recommendation\nComma SYNER-Z 5W-30 - 5L [SYZ5L] · Required 5L; charged 5L\nDriveTec Oil Filter - Insert Filter [L11.0221] × 1';

test('interim card shows the agreed five lines and uses required oil quantity',()=>{
  const work=[offer,'Interim Service',quote].join('\n\n');
  const result=format(work,'MOT || Oil & Filter Change',false);
  assert.equal(result,[offer,'Interim Service','Engine oil: 5W-30','Required 5L','Oil Filter - Insert Filter'].join('\n'));
  assert.equal(format(work.replace('Required 5L','Required 4.3L'),'Interim Service',true),result.replace(offer,'MOT').replace('Required 5L','Required 4.3L'));
});
test('full service lists quoted filters and preserves customer work and real oil specifications',()=>{
  const work=['Investigate a knock on turns','Full Service',quote.replace('GSF vehicle-applied oil recommendation','VW 507 00')+'\nMann Cabin Filter [C1] × 1\nBosch Air Filter [A1] × 1','Check fuel filter history before ordering'].join('\n\n');
  assert.equal(format(work,'Full Service',false),'Investigate a knock on turns\nFull Service\nOil specification: VW 507 00\nEngine oil: 5W-30\nRequired 5L\nOil Filter - Insert Filter\nCabin Filter\nAir Filter\nCheck fuel filter history before ordering');
  assert.equal(format('Investigate a knock','Full Service',false),null);
});

test('an engine-size estimate lists engine oil and the booked full-service filters without inventing a grade or fill',()=>{
  const work='Full Service\n\nBooking guide total: £180.00 including VAT.\nGuide price based on engine size.';
  assert.equal(format(work,'Full Service',false),'Full Service\nEngine oil\nOil Filter\nAir Filter\nCabin Filter');
  assert.doesNotMatch(format(work,'Full Service',false,'Electric'),/Engine oil/);
  assert.equal(format(work.replace('Full Service','Full Service\nEngine oil: verify in workshop'),'Full Service',false).match(/Engine oil/g).length,1);
});

test('editing compact service cards saves the entire quote and edited instructions for linked and standalone jobs',()=>{
  for(const [type,linked] of [['Full Service',false],['Interim Service',true]]){
    const raw='Check cold start\n'+type+'\n\n'+quote;
    const saved={id:'example-'+type,work_required:raw,job_type:type,customer_account:'Staff',amount_quoted:130,customer_note:'Unchanged '+(linked?' || Website request ID: fake-request':'')};
    const setup=(record,mechanic=false)=>{
      const scope={window:{VectaBookingRules:globalThis.VectaBookingRules,VECTA_MECHANIC_DEPLOYMENT:mechanic},app:{jobs:[record],websiteRequests:linked?[{id:'fake-request',work_required:'Do not recover the quote from here'}]:[]}};
      const html=globalThis.VectaBookingRules.jobDescriptionSection(record,mechanic?{editor:'read only'}:null,linked,()=>'',()=>'',escape);
      const {document}=parseHTML(html);
      const input=document.getElementById('job_work_required');
      Object.defineProperty(input,'defaultValue',{value:input.value});
      const ctx=vm.createContext({...scope,document,syncPrivatePricingTotal:()=>[],gatherJobPartsEditor:()=>[],
        noteWithPrivatePricing:x=>x,noteWithJobParts:x=>x,dvsaAdvisoryArray:x=>x||[],fleetNormaliseCustomer:x=>x,fleetIsContractorIncome:()=>false,
        jobTypeStorageValue:x=>x,jobTypeValues:x=>[x.job_type],hasMotJobType:()=>false,setMotTimeOnNote:x=>x,
        carryOverMeta:()=>null,isUnallocatedJob:()=>false,isVehicleTaxJob:()=>false,normalisePartsStatus:()=>'',calculatedPartsStatus:()=>''});
      vm.runInContext(gather,ctx);
      return {document,input,save:()=>ctx.gatherJob(record.id)};
    };
    const work=setup(saved);
    assert.equal(work.document.querySelector('[data-service-description-summary],details'),null);
    assert.match(work.input.value,/Check cold start/);
    assert.match(work.input.value,/Engine oil: 5W-30 · 5 L required/);
    assert.match(work.input.value,/Oil Filter - Insert Filter/);
    assert.doesNotMatch(work.input.value,/SYZ5L|£130|Quote: sample|L11.0221|Oil specification|charged/);
    assert.equal(work.save().work_required,raw);
    work.input.value=work.input.value.replace('Check cold start','Check for a rattle at cold start')+'\nCall before ordering extras';
    const persisted=JSON.parse(JSON.stringify(work.save()));
    assert.match(persisted.work_required,/Quote: sample · Policy: sample/);
    assert.match(persisted.work_required,/\[SYZ5L\] · Required 5L; charged 5L/);
    assert.match(persisted.work_required,/Check for a rattle at cold start/);
    assert.equal(persisted.amount_quoted,130);
    const reopened=setup(persisted);
    assert.match(reopened.input.value,/Call before ordering extras/);
    assert.doesNotMatch(reopened.input.value,/SYZ5L|£130|Quote: sample|L11.0221/);
    assert.equal(reopened.save().work_required,persisted.work_required);
    const mechanic=setup(persisted,true);
    assert.equal(mechanic.document.querySelector('[data-full-service-editor], details'),null);
    assert.doesNotMatch(mechanic.document.toString(),/SYZ5L|£130|L11.0221/);
    assert.equal(mechanic.save().work_required,persisted.work_required);
  }
});

test('tapping the compact description opens and focuses the editable field; mechanics stay read-only',()=>{
  const {window,document}=parseHTML('<main id="jobModal"></main>');
  const helpers=readFileSync(new URL('../../public/js/vecta-booking-rules.js',import.meta.url),'utf8');
  vm.runInNewContext(helpers,{window,queueMicrotask});
  const job={id:'editable-service',job_type:'Full Service',work_required:'Full Service\n\nBooking guide total: £180.00 including VAT.\nGuide price based on engine size.'};
  const root=document.querySelector('main');
  for(const mechanic of [false,true]){
    root.innerHTML=window.VectaBookingRules.jobDescriptionSection(job,mechanic?{editor:'Read only'}:null,true,()=>'',()=>'',escape);
    const editor=root.querySelector('#job_work_required'),summary=root.querySelector('[data-service-description-summary]');
    if(mechanic){assert.equal(summary,null);assert.equal(editor.hasAttribute('readonly'),true);continue;}
    const details=editor.closest('details');
    assert.equal(details.hasAttribute('open'),false);
    let focused=0;editor.focus=()=>{focused++;};
    summary.dispatchEvent(new window.Event('click',{bubbles:true,cancelable:true}));
    assert.equal(details.open,true);
    assert.equal(focused,1);
    assert.equal(editor.value,job.work_required);
    details.open=false;
    const enter=new window.Event('keydown',{bubbles:true,cancelable:true});
    Object.defineProperty(enter,'key',{value:'Enter'});
    summary.dispatchEvent(enter);
    assert.equal(details.open,true);
    assert.equal(focused,2);
  }
});


test('quote editor keeps actual oil approvals and customer decisions, even when work is edited between quoted parts',()=>{
  const render=work=>parseHTML(globalThis.VectaBookingRules.jobDescriptionSection({work_required:work,job_type:'Interim Service'},null,true,()=>'',()=>'',escape)).document.getElementById('job_work_required');
  const raw='NEVOS vehicle: NO\nCurrent mileage unknown.\nInterim Service, oil, oil filter, air filter, rear pads.\nInterim Service\n\n'+quote.replace('GSF vehicle-applied oil recommendation','VW 507 00')+'\nBosch Air Filter [A1] × 2\n\nBrake fluid — Customer declined replacement.';
  const input=render(raw);
  assert.match(input.value,/Oil specification: VW 507 00/);
  assert.match(input.value,/Air Filter × 2/);
  assert.match(input.value,/Brake fluid — Customer declined replacement/);
  assert.doesNotMatch(input.value,/NEVOS|mileage unknown|\nInterim Service\n|Quote:|Policy:|\[A1\]/);
  input.value=input.value.replace('Air Filter × 2','Check the air box first\n\nAir Filter × 2');
  const saved=globalThis.VectaBookingRules.saveQuotedServiceEditor(input,raw),reopened=render(saved);
  assert.match(saved,/Policy: sample/);
  assert.match(saved,/\[A1\] × 2/);
  assert.match(reopened.value,/Check the air box first/);
  assert.match(customerWork(saved),/Check the air box first/);
  assert.doesNotMatch(customerWork(saved),/Policy:|\[A1\]/);
  assert.doesNotMatch(reopened.value,/Policy:|\[A1\]/);
  const handWritten=render('Check cold start\nQuote: customer asks for a call');
  assert.equal(handWritten.hasAttribute('data-service-quote-source'),false);
  assert.match(handWritten.value,/Quote: customer asks for a call/);
});

test('website requests list each oil and filter once and hide supplier quote details',()=>{
  const request={status:'awaiting_review',reviewed_at:'2026-12-21T14:00:00Z',job_types:['Oil & Filter Change','Other'],work_required:[
    'MOT Advisories, customer would like these done:\nOffside Rear Brake pads wearing thin; Nearside Front Shock absorber has light misting of oil',
    'Interim Service, oil, oil filter, air filter, rear pads.',
    quote.replace('Service price agreed: £130.00','Service guide price: £155.00 estimated').replace('Quote: sample · Policy: sample','Quote: sample · Policy: test-v4'),
    'Brake fluid — Customer declined replacement.'
  ].join('\n\n')};
  const {types,work}=globalThis.VectaBookingRules.websiteRequestWorkDisplay(request);
  assert.equal(types,'Interim Service');
  assert.match(work,/MOT Advisories/);
  assert.match(work,/light misting of oil/);
  assert.match(work,/Air filter, rear pads\./);
  assert.match(work,/Brake fluid — Customer declined replacement/);
  assert.equal((work.match(/Engine oil:/gi)||[]).length,1);
  assert.equal((work.match(/oil filter/gi)||[]).length,1);
  assert.doesNotMatch(work,/Interim Service|Quote:|Policy:|£155|SYZ5L|L11\.0221|charged/);
  const editor=parseHTML(globalThis.VectaBookingRules.jobDescriptionSection({...request,job_type:'Interim Service'},null,true,()=>'',()=>'',escape)).document.querySelector('#job_work_required');
  assert.equal((editor.value.match(/oil filter/gi)||[]).length,1);
  assert.equal(globalThis.VectaBookingRules.saveQuotedServiceEditor(editor,request.work_required),request.work_required);
  assert.match(source,/work=window\.VectaBookingRules\.websiteRequestWorkDisplay\(r\)/);
  const other={job_types:['Tyres','Other'],work_required:'Replace rear tyres. Check oil leak. Call before ordering.'};
  const unchanged=globalThis.VectaBookingRules.websiteRequestWorkDisplay(other);
  assert.equal(unchanged.types,'Tyres, Other');
  assert.equal(unchanged.work,other.work_required);
});
