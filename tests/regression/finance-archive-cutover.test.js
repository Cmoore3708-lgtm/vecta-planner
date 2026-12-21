import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const index=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const rules=readFileSync(new URL('../../public/js/vecta-invoice-rules.js',import.meta.url),'utf8');
const code=index.match(/^function (?:nmuk|contractor)(?:HistoricalRangeTotal|AnyRangeTotal|PerformanceData|LineChartSvg|PerformanceHtml)\(.*$|^function combined(?:PerformanceData|LineChartSvg|PerformanceHtml|MonthTotal)\(.*$/gm).join('\n');
const ranges=(entries,start,end)=>Object.entries(entries).reduce((sum,[date,value])=>sum+(date>=start&&date<=end?value:0),0);
const n25={'2025-04-01':1000,'2025-12-31':100},c25={'2025-04-01':450,'2025-12-31':50};
const nLive={'2026-01-01':700,'2026-01-15':800,'2026-01-16':9,'2026-03-31':11,'2026-04-01':2000,'2026-12-21':1300,'2027-01-15':400};
const cLive={'2026-01-01':275,'2026-01-15':325,'2026-01-16':13,'2026-03-31':17,'2026-04-01':500,'2026-12-21':200,'2027-01-15':100};
const makeContext=date=>{
  const calls=[];
  const ctx={todayIso:()=>date,window:{NMUK_FINANCIAL_HISTORY:{2025:{daily:n25}},CONTRACTOR_FINANCIAL_HISTORY:{2025:{daily:c25}}},
    nmukRangeTotal:(a,b)=>ranges(nLive,a,b),contractorRangeTotal:(a,b)=>ranges(cLive,a,b),
    staffPerformanceData:()=>({current:60,fyCurrent:400}),
    nmukMonthTotal:(y,m)=>{calls.push(['n',y,m]);return 100;},
    contractorMonthTotal:(y,m)=>{calls.push(['c',y,m]);return 200;},
    staffMonthTotal:(y,m)=>{calls.push(['s',y,m]);return 60;},
    money:v=>Number(v).toFixed(2)};
  return {eval:expression=>runInNewContext(rules+'\n'+code+'\n'+expression,ctx),calls};
};
for(const [date,n,c] of [
  ['2026-12-21',1000,450],['2027-01-01',1800,775],['2027-01-15',2600,1100],
  ['2027-03-31',2620,1130],['2027-04-01',2000,500]
]){
  test('financial-year comparison on '+date,()=>{
    const {eval:read}=makeContext(date);
    const [nmuk,contractor,combined]=read('[nmukPerformanceData(),contractorPerformanceData(),combinedPerformanceData()]');
    assert.deepEqual([nmuk.fyLast,contractor.fyLast,combined.fyLast],[n,c,n+c]);
    assert.ok(Math.abs(combined.fyTarget-(n+c)*1.10)<1e-8);
    assert.equal(combined.fyCurrent,nmuk.fyCurrent+contractor.fyCurrent+400);
    if(date==='2027-01-15'){
      assert.equal(combined.fyCurrent,4900);
      assert.equal(combined.lastYear,2100);
      assert.equal(combined.current,560);
    }
  });
}
test('the date switch reads both sources once at the exact boundary, never overlaps',()=>{
  const f=makeContext('2027-01-15').eval('window.VectaInvoiceRules.revenueRangeAcrossArchive');
  const calls=[],a=(...dates)=>(calls.push(['archive',...dates]),3),l=(...dates)=>(calls.push(['live',...dates]),7);
  assert.equal(f('2025-12-31','2026-01-01',a,l),10);
  assert.deepEqual(calls,[['archive','2025-12-31','2025-12-31'],['live','2026-01-01','2026-01-01']]);
  assert.equal(f('2026-01-02','2026-01-01',a,l),0);
  assert.equal(calls.length,2);
});
for(const [name,heading] of [['contractor','Monthly contractor revenue'],['combined','Combined monthly revenue']]){
  test(name+' chart displays January 2027, with no future months or NMUK-only annotation',()=>{
    const ctx=makeContext('2027-01-15');
    const html=ctx.eval(name+'PerformanceHtml()');
    assert.ok(html.includes(heading+': 2023–2027'));
    assert.match(html,/<i style="background:#be123c"><\/i>2027/);
    assert.match(html,/<circle cx="58" [^>]* r="4" fill="#be123c"/);
    assert.doesNotMatch(html,/stroke-dasharray|Fuel order/);
    assert.deepEqual(ctx.calls.filter(([,y])=>y===2027),name==='combined'?[['n',2027,1],['c',2027,1],['s',2027,1]]:[['c',2027,1]]);
  });
}
