import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');

function functionSource(name) {
  const start = html.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  const brace = html.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < html.length; i += 1) {
    if (html[i] === '{') depth += 1;
    if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error(`Could not extract ${name}`);
}

test('month-end summary hides income streams with no invoiceable work', () => {
  const rows = [
    { customer: 'NKC', amount: 50, date: '2026-11-25', job: { id: 'dl', registration: 'DL21SZG' } },
    { customer: 'NKC', amount: 50, date: '2026-11-26', job: { id: 'dy', registration: 'DY21KZM' } },
    { customer: 'Staff', amount: 200, date: '2026-11-27', job: { id: 'staff', registration: 'STAFF1' } },
  ];
  const context = vm.createContext({
    fleetEomMonth: '2026-11',
    fleetEomCustomer: '',
    fleetEomJobs: () => rows,
    fleetInvoiceCustomers: () => ['NMUK', 'Staff', 'Jack', 'NKC'],
    fleetEomSavedPreview: () => null,
    fleetEomCustomerTotal: (_name, _month, customerRows) => customerRows.reduce((sum, row) => sum + row.amount, 0),
    fleetEomCustomerEmail: name => name === 'NKC' ? 'j.hickman@nkc-europe.com' : '',
    todayIso: () => '2026-12-21',
    money: value => `£${Number(value).toFixed(2)}`,
    esc: String,
  });
  vm.runInContext(functionSource('fleetEomBaseHtml'), context);
  const output = context.fleetEomBaseHtml();
  assert.match(output, /data-eom-customer="NKC"/);
  assert.match(output, />2<\/span><strong>£100\.00<\/strong>/);
  assert.match(output, /j\.hickman@nkc-europe\.com/);
  assert.doesNotMatch(output, /data-eom-customer="Jack"/);
  assert.doesNotMatch(output, /data-eom-customer="NMUK"|data-eom-customer="Staff"/);
  assert.match(output, /<small>Completed jobs<\/small><strong>2<\/strong>/);
  assert.match(output, /<small>Total ex VAT<\/small><strong>£100\.00<\/strong>/);
  assert.doesNotMatch(output, /STAFF1|£200\.00/);
});

test('saved invoice rows remain available even if their live jobs are unavailable', () => {
  const context = vm.createContext({
    fleetEomMonth: '2026-11',
    fleetEomCustomer: '',
    fleetEomJobs: () => [],
    fleetInvoiceCustomers: () => ['NKC', 'Jack'],
    fleetEomSavedPreview: name => name === 'NKC' ? { invoice_number: 'VECTA-TEST' } : null,
    fleetEomCustomerTotal: () => 0,
    fleetEomCustomerEmail: () => 'j.hickman@nkc-europe.com',
    todayIso: () => '2026-12-21',
    money: value => `£${Number(value).toFixed(2)}`,
    esc: String,
  });
  vm.runInContext(functionSource('fleetEomBaseHtml'), context);
  const output = context.fleetEomBaseHtml();
  assert.match(output, /data-eom-customer="NKC"/);
  assert.match(output, /aria-label="Invoice created">✓/);
  assert.doesNotMatch(output, /data-eom-customer="Jack"/);
});

test('latest allocated contractor job corrects a stale contact email', () => {
  const context = vm.createContext({
    fleetCustomerProfiles: { NKC: { contactEmail: 'cmoore3708@hotmail.com' } },
    fleetVehicles: [],
    app: {
      customers: [{ name: 'NKC', email: 'j.hickman@nkc-europe.com' }],
      jobs: [
        { customer_name: 'NKC', customer_email: 'cmoore3708@hotmail.com', booking_date: '2026-09-04' },
        { customer_name: 'NKC', customer_email: 'j.hickman@nkc-europe.com', booking_date: '2026-11-26' },
      ],
    },
    fleetNormaliseCustomer: value => String(value || '').trim(),
    fleetCustomerForJob: job => job.customer_name,
  });
  vm.runInContext(functionSource('fleetEomCustomerEmail'), context);
  assert.equal(context.fleetEomCustomerEmail('NKC'), 'j.hickman@nkc-europe.com');
  context.fleetCustomerProfiles.NKC.invoiceEmail = 'accounts@nkc.example';
  assert.equal(context.fleetEomCustomerEmail('NKC'), 'accounts@nkc.example');
});


test('legacy Jack contractor allocation is canonicalised to NKC', () => {
  const context = vm.createContext({
    financeLegacyAllocation: () => ({ type: 'Contractor', name: 'Jack' }),
    financeCanonicalCustomer: value => String(value || '').trim(),
  });
  vm.runInContext(functionSource('fleetIncomeCustomerForJob'), context);
  assert.equal(context.fleetIncomeCustomerForJob({ customer_name: 'Jack' }), 'NKC');
});
