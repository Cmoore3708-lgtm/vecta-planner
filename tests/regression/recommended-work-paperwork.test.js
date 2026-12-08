import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {renderRecommendedWorkOnSheet} from '../../public/js/vecta-recommended-work-paperwork.js';

const makeSheet=()=>parseHTML('<article id="sheet"><div class="ssPreBody">Manual customer-authorised work</div><label>Existing check<input type="checkbox"></label><footer class="ssFooter">Thanks</footer></article>').document.querySelector('#sheet');

test('recommended work is grouped on the sheet, separate from the manual work and original service checks',()=>{
 const sheet=makeSheet();
 const items=[
  {key:'spark-plugs',label:'Spark plugs',reason:'Factory interval reached',state:'approved'},
  {key:'fuel-filter',label:'Fuel filter',state:'completed'},
  {key:'brake-fluid',label:'Brake fluid',state:'deferred'},
  {key:'timing-belt',label:'Timing belt',state:'declined'},
  {key:'cabin-filter',label:'Cabin filter',state:'checked'},
  {key:'air-filter',label:'Air filter',state:'suggested'},
 ];
 const block=renderRecommendedWorkOnSheet(sheet,{items});
 assert.deepEqual([...block.querySelectorAll('h3')].map(h=>h.textContent),['Work to carry out','Advisories']);
 assert.match(block.children[0].textContent,/Spark plugs \(Approved\) — Factory interval reached/);
 assert.match(block.children[0].textContent,/Fuel filter \(Completed\)/);
 assert.equal(block.children[1].querySelectorAll('li').length,4);
 assert.match(block.children[1].textContent,/Timing belt \(Declined\)/);
 assert.equal(sheet.querySelector('.ssPreBody').textContent,'Manual customer-authorised work');
 assert.equal(sheet.querySelector('input').hasAttribute('checked'),false);
 assert.equal(block.nextElementSibling,sheet.querySelector('.ssFooter'));
});

test('generated groups use safe text, deduplicate stable keys and replace rather than accumulating on print/reload',()=>{
 const sheet=makeSheet();
 const item={key:'test:part-01',label:'<img src=x onerror=alert(1)>',reason:'<script>not markup</script>',state:'completed'};
 const duplicate={...item,key:'TEST:part-01',state:'approved'};
 const malformed={...item,key:'<b>oops</b>',state:'suggested'};
 const unknown={...item,key:'unused',state:'<b>unsafe</b>'};
 for(let i=0;i<2;i++)renderRecommendedWorkOnSheet(sheet,{items:[item,duplicate,malformed,unknown]});
 assert.equal(sheet.querySelectorAll('.ssRecommendedWork').length,1);
 assert.equal(sheet.querySelectorAll('.ssRecommendedWork li').length,1);
 assert.equal(sheet.querySelectorAll('img,script,b').length,0);
 assert.equal(sheet.querySelector('.ssRecommendedWorkLabel').textContent,item.label);
 assert.equal(sheet.querySelector('.ssRecommendedWorkReason').textContent,item.reason);
 assert.equal(sheet.querySelector('.ssRecommendedWorkState').textContent,'(Completed)');
 assert.equal(renderRecommendedWorkOnSheet(sheet,{items:[]}),null);
 assert.equal(sheet.querySelectorAll('.ssRecommendedWork,.ssRecommendedWorkItem').length,0);
 assert.equal(sheet.querySelector('.ssFooter').textContent,'Thanks');
 assert.equal(renderRecommendedWorkOnSheet(parseHTML('<div id="sheet"></div>').document.querySelector('#sheet'),{items:[item]}),null);
});
