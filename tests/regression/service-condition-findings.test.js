import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {PDFDocument,PDFPage} from 'pdf-lib';
import {serviceSheetSections,customerServicePdf} from '../../lib/customer-service-pdf.js';

const source=fs.readFileSync('public/js/haynes-service-sheet.js','utf8');
const recovery=fs.readFileSync('public/js/vecta-paperwork-recovery.js','utf8');
function sheetFrom(html='<main class="servicePrint"><table class="ssOps"><tr><th>Item</th></tr><tr><td>Battery condition</td></tr><tr><td>Tyre pressures set</td></tr></table><div class="ssMeasureGrid"><section class="ssSection"><div class="ssTitle">Tyres</div><table class="ssTyreMeasure"><tr><td>Front left</td></tr></table><div class="ssBoxNotes">Notes: shoulder wear</div></section></div><div class="ssLower"><section class="ssSection"><div class="ssTitle">Previous MOT advisories</div><table class="ssMotTable"><tr><td>Test advisory</td></tr></table></section><section class="ssSection"><div class="ssTitle">Technician Notes</div><div class="ssNotesArea editable">Original note</div></section></div><div class="ssBottom"></div><footer class="ssFooter"></footer></main>'){
 const {document}=parseHTML(html),root={};
 vm.runInNewContext(source,{window:root,document});
 vm.runInNewContext(recovery,{window:root,document});
 const sheet=document.querySelector('.servicePrint');
 root.initServiceConditionFindings(sheet);
 return {sheet,root};
}
const badge=sheet=>sheet.querySelector('.ssBatterySummary');
const score=sheet=>sheet.querySelector('.ssBatteryControls input');
const verdict=sheet=>sheet.querySelector('.ssBatteryControls select');
const alignment=sheet=>sheet.querySelector('.ssAlignmentControl input');
function choose(select,value){
 for(const option of select.options){
  if(option.value===value)option.setAttribute('selected','');
  else option.removeAttribute('selected');
 }
 select.onchange();
}
test('battery score starts unrecorded; explicit tester verdict controls colour including zero and boundaries',()=>{
 const {sheet,root}=sheetFrom();
 assert.equal(badge(sheet).textContent,'Battery test not recorded');
 assert.equal(badge(sheet).dataset.tone,'neutral');
 assert.doesNotMatch(badge(sheet).textContent,/fully tested/);
 assert.doesNotMatch(sheet.querySelector('.ssOps').textContent,/Battery condition/);
 assert.match(sheet.querySelector('.ssOps').textContent,/Tyre pressures set/);
 choose(verdict(sheet),'good');score(sheet).value='100';score(sheet).oninput();
 assert.equal(badge(sheet).dataset.tone,'green');
 assert.equal(badge(sheet).textContent,'We have fully tested your battery and its overall health is 100%.');
 choose(verdict(sheet),'recharge');assert.equal(badge(sheet).dataset.tone,'amber');
 assert.match(sheet.querySelector('.ssBatteryVerdictPrint').textContent,/Good — recharge/);
 choose(verdict(sheet),'retest');assert.equal(badge(sheet).dataset.tone,'amber');
 assert.match(sheet.querySelector('.ssBatteryVerdictPrint').textContent,/Charge and retest/);
 choose(verdict(sheet),'replace');score(sheet).value='0';score(sheet).oninput();
 assert.equal(badge(sheet).dataset.tone,'red');assert.match(badge(sheet).textContent,/health is 0%/);
 assert.doesNotMatch(badge(sheet).textContent,/replace/i);
 score(sheet).value='101';score(sheet).oninput();
 assert.equal(badge(sheet).dataset.tone,'neutral');assert.doesNotMatch(badge(sheet).textContent,/101|Replacement/);
 root.initServiceConditionFindings(sheet);
 assert.equal(sheet.querySelectorAll('.ssBatteryTest').length,1);
 assert.match(source,/if\(!sheet\|\|kind!==['"]service['"]\)return;\s+root\.initServiceConditionFindings\(sheet\)/);
});
test('saved readings and explicit alignment tick reopen, appear on customer paperwork, and can be cleared',async()=>{
 let {sheet,root}=sheetFrom();
 score(sheet).value='37';score(sheet).oninput();choose(verdict(sheet),'replace');
 assert.equal(sheet.querySelector('.ssAlignmentSummary').hidden,true);
 assert.ok(!serviceSheetSections({html:sheet.outerHTML}).some(x=>x.title==='Tyre wear'));
 alignment(sheet).checked=true;alignment(sheet).onchange();
 const html=root.VectaServiceSheetRecovery.snapshot(sheet,'');
 ({sheet,root}=sheetFrom(html));
 // linkedom stores HTML checked attributes but does not reflect them as a live property.
 if(alignment(sheet).hasAttribute('checked')&&alignment(sheet).checked===undefined){alignment(sheet).checked=true;alignment(sheet).onchange();}
 assert.equal(badge(sheet).textContent,'We have fully tested your battery and its overall health is 37%.');
 assert.equal(sheet.querySelector('.ssAlignmentSummary').hidden,false);
 const saved=root.VectaServiceSheetRecovery.snapshot(sheet,''), sections=serviceSheetSections({html:saved});
 assert.equal(sections.find(x=>x.title==='12V battery & alternator test').tone,'red');
 assert.ok(sections.find(x=>x.title==='12V battery & alternator test').lines.includes('Battery tester result: Replace battery'));
 assert.ok(sections.find(x=>x.title==='Tyres').lines.includes('Front left'));
 assert.ok(sections.find(x=>x.title==='Previous MOT advisories').lines.includes('Test advisory'));
 assert.equal(sheet.querySelector('.ssMotTable').closest('.ssSection').nextElementSibling,sheet.querySelector('.ssUnifiedNotes'));
 assert.equal(sheet.querySelector('.ssTyreMeasure').nextElementSibling.classList.contains('ssAlignmentFinding'),true);
 assert.equal(sheet.querySelectorAll('.ssNotesArea,.ssBrakeNotes,.ssBoxNotes').length,1);
 assert.match(sections.find(x=>x.title==='Technician Notes').lines[0],/Original note.*Tyres: shoulder wear/);
 assert.match(sections.find(x=>x.title==='Tyre wear').lines[0],/recommend wheel alignment due to uneven tyre wear/);
 const pdf=await PDFDocument.load(await customerServicePdf({html:saved,title:'Full Service',registration:'TEST1'}));
 assert.ok(pdf.getPageCount()>=1);
 alignment(sheet).checked=false;alignment(sheet).onchange();
 assert.ok(!serviceSheetSections({html:sheet.outerHTML}).some(x=>x.title==='Tyre wear'));
});
test('a saved draft restores the original notes slot and keeps previously consolidated text',()=>{
 let {sheet,root}=sheetFrom();
 const notes=sheet.querySelector('.ssUnifiedNotes');
 sheet.querySelector('.ssFooter').before(notes);
 const value=notes.querySelector('.ssNotesArea').textContent;
 ({sheet,root}=sheetFrom(root.VectaServiceSheetRecovery.snapshot(sheet,'')));
 const restored=sheet.querySelector('.ssLower>.ssUnifiedNotes');
 assert.ok(restored,'use the original notes slot by the advisories');
 assert.equal(restored.querySelector('.ssNotesArea').textContent,value);
 root.initServiceConditionFindings(sheet);
 assert.equal(restored.querySelector('.ssNotesArea').textContent,value,'reopening never duplicates notes');
 assert.equal(sheet.querySelectorAll('.ssNotesArea,.ssBrakeNotes,.ssBoxNotes').length,1);
});
test('alternator selection is saved, shown on customer paperwork and excluded on an EV sheet',()=>{
 let {sheet,root}=sheetFrom();
 const controls=sheet.querySelector('.ssAlternatorControls');
 assert.equal(sheet.querySelector('.ssAlternatorSummary').hidden,true);
 const pass=controls.querySelector('[value=pass]');
 pass.checked=true;pass.setAttribute('checked','');controls.onchange();
 const html=root.VectaServiceSheetRecovery.snapshot(sheet,'');
 ({sheet,root}=sheetFrom(html));
 assert.equal(sheet.querySelector('.ssAlternatorSummary').textContent,'Alternator test result: Pass');
 assert.ok(serviceSheetSections({html:sheet.outerHTML}).find(x=>x.title==='12V battery & alternator test').lines.includes('Alternator test result: Pass'));
 sheet.dataset.electricService='true';
 root.initServiceConditionFindings(sheet);
 assert.equal(sheet.querySelector('.ssAlternatorControls').hidden,true);
 assert.equal(sheet.querySelector('.ssAlternatorSummary').hidden,true);
 assert.ok(!serviceSheetSections({html:sheet.outerHTML}).find(x=>x.title==='12V battery test').lines.some(line=>line.includes('Alternator')));
});

test('customer PDF highlights each alternator result independently of the battery verdict',async context=>{
 const tones=[];
 const drawRectangle=PDFPage.prototype.drawRectangle, drawText=PDFPage.prototype.drawText;
 let highlight;
 context.mock.method(PDFPage.prototype,'drawRectangle',function(options){
  if(options.x===36&&options.width===523)highlight=options.color;
  return drawRectangle.call(this,options);
 });
 context.mock.method(PDFPage.prototype,'drawText',function(line,options){
  if(line.startsWith('Alternator test result:'))tones.push([line,highlight]);
  highlight=undefined;
  return drawText.call(this,line,options);
 });
 for(const [battery,result] of [['good','fail'],['replace','pass'],['good','']]){
  const {sheet,root}=sheetFrom();
  score(sheet).value='70';score(sheet).oninput();choose(verdict(sheet),battery);
  const controls=sheet.querySelector('.ssAlternatorControls');
  if(result){const input=controls.querySelector('[value='+result+']');input.checked=true;input.setAttribute('checked','');}
  controls.onchange();
  await customerServicePdf({html:root.VectaServiceSheetRecovery.snapshot(sheet,''),registration:'TEST1'});
 }
 assert.deepEqual(tones,[
  ['Alternator test result: Fail',{type:'RGB',red:1,green:.81,blue:.81}],
  ['Alternator test result: Pass',{type:'RGB',red:.8,green:.94,blue:.78}]
 ]);
});

test('battery service outcomes cap the overall score without raising worse findings',()=>{
 const {sheet,root}=sheetFrom();
 const document=sheet.ownerDocument;
 let refreshes=0;root.updateServiceHealthScore=()=>refreshes++;
 for(const [result,expected] of [['good',100],['recharge',89],['retest',89],['replace',85],['',100]]){
  choose(verdict(sheet),result);
  assert.equal(root.capBatteryHealthScore(document,100),expected);
  assert.equal(root.capBatteryHealthScore(document,63),63);
 }
 assert.equal(refreshes,5);
});
test('print preparation restores the battery section even before optional sheet enhancements finish',async()=>{
 const {sheet,root}=sheetFrom();
 sheet.dataset.sheetType='service';
 sheet.querySelector('.ssConditionFindings').remove();
 await root.prepareHaynesServicePrint(sheet.ownerDocument);
 assert.equal(sheet.querySelector('.ssBatteryTitle').textContent,'12V battery & alternator test');
 assert.equal(badge(sheet).textContent,'Battery test not recorded');
});

test('cached shell and older saved sheet still update the overall badge when Replace battery is selected',()=>{
 const html='<main class="servicePrint"><div class="ssLower"><div class="ssHealth scorePass"><span id="serviceHealthPercent">100%</span></div><button class="ssRagDot selected" data-group="brakes" data-score="100"></button></div></main>';
 const {sheet,root}=sheetFrom(html);
 sheet.querySelector('.ssAlignmentFinding').remove();
 root.initServiceConditionFindings(sheet);
 score(sheet).value='23';score(sheet).oninput();choose(verdict(sheet),'replace');
 assert.equal(sheet.querySelector('#serviceHealthPercent').textContent,'85%');
 assert.equal(sheet.querySelector('.ssHealth').classList.contains('scoreAdvisory'),true);
 assert.match(badge(sheet).textContent,/23%/);
 choose(verdict(sheet),'recharge');
 assert.equal(sheet.querySelector('#serviceHealthPercent').textContent,'89%');
 sheet.querySelector('.ssRagDot').dataset.score='50';choose(verdict(sheet),'replace');
 assert.equal(sheet.querySelector('#serviceHealthPercent').textContent,'50%');
});

test('filled battery print fields mirror controls and survive saved-sheet reopen',()=>{
 let {sheet,root}=sheetFrom();
 const fields=()=>sheet.querySelector('.ssBatteryPrintFields');
 const read=()=>fields().querySelector('.ssPrintedBatteryScore').textContent;
 assert.equal(read(),'Not recorded');
 for(const value of ['0','100','23']){
  score(sheet).value=value;score(sheet).oninput();
  assert.equal(read(),value);
 }
 choose(verdict(sheet),'replace');
 const controls=sheet.querySelector('.ssAlternatorControls'),pass=controls.querySelector('[value=pass]');
 pass.checked=true;pass.setAttribute('checked','');controls.onchange();
 ({sheet,root}=sheetFrom(root.VectaServiceSheetRecovery.snapshot(sheet,'')));
 assert.equal(read(),'23');
 assert.equal(fields().querySelector('.ssPrintedBatteryVerdict').textContent,'Replace battery');
 assert.equal(fields().querySelector('.ssPrintedPass').textContent,'✓');
 assert.equal(fields().querySelector('.ssPrintedFail').textContent,'');
 sheet.dataset.electricService='true';root.initServiceConditionFindings(sheet);
 assert.equal(fields().querySelector('.ssPrintedAlternator').hidden,true);
 const styles=fs.readFileSync('public/js/haynes-service-sheet.css','utf8');
 assert.match(styles,/ssBatteryTest:has\(\.ssBatteryPrintFields\)\s+:is\(\.ssBatteryVerdictPrint,\.ssAlternatorSummary\)/);
});
