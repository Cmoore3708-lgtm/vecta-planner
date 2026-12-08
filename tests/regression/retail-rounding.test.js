import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {roundQuotePence} from '../../lib/service-pricing.js';
import {roundedRepairTotal} from '../../lib/repair-quote.js';
const script=readFileSync('public/js/vecta-retail-rates.js','utf8');
const browser=vm.createContext({});vm.runInContext(script,browser);
test('quote rounding is identical in browser and server, always upward and uses endings 5 and 9',()=>{
 let previous=0;
 for(let pence=1;pence<=200000;pence++){
  const price=roundQuotePence(pence);
  assert.equal(price,browser.VectaRetailRates.roundQuotePence(pence));
  assert.ok(price>=pence&&price>=previous);
  assert.ok([500,900].includes(price%1000));previous=price;
 }
 for(const [raw,rounded] of [[12300,12500],[13600,13900],[13500,13500],[13501,13900],[13900,13900],[13901,14500]])
  assert.equal(roundQuotePence(raw),rounded);
 assert.equal(roundQuotePence(13600,1000),13900);
 assert.equal(roundQuotePence(13601,1),13601);
 assert.equal(roundedRepairTotal(11333).totalIncVatPence,13900);
 assert.equal(browser.VectaRetailRates.motPence(false,5),6900);
 assert.equal(browser.VectaRetailRates.motPence(true,5),6400);
 assert.equal(browser.VectaRetailRates.motPence(false,3),7500);
});
