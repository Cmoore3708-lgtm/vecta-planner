import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

for (const path of ['website/booking/index.html', 'public/booking.html']) {
  test(`${path}: booking calendar skips empty months in both directions`, () => {
    const html = fs.readFileSync(path, 'utf8');
    const state = { mot_calendar_month: '', form: { available_slots: [] } };
    const context = vm.createContext({ state, isMotBooking: () => true });
    vm.runInContext(html.slice(html.indexOf('function monthKey('), html.indexOf('function tyreReviewHtml(')), context);
    const render = () => context.motCalendarHtml();
    const setDates = (...dates) => { state.form.available_slots = dates.map(date => ({ date })); };
    const buttons = markup => [...markup.matchAll(/data-mot-month="([^"]*)" aria-label="([^"]*)"\s*(disabled)?/g)]
      .map(([, month, label, disabled]) => [month, label, Boolean(disabled)]);
    setDates('2027-01-19', '2027-03-09', '2027-04-13');
    const january = render();
    assert.deepEqual(buttons(january), [['', 'No earlier available month', true], ['2027-03', 'Show March 2027', false]]);
    state.mot_calendar_month = buttons(january)[1][0];
    const march = render();
    assert.match(march, /data-mot-date="1">9<\/button>/);
    assert.deepEqual(buttons(march), [['2027-01', 'Show January 2027', false], ['2027-04', 'Show April 2027', false]]);
    state.mot_calendar_month = buttons(march)[1][0];
    const april = render();
    assert.deepEqual(buttons(april), [['2027-03', 'Show March 2027', false], ['', 'No later available month', true]]);
    setDates('2027-04-13');
    assert.ok(buttons(render()).every(([, , disabled]) => disabled));
    setDates();
    assert.match(render(), /There are currently no online dates/);
    assert.equal(buttons(render()).length, 0);
  });
}
