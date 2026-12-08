import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOil } from '../../workers/haynes/service-dom.mjs';

test('climate-labelled engine oil retains specifications, capacity and applicability', () => {
  const row=(label,values)=>({querySelector(){return {textContent:label};},querySelectorAll(){return values.map(textContent=>({textContent}));}});
  const block=(heading,hidden=false)=>({hidden,querySelector(){return {textContent:heading};},querySelectorAll(selector){return selector==='li.note'?[{textContent:'Engine sump, including filter 3.75 (l)'},{textContent:'Engine oil drain plug 34 (Nm)'}]:[row('Engine oil',['SAE 5W-30','PSA B71 2290']),row('Gear oil',['SAE 75W-80'])];}});
  globalThis.document={querySelectorAll(){return [block('Cold and temperate climates'),block('Hot climates'),block('Engine',true)];}};
  globalThis.getComputedStyle=()=>({display:'block'});
  try {assert.deepEqual(readOil(),['Cold and temperate climates','Hot climates'].map(applicability=>({applicability,specification:'SAE 5W-30 · PSA B71 2290',capacity:'Engine sump, including filter 3.75 (l)'})));}
  finally {delete globalThis.document;delete globalThis.getComputedStyle;}
});

test('keeps OEM wording and reads only visible, explicit engine refill amounts within their own supplier panel',async()=>{
 const {parseHTML}=await import('linkedom');
 const {document}=parseHTML(`<html><body>
 <div class="filter-lubricant-data"><h2>Engine A</h2><ul>
  <li><h3>Engine oil (Preferred lubricant specification)</h3><span class="extra lube_value1">SAE 5W30</span><span class="lube_value2">Stellantis FPW9.55535/03</span><span hidden class="lube_value2">Incorrect</span></li>
  <li class="note">Engine sump (incl. oil filter): 4,25 litres</li><li class="note">Engine sump, without filter 3.7 (l)</li><li class="note">Gear oil with filter 9 L</li>
 </ul></div>
 <div class="filter-lubricant-data"><h2>Engine B</h2><ul>
  <li><p>Engine oil:</p><span class="lube_value1">0W-20</span></li>
  <li class="note">Engine oil capacity with filter 5.2 L</li><li class="note">Engine sump, including filter 6.1 (l)</li>
 </ul></div>
 <div hidden><div class="filter-lubricant-data"><h2>Hidden</h2><li><p>Engine oil</p><span class="lube_value1">10W-40</span></li></div></div>
 </body></html>`);
 const prev=globalThis.document,style=globalThis.getComputedStyle;
 globalThis.document=document;globalThis.getComputedStyle=()=>({display:'block'});
 try{
  assert.deepEqual(readOil(),[
    {applicability:'Engine A · Engine oil (Preferred lubricant specification)',specification:'SAE 5W30 · Stellantis FPW9.55535/03',capacity:'Engine sump, including filter 4,25 (l)'},
    {applicability:'Engine B',specification:'0W-20',capacity:''}
  ]);
 }finally{globalThis.document=prev;globalThis.getComputedStyle=style;}
});
