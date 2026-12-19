import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {readSupplierRepairEvidence} from '../../workers/repair-quotes/supplier-evidence.mjs';
import {reconcileDiscoveredRepair} from '../../workers/repair-quotes/discovered-repair.mjs';

const registration='QA12ABC',vin='TEST12345A1234567';
const shared={root:'main',identity:'.selected',registration:'.registration',vin:'.vin',
 results:'.results',complete:'.complete',unresolved:'.loading,.next,.expand',total:'.count',row:'.item'};
const gsf={...shared,sku:'.sku',description:'.description',price:'.price',stock:'.stock',pack:'.pack',fitment:'.fitment',vat:'.vat'};
const haynes={...shared,units:'.units',variant:'.variant',label:'.label',id:'.id',hours:'.time'};
const selected='<section class="selected"><span class="registration">QA12 ABC</span><span class="vin">'+vin+'</span><span class="variant">Synthetic variant</span></section>';
function html(rows,count=rows.length){
 return '<html><body><aside><span class="registration">CD34EFG</span><span class="price">£0.99</span></aside><main>'+selected+'<section class="results"><aside><b class="complete">All results</b><b class="count">'+count+'</b><b class="units">hours</b></aside><section class="group">'+rows.join('</section><section class="group">')+'</section></section></main></body></html>';
}
const part=(id,stock='In stock',extra='')=>'<article class="item" '+extra+'><b class="sku">'+id+'</b><span class="description">Rear differential mount</span><div><span class="price">£40.25</span><span class="vat">Ex VAT</span><span class="stock">'+stock+'</span><span class="fitment">Fits selected vehicle</span><span class="pack">1</span></div></article>';
const times=(label='Renew rear differential mount',id='1D01901429WV0')=>'<article class="item"><b class="id">'+id+'</b><span class="label">'+label+'</span><b class="time">0,75</b></article>';
function read(source,markup,selectors=source==='gsf'?gsf:haynes){
 const {document}=parseHTML(markup);
 return readSupplierRepairEvidence({source,registration,selectors},document);
}

test('nested provider-shaped results form one evidence set for an unseen part',()=>{
 const parts=read('gsf',html([part('Q1','Out of stock'),part('Q2')]));
 const labour=read('haynes',html([times(),times('Renew front differential mount','1D01901429WV1')]));
 const result=reconcileDiscoveredRepair({registration,work:'Supply and fit rear differential mount',gsf:parts,haynes:labour});
 assert.equal(result.part.sku,'Q2');assert.equal(result.part.costPence,4025);assert.equal(result.labour.hoursMilli,750);
 assert.equal(JSON.stringify(result).includes(vin),false);
});
test('same-count partial results, duplicate identity and hidden alternatives cannot pass',()=>{
 const healthy=html([part('A1')]);
 for(const markup of [
  healthy.replace('All results','Showing one result'),healthy.replace('class="results">','class="results"><button class="next">Next</button>'),
  html([part('A1'),part('A2','In stock','hidden')],1),html([part('A1')],2),
  healthy.replace(selected,selected+selected),healthy.replace('QA12 ABC','CD34 EFG'),
  healthy.replace('class="selected"','class="selected" aria-hidden="true"'),
  healthy.replace('class="group">','class="group"><button class="expand">Show more</button>'),
  html([part('A1').replace('<div>',part('A2')+'<div>')],2)
 ])assert.throws(()=>read('gsf',markup),/REVIEW_REQUIRED/);
});
test('no fallback from retail gross price, unknown stock, compatibility or pack labels',()=>{
 const healthy=html([part('A1')]);
 for(const [old,value] of [['Ex VAT','Inc VAT'],['Fits selected vehicle','Check fitment'],['In stock','Call branch'],['£40.25','Price on request'],['class="pack">1','class="pack">pair']])
  assert.throws(()=>read('gsf',healthy.replace(old,value)),/REVIEW_REQUIRED/);
 const labour=html([times()]);
 for(const [old,value] of [['hours','minutes'],['0,75','0.75–1.10'],['1D01901429WV0','unknown']])
  assert.throws(()=>read('haynes',labour.replace(old,value)),/LABOUR_REVIEW_REQUIRED/);
});

test('expanded catalogue counts four explicit zero-price unavailable rows without ranking them',()=>{
 // Historical GSF layout shape, with fictional vehicle, work and trade prices.
 const zero=id=>part(id,'Out of stock').replace('£40.25','£0.00');
 const rows=[...Array.from({length:4},(_,i)=>zero('UNAVAILABLE-'+i)),
  ...['£65.10','£99.90','£52.30','£44.55','£40.25','£73.25'].map((price,i)=>part('AVAILABLE-'+i).replace('£40.25',price))];
 const catalogue=read('gsf',html(rows)),labour=read('haynes',html([times()]));
 const run=gsf=>reconcileDiscoveredRepair({registration,work:'Supply and fit rear differential mount',gsf,haynes:labour});
 assert.equal(catalogue.resultCount,10);
 assert.equal(catalogue.parts.filter(p=>p.costPence===0&&!p.inStock).length,4);
 assert.equal(run(catalogue).part.sku,'AVAILABLE-4');
 assert.equal(run(catalogue).part.costPence,4025);
 for(const altered of [html(rows.slice(1),10),
  html(rows).replace('Out of stock','In stock'),
  html(rows).replace('Out of stock','Check branch'),
  html(rows).replace('<article class="item" >','<article class="item" hidden>')])
  assert.throws(()=>read('gsf',altered),/REVIEW_REQUIRED/);
 for(const delta of [{inStock:true},{inStock:null},{stockEvidence:undefined}]){
  const input={...catalogue,parts:[{...catalogue.parts[0],...delta},...catalogue.parts.slice(1)]};
  assert.throws(()=>run(input),/REVIEW_REQUIRED/);
 }
 assert.throws(()=>run({...catalogue,parts:catalogue.parts.slice(1)}),/REVIEW_REQUIRED/);
 const unavailable=read('gsf',html([zero('ZERO-ONLY')]));
 assert.throws(()=>run(unavailable),/OUT_OF_STOCK/);
});
