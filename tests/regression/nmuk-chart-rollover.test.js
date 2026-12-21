import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../../public/js/vecta-invoice-rules.js',import.meta.url),'utf8');
const index=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const entry=index.match(/^function nmuk(?:LineChartSvg|PerformanceHtml)\(.*$/gm).join('\n');
const money=value=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(value);

function finance(year,month,fuel=15900){
  const november=Object.freeze({nmukTotals:Object.freeze({Fuel:fuel}),nmukTotal:35900});
  const period=Object.freeze({year,month,pct:100,diff:0,current:27001,prevMonth:10,lastYear:20,target:22,fyCurrent:65000,fyLast:60000,fyTarget:66000});
  const calls=[];
  const ctx={window:{},money,nmukPerformanceData:()=>period,financeSharedReport:range=>{
    assert.equal(range,'range:2026-11-01:2026-11-30');
    return november;
  },nmukMonthTotal:(y,m)=>{
    calls.push([y,m]);
    if(y===2026&&m===11)throw new Error('Fuel must be split in the historical series');
    return y===year&&m===month?27001:19000;
  }};
  const html=runInNewContext(source+'\n'+entry+'\nnmukPerformanceHtml();',ctx);
  return {html,calls,period,november};
}
test('January 2027 plots the first new-year point without forecasting future months',()=>{
  const {html,calls}=finance(2027,1);
  assert.match(html,/Monthly NMUK revenue: 2023–2027/);
  assert.match(html,/<i style="background:#be123c"><\/i>2027/);
  assert.deepEqual(calls.filter(([y])=>y===2027),[[2027,1]]);
  assert.equal((html.match(/<polyline /g)||[]).length,5);
  assert.match(html,/<circle cx="58" [^>]* r="4" fill="#be123c"/);
  assert.ok([2023,2024,2025,2026].every(y=>calls.some(([p,m])=>p===y&&m===12)));
  assert.match(html,/This month<\/small><strong>£27,001.00/);
});

test('later years advance automatically, and December 2026 does not plot January',()=>{
  const dec=finance(2026,12),mar=finance(2028,3);
  assert.match(dec.html,/Monthly NMUK revenue: 2023–2026/);
  assert.ok(dec.calls.every(([y])=>y<=2026));
  assert.match(mar.html,/Monthly NMUK revenue: 2023–2028/);
  assert.deepEqual(mar.calls.filter(([y])=>y===2028),[[2028,1],[2028,2],[2028,3]]);
});

test('the historical fuel increment and financial figures are unchanged across rollover',()=>{
  const {html,november,period}=finance(2027,1);
  assert.match(html,/stroke="#16a34a"[^>]* stroke-dasharray="1 8"/);
  assert.match(html,/Workshop £20,000.00/);
  assert.match(html,/Fuel order \+£15,900.00/);
  assert.match(html,/Total £35,900.00/);
  assert.match(html,/Financial year to date<\/h4><strong>£65,000.00/);
  assert.equal(november.nmukTotal,35900);
  assert.equal(period.current,27001);
  assert.doesNotMatch(finance(2027,1,0).html,/Fuel order \+/);
});
