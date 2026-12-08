import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const js=readFileSync('public/js/vecta-ev-service.js','utf8');
const source=readFileSync('index.html','utf8');
const enable=className=>className?' selected':'';
const ops=(name,selected=false)=>'<tr><td>'+name+'</td><td class="ssDone"><span class="ssCheck'+enable(selected)+'" role="checkbox" aria-checked="'+selected+'"></span></td></tr>';
const fluid=(name,state='')=>'<div class="ssFluidInline"><b>'+name+'</b>'+state+'</div>';
const fluidState=(kind,history='')=>'<span class="ssHaynesTopUp ssTickBox '+(kind==='Replaced'?'ssHaynesReplaced ':'')+'selected" role="checkbox" aria-checked="true"></span>'+history;
function fixture(type='service',legacy=false){
 return `<article data-sheet-type="${type}" class="servicePrint"><div class="ssDocumentTitle">Service Sheet</div><div class="ssSection"><div class="ssTitle">Oil &amp; Fluids</div><div class="ssFluidsHorizontal">
 ${fluid('Oil Specification','<div class="ssField">5W-30</div>')}${fluid('Quantity','<div class="ssField">4 L</div>')}
 ${fluid('Brake Fluid',fluidState('Replaced'))}${fluid('Coolant',fluidState('Topped up','<small class="ssHaynesPreviousFluid">Old note</small>'))}${fluid('Screenwash','<div class="ssField">Recent top-up recorded by technician</div>')}
 </div></div>
 <table class="ssOps"><tr><th>Item</th><th>Completed</th></tr>
 ${ops(legacy?'Interim service':'Engine oil and filter change',true)}
 ${legacy?ops('Air filter'):''}
 ${ops(legacy?'Brake fluid check':'Brake fluid level checked / topped up')}
 ${ops(legacy?'Coolant level / antifreeze':'Coolant / antifreeze checked / topped up')}
 ${ops(legacy?'Power steering fluid':'Power steering fluid checked / topped up',true)}
 ${ops(legacy?'Screenwash level':'Screenwash checked / topped up',true)}
 </table><div class="ssWashHove"><span class="ssTickBox selected"></span>Pressure wash &amp; Interior clean</div>
 <div class="ssRoadChecks"><div><span class="ssTickBox selected"></span>Service book stamped</div></div>
 </article>`;
}
function start(html){
 const {document,window}=parseHTML('<html><body>'+html+'</body></html>');
 const context={window,document};
 vm.runInNewContext(js,context);
 return {...context,sheet:document.querySelector('.servicePrint')};
}
const job={job_type:'MOT || Oil & Filter Change'};
const labels=sheet=>[...sheet.querySelectorAll('.ssFluidsHorizontal .ssFluidInline b')].map(b=>b.textContent);
const operation=(sheet,name)=>[...sheet.querySelectorAll('.ssOps tr')].find(row=>row.firstElementChild.textContent.startsWith(name));
const completed=(sheet,name)=>operation(sheet,name).querySelector('.ssDone .ssCheck');
test('saved Interim upgrades never discard original service operations before restoring completion',()=>{
 const upgrade=source.slice(source.indexOf('function upgradeSavedServiceSheet('),source.indexOf('async function openJobServiceSheet('));
 assert.doesNotMatch(upgrade,/rows\[ri\]\.remove\(\)|class="ssDone".*toggleServiceCheck.*appendChild\(tr\)/);
});
test('restored saved or unfinished Interim keeps the original fluid completion controls and flags once',()=>{
 const live=start(fixture());
 const originalBrake=completed(live.sheet,'Brake');
 live.prepareBookedPaperwork(live.sheet,job);
 assert.deepEqual([...live.sheet.querySelectorAll('.ssHaynesRequiredCheck.selected')].map(tick=>tick.closest('tr').firstElementChild.textContent),['Engine oil and filter change']);
 assert.equal(completed(live.sheet,'Brake'),originalBrake);
 assert.deepEqual(labels(live.sheet),['Oil Specification','Quantity']);
 assert.equal(live.sheet.querySelectorAll('.ssHaynesTopUp,.ssWashHove').length,0,'duplicate checks do not participate in All Green');
 assert.equal(live.sheet.querySelectorAll('.ssOps tr[data-booked-required="true"]').length,5);
 assert.equal(live.paperworkFilled(live.sheet),true);
 assert.match(operation(live.sheet,'Brake').textContent,/Replaced/);
 assert.match(operation(live.sheet,'Coolant').textContent,/Topped up · Old note/);
 assert.match(operation(live.sheet,'Screenwash').textContent,/Recent top-up recorded/);
 const reopened=start(live.sheet.outerHTML);
 reopened.prepareBookedPaperwork(reopened.sheet,job);
 assert.equal(reopened.paperworkFilled(reopened.sheet),true);
 const unchecked=completed(reopened.sheet,'Brake');
 unchecked.classList.remove('selected');unchecked.setAttribute('aria-checked','false');
 reopened.prepareBookedPaperwork(reopened.sheet,job);
 assert.equal(reopened.paperworkFilled(reopened.sheet),false,'reopening does not reapply stale duplicated completion');
 assert.equal(reopened.sheet.querySelectorAll('.ssInterimFluidHistory').length,3);
 assert.deepEqual(labels(reopened.sheet),['Oil Specification','Quantity']);
});
test('generic saved Interim restores canonical labels without resetting historical checkmarks',()=>{
 const old=start(fixture('service',true));
 old.prepareBookedPaperwork(old.sheet,job);
 assert.equal(completed(old.sheet,'Engine oil').classList.contains('selected'),true);
 assert.equal(completed(old.sheet,'Power steering').classList.contains('selected'),true);
 assert.equal(operation(old.sheet,'Air filter'),undefined);
 assert.equal(old.paperworkFilled(old.sheet),true);
});
test('Full, EV and inspection preserve their own fluid and wash controls',()=>{
 const full=start(fixture());
 full.prepareBookedPaperwork(full.sheet,{job_type:'Full Service'});
 assert.deepEqual(labels(full.sheet),['Oil Specification','Quantity','Brake Fluid','Coolant','Screenwash']);
 assert.ok(full.sheet.querySelector('.ssWashHove'));
 const inspection=start(fixture('safety'));
 inspection.prepareBookedPaperwork(inspection.sheet,job);
 assert.ok(inspection.sheet.querySelector('.ssWashHove'));
 assert.equal(labels(inspection.sheet).length,5);
 const switched=start(fixture());
 switched.prepareBookedPaperwork(switched.sheet,job);
 switched.switchServiceSheet(switched.sheet,job,'ev');
 switched.prepareBookedPaperwork(switched.sheet,job);
 assert.deepEqual(labels(switched.sheet),['Brake Fluid','Screenwash']);
 assert.ok(switched.sheet.querySelector('.ssWashHove'));
 switched.switchServiceSheet(switched.sheet,job,'standard');
 switched.prepareBookedPaperwork(switched.sheet,job);
 assert.deepEqual(labels(switched.sheet),['Oil Specification','Quantity']);
 assert.equal(completed(switched.sheet,'Power steering').classList.contains('selected'),true);
});
