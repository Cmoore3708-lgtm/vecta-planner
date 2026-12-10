import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

test('planner daily financial total follows the selected calendar date', () => {
  assert.match(html, /function financeDailyReferenceDate\(\)\{return view==='planner'\?selectedIso\(\):todayIso\(\)\}/);
  assert.match(html, /function invoiceFinancialSummary\(\)\{var today=financeDailyReferenceDate\(\)/);
  assert.match(html, /function invoiceFinanceJobs\(period\)\{var today=financeDailyReferenceDate\(\)/);
  assert.match(html, /function invoiceFinancePeriodMeta\(period\)\{var today=financeDailyReferenceDate\(\)/);
  assert.match(html, /openInvoiceFinanceReport\('date:'\+financeDailyReferenceDate\(\)\)/);
  assert.doesNotMatch(html, /title="Open today’s financial breakdown"/);
});

test('changing the planner date selects a different set of financial jobs', () => {
  const referenceDate = html.match(/function financeDailyReferenceDate\(\)\{[^\n]+/)[0];
  const financeJobs = html.match(/function invoiceFinanceJobs\(period\)\{[^\n]+/)[0];
  const context = {
    view: 'planner',
    selected: '2026-09-14',
    todayIso() { return '2026-09-14'; },
    iso(date) { return date.toISOString().slice(0, 10); },
    financeAllJobs() {
      return [
        { id: 'monday', dailyDate: '2026-09-14' },
        { id: 'tuesday', dailyDate: '2026-09-15' }
      ];
    },
    financeIsUnallocated() { return false; },
    financeDateForDailyView(job) { return job.dailyDate; },
    financeIsRecognisedJob() { return false; }
  };
  context.selectedIso = () => context.selected;
  vm.createContext(context);
  vm.runInContext(`${referenceDate}\n${financeJobs}`, context);
  assert.deepEqual(Array.from(context.invoiceFinanceJobs('today'), job => job.id), ['monday']);
  context.selected = '2026-09-15';
  assert.deepEqual(Array.from(context.invoiceFinanceJobs('today'), job => job.id), ['tuesday']);
});


test('newly entered historical completions use the selected historical booking date', () => {
  assert.match(html, /historicalEntry=!wasCompleted&&bookingDate&&bookingDate<todayDate&&createdDate===todayDate/);
  assert.match(html, /j\.completed_at=historicalEntry\?bookingDate\+'T17:00:00\.000Z':nowIso/);
});

test('mobile day changes paint first and never show the previous day’s total',()=>{
 const a=html.indexOf('var plannerTotalFrame=0'),b=html.indexOf('var renderInProgress=',a);
 const frames=[],seen=[],el={classList:{add(){},remove(){}}},out={dataset:{},textContent:''};
 const c={view:'planner',date:'2026-12-10',window:{matchMedia:()=>({matches:true}),requestAnimationFrame:fn=>frames.push(fn)},financeDailyReferenceDate:()=>c.date,financeSharedReport:()=>{seen.push(c.date);return {total:185}}};
 vm.runInNewContext(html.slice(a,b),c);
 c.updatePlannerBookedTotal(el,out);
 frames.shift()();
 assert.deepEqual(seen,[]);
 c.date='2026-12-11';c.updatePlannerBookedTotal(el,out);
 assert.equal(out.textContent,'…');
 frames.shift()(); // Old day’s second frame is ignored.
 frames.shift()();
 assert.deepEqual(seen,[]);
 frames.shift()();
 assert.deepEqual(seen,['2026-12-11']);
 assert.equal(out.textContent,'185.00');
});
