import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { parse } from '@babel/parser';
import generatorModule from '@babel/generator';
import traverseModule from '@babel/traverse';

const generate = generatorModule.default || generatorModule;
const traverse = traverseModule.default || traverseModule;
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(match => match[1]);

function functionSource(name) {
  for (const script of scripts) {
    const ast = parse(script, { sourceType: 'script', errorRecovery: false });
    let found = null;
    traverse(ast, {
      FunctionDeclaration(path) {
        if (!found && path.node.id?.name === name) found = path.node;
      }
    });
    if (found) return generate(found, { compact: false }).code;
  }
  throw new Error(`Function ${name} was not found in index.html`);
}

function contextWith(names, extras = {}) {
  const context = vm.createContext({ console, Date, JSON, Math, Number, String, Array, Object, RegExp, ...extras });
  for (const name of names) vm.runInContext(functionSource(name), context);
  if(names.includes('invoiceCustomerCollectionSentence')||names.includes('createInvoiceCustomerLink')){
    context.window||=context;
    vm.runInContext(fs.readFileSync(new URL('../public/js/vecta-invoice-save.js',import.meta.url),'utf8'),context);
  }
  if(names.includes('vectaRebaseJobDraft')){context.window||=context;vm.runInContext(fs.readFileSync(new URL('../public/js/vecta-job-rules.js',import.meta.url),'utf8'),context);}
  return context;
}

{
  // A device may remember a previously absent column. Main now has this column,
  // and dropping it would make the database synthesize 17:00 as completion time.
  const context = contextWith(['vectaStripKnownMissingColumns'], {
    vectaMissingColumns: () => ({ jobs: ['completed_at', 'some_legacy_field'] })
  });
  const actual = '2026-09-28T12:57:34.198Z';
  const row = context.vectaStripKnownMissingColumns('jobs', { completed_at: actual, some_legacy_field: 'x' });
  assert.equal(row.completed_at, actual);
  assert.equal(Object.hasOwn(row, 'some_legacy_field'), false);
}

{
  let saves = 0;
  let renders = 0;
  const app = { jobs: [] };
  const context = contextWith(
    ['fleetEomNextMonth', 'fleetEomBillingMonth', 'fleetEomBillMonthMarker', 'fleetEomIsHeld', 'fleetEomHoldJob'],
    {
      app,
      vectaActiveInvoices:()=>[],
      financeCompletedDate: job => job.completed_at,
      saveLocal: () => { saves += 1; },
      render: () => { renders += 1; },
      upsertRemote: async () => [{ id: 'job-1' }],
      alert: message => { throw new Error(message); }
    }
  );

  const legacy = { id: 'job-legacy', completed_at: '2026-08-11T17:00:00Z', customer_note: '[[EOM_HOLD:2026-08]]' };
  assert.equal(context.fleetEomBillingMonth(legacy), '2026-09');
  assert.equal(context.fleetEomIsHeld(legacy, '2026-08'), true);
  assert.equal(context.fleetEomIsHeld(legacy, '2026-09'), false);

  const job = { id: 'job-1', completed_at: '2026-08-11T17:00:00Z', customer_note: 'Customer note\n[[EOM_HOLD:2026-08]]' };
  app.jobs.push(job);
  assert.equal(await context.fleetEomHoldJob(job.id, '2026-09'), true);
  assert.match(job.customer_note, /\[\[EOM_BILL_MONTH:2026-10\]\]/);
  assert.doesNotMatch(job.customer_note, /EOM_HOLD/);
  assert.equal(context.fleetEomBillingMonth(job), '2026-10');
  assert.equal(saves, 1);
  assert.equal(renders, 1);
}

{
  const invoice={id:'new',job_id:'job-new',invoice_number:'VECTA-78748',subtotal:100,vat:20,total:120};
  const saved={...invoice,invoice_number:'VECTA-78751'};let protectedCount=0,legacyWrites=0;
  const client={from:()=>({select:()=>({eq:()=>({single:async()=>({data:saved})})})})};
  const context=contextWith(['vectaSaveInvoiceRowConfirmed'],{
    app:{settings:{invoicePrefix:'VECTA'}},VECTA_AUDIT_PREVIEW:false,remoteClient:client,navigator:{onLine:true},
    window:{VectaInvoiceSave:{create:async()=>saved}},vectaWithTimeout:async value=>value,
    vectaProtectInvoiceSnapshot:async()=>{protectedCount++;},upsertRemote:async()=>{legacyWrites++;}
  });
  await context.vectaSaveInvoiceRowConfirmed(invoice,true);
  assert.equal(invoice.invoice_number,'VECTA-78751');assert.equal(legacyWrites,0);assert.equal(protectedCount,1);
}

function paymentFixture(inv,{backup,messages=[],completions=[]}={}){
 let confirmed=structuredClone(inv);
 const client={from(table){
  assert.equal(table,'invoices');
  let changes;
  return {
   select(){return this},eq(){return this},single(){return this},maybeSingle(){return this},
   update(value){changes=value;return this},
   async abortSignal(){if(changes)confirmed={...confirmed,...changes};return {data:structuredClone(confirmed)}}
  };
 }};
 const context=contextWith(['invoicePaidDate','setInvoicePaidDate','invoicePaymentDateForChange','updateInvoicePaymentMethod'],{
  app:{invoices:[inv]},navigator:{onLine:true},remoteClient:client,Intl,AbortController,setTimeout,clearTimeout,
  completePaidJob:async (before,after)=>{completions.push([structuredClone(before),structuredClone(after)]);},
  saveLocal:()=>{},render:()=>{},persistInvoicePaymentMethod:backup||(()=>{}),alert:message=>messages.push(message)
 });
 context.window=context;
 vm.runInContext(fs.readFileSync(new URL('../public/js/vecta-invoice-save.js',import.meta.url),'utf8'),context);
 return context;
}
{
 let persisted=0;const completions=[];
 const inv={id:'inv-1',payment_method:'',updated_at:'2026-09-09T12:00:00Z',subtotal:100,vat:0,total:100,lines:[{description:'Service',amount:100}]};
 const context=paymentFixture(inv,{backup:async()=>{persisted++},completions});
 assert.equal(await context.updateInvoicePaymentMethod('inv-1','bacs'),true);
 assert.equal(inv.payment_method,'bacs');
 assert.match(context.invoicePaidDate(inv),/^\d{4}-\d{2}-\d{2}$/);
 assert.equal(inv.lines[0].amount,100);
 assert.equal(persisted,1);
 assert.equal(completions.length,1);assert.equal(completions[0][0].payment_method,'');assert.equal(completions[0][1].payment_method,'bacs');
}
{
 const inv={id:'payment-backup',payment_method:'',updated_at:'2026-09-09T12:00:00Z',subtotal:100,vat:0,total:100,lines:[{description:'Repair',amount:100}]},messages=[];
 const context=paymentFixture(inv,{messages,backup:async()=>{throw Error('Backup unavailable');}});
 assert.equal(await context.updateInvoicePaymentMethod(inv.id,'card'),true);
 assert.equal(inv.payment_method,'card');assert.notEqual(inv.updated_at,'2026-09-09T12:00:00Z');
 assert.equal(messages.length,1);assert.match(messages[0],/Payment is saved/);
 // A failed secondary backup must release the same invoice's in-flight guard.
 assert.equal(await context.updateInvoicePaymentMethod(inv.id,'cash'),true);
 assert.equal(inv.payment_method,'cash');
}

{
  const jobs = [
    { id: 'service-newer', registration: 'AXLE1', booking_date: '2026-09-04', completed_at: '2026-09-04T11:00:00Z', status: 'completed', job_type: 'On-Site Service' },
    { id: 'service-backdated', registration: 'AXLE 1', booking_date: '2026-09-01', completed_at: '2026-09-09T14:30:00Z', status: 'completed', job_type: 'On-Site Service' }
  ];
  const fleetPlans = [{ id: 'plan-124', vehicleId: 'INTERNAL|AXLE1', type: 'Internal Service', currentDueDate: '', targetMonth: 9, status: 'Active' }];
  const fleetVehicles = [{ id: 'INTERNAL|AXLE1', registration: 'AXLE 1', fleetGroup: 'Nissan Internal' }];
  const context = vm.createContext({
    console, Date, JSON, Math, Number, String, Array, Object, RegExp,
    app: { jobs }, fleetPlans, fleetVehicles, fleetCompletions: []
  });
  context.window = context;
  context.v310Norm = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  context.v310Iso = value => String(value || '').slice(0, 10).match(/^\d{4}-\d{2}-\d{2}$/)?.[0] || '';
  context.v310AddMonths = (value, months) => {
    const date = new Date(`${String(value).slice(0, 10)}T00:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + months);
    return date.toISOString().slice(0, 10);
  };
  context.v310IsInternalOnsite = job => /on-site service/i.test(job.job_type);
  context.v310Deleted = () => false;
  context.v310FleetVehicle = registration => fleetVehicles.find(vehicle => context.v310Norm(vehicle.registration) === context.v310Norm(registration));
  vm.runInContext(functionSource('v310RepairInternalServicePlans'), context);

  assert.equal(context.v310RepairInternalServicePlans(), 3);
  assert.equal(fleetPlans[0].currentDueDate, '2027-09-04');
  assert.equal(fleetPlans[0].targetMonth, 9);
  assert.equal(context.fleetCompletions.length, 2);
  assert.deepEqual(
    Array.from(context.fleetCompletions, completion => completion.completedDate).sort(),
    ['2026-09-01', '2026-09-04']
  );

  fleetPlans[0].currentDueDate = '2027-10-01';
  context.v310RepairInternalServicePlans();
  assert.equal(fleetPlans[0].currentDueDate, '2027-10-01', 'a later manually scheduled service date must not be pulled backwards');
}

{
  const context = contextWith(['vectaInvoiceIsActive', 'vectaActiveInvoices'], {
    window: { VectaInvoiceRules: { isActive: () => true } },
    app: { invoices: [
      { id: 'local-copy', invoice_number: 'VECTA-78751', status: 'saved', updated_at: '2026-09-10T08:43:51Z' },
      { id: 'cloud-copy', invoice_number: 'vecta-78751', status: 'saved', updated_at: '2026-09-10T08:43:52Z' }
    ] }
  });
  const rows = context.vectaActiveInvoices();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'cloud-copy');
}

{
  const context = contextWith(['invoiceUsesNmukSender', 'invoiceSenderHtml'], {
    fleetNormaliseCustomer: value => String(value || '').trim().toUpperCase(),
    BRAND_LOGO_SRC: 'logo.png', app: { settings: { businessName: 'VECTA' } },
    esc: value => String(value || '')
  });
  const nmuk = context.invoiceSenderHtml({ customer_name: 'NMUK' }, true);
  assert.match(nmuk, /10 Hunter Close/);
  assert.match(nmuk, /chris@VectaMotors\.co\.uk/);
  assert.doesNotMatch(context.invoiceSenderHtml({ customer_name: 'Retail customer' }, true), /10 Hunter Close/);
}

{
  const app = {
    jobs: [{ id: 'job-email', registration: 'AB12 CDE', customer_email: 'customer@example.com', customer_name: 'Jane Smith' }],
    customers: []
  };
  const window = { location: { href: '' } };
  const context = contextWith(
    ['invoiceCustomerCollectionSentence', 'invoiceEmailRecipient', 'openInvoiceCustomerEmail'],
    {
      app,
      window,
      fleetEomCustomerEmail: () => '',
      fleetInvoiceFormatRegistration: value => String(value || '').toUpperCase(),
      createInvoiceCustomerLink: async () => 'https://workshop.example/invoice?token=test-token',
      appendVectaEmailSignature: body => `${body}\n\nVECTA Motors`,
      alert: message => { throw new Error(message); }
    }
  );
  const invoice = { job_id: 'job-email', customer_name: 'Jane Smith', vehicle: 'Nissan Juke', registration: 'AB12 CDE' };
  assert.equal(await context.openInvoiceCustomerEmail(invoice), true);
  assert.match(window.location.href, /^mailto:customer%40example\.com\?/);
  assert.match(decodeURIComponent(window.location.href), /subject=Invoice for Nissan Juke · AB12 CDE/);
  assert.match(decodeURIComponent(window.location.href), /Dear Jane Smith,/);
  assert.match(decodeURIComponent(window.location.href), /We will send a payment link to your phone shortly\./);
}

assert.match(html, /status==='ready_to_invoice'&&!isJobInvoiced\(j\)/);
assert.match(
  html,
  /getElementById\('printInvoice'\)\.onclick=async function\(\)\{var savedOk=await saveInvoice\(inv\.id\);if\(savedOk===false\)return;/,
  'Print / PDF must confirm the invoice save before printing'
);
assert.match(
  html,
  /if\(savedInvoice\)\{printInvoice\(savedInvoice\);invoiceReturnAfterSave\(savedInvoice,true\)\}/,
  'Printing must use the invoice-aware return destination after saving'
);
assert.match(html, /id="emailInvoice">Email to Customer<\/button>/);
assert.match(
  html,
  /getElementById\('emailInvoice'\)\.onclick=async function\(\).*var savedOk=await saveInvoice\(inv\.id\).*invoiceReturnAfterSave\(savedInvoice,true\);openInvoiceCustomerEmail\(savedInvoice\)/s,
  'Email must save and return to the invoice-aware destination before opening the email'
);
assert.match(
  html,
  /var savedSuccessfully=await saveInvoiceBase\(id\);\s*if\(savedSuccessfully===false\)return false;/,
  'Invoice save wrappers must propagate a failed cloud confirmation'
);
assert.match(
  html,
  /if\(table==='invoices'\)[\s\S]*?data\.mot_due=null;[\s\S]*?data\.invoice_date=todayIso\(\);/,
  'Invoice saves must convert a blank optional MOT date to NULL and repair a blank invoice date'
);
assert.match(
  html,
  /if\(!\/\^\\d\{4\}-\\d\{2\}-\\d\{2\}\$\/\.test\(String\(inv\.invoice_date\|\|''\)\)\)inv\.invoice_date=todayIso\(\);/,
  'The invoice editor must never submit an empty or malformed invoice date'
);
assert.match(html, /dueHeading=fleetListMode==='due30'\?'Work due'/, '30-day Fleet view must move Work due to the left');
assert.match(html, /workMode\?'<span>Booking type<\/span><span>✓<\/span><span>Booked<\/span><span>Email sent<\/span>':''/, '30-day Fleet view must keep separate Booking type, booked tick, Booked and Email sent columns');
assert.match(html, /fleetWorkDueGroupCell\(group\.items\)\+fleetBookingTypeGroupCell\(group\.items\)\+fleetBookedTickGroupCell\(group\.items\)\+fleetBookedGroupCell\(group\.items,v\)\+fleetEmailSentCell\(emailGroup\|\|group\)/, '30-day rows must show Work due, booking type, booked tick, booked date and email audit in order');
assert.doesNotMatch(html, /\(checked\?'Sent':'Not sent'\)/, 'Email sent column must not display Sent / Not sent wording');

{
  // The next save validation must receive the reduced price and its revision marker without a prompt.
  const oldNote = '[[VECTA_PRIVATE_PRICING:' + encodeURIComponent(JSON.stringify([
    { description: 'Safety check', price: 90 },
    { description: 'Brake pads', price: 70 },
    { description: 'Brake caliper', price: 120 }
  ])) + ']]';
  const reducedNote = '[[VECTA_PRIVATE_PRICING:' + encodeURIComponent(JSON.stringify([
    { description: 'Safety check', price: 90 },
    { description: 'Brake pads', price: 70 }
  ])) + ']]';
  const original = { id: 'price-job', customer_note: oldNote, amount_quoted: 280, status: 'booked' };
  const app = { jobs: [original] };
  let revisedJob;
  const context = contextWith(['privatePricingItemsFromNote', 'saveJob'], {
    app,
    window: {},
    document: { getElementById: () => null },
    gatherJob: () => Object.assign(original, { customer_note: reducedNote, amount_quoted: 160 }),
    confirm: () => assert.fail("Unexpected price revision prompt"),
    vectaConfirmDuplicateBooking: async job => { revisedJob = job; return false; },
    alert: () => {}
  });
  assert.equal(await context.saveJob('price-job'), false);
  assert.equal(revisedJob.amount_quoted, 160);
  assert.equal(revisedJob.customer_note.split("\n")[0], reducedNote);
  assert.match(revisedJob.customer_note, /\n\[\[VECTA_PRICE_REVISED:[^\]]+\]\]$/);
}

{
  // A cloud write response with fewer priced items must not count as a successful save.
  const job = { id: 'price-job', status: 'booked', technician: 'Alfie', booking_date: '2026-09-25', amount_quoted: 280, customer_note: 'three priced lines' };
  const chain = { select: () => chain, eq: () => chain, single: async () => ({ data: { ...job, customer_note: 'two priced lines' }, error: null }) };
  let writes = 0;
  const context = contextWith(['syncSavedJobBundleInBackground'], {
    remoteClient: { from: () => chain },
    navigator: { onLine: true },
    window: {},
    vectaGuardJobUpsert: async () => ({ allow: true }),
    upsertRemote: async () => { writes++; return [{ ...job, customer_note: 'two priced lines' }]; },
    vectaWithTimeout: value => value,
    rememberJobCustomer: async () => {},
    vectaJobHasFinancialValue: () => true,
    vectaProtectJobSnapshot: async () => true,
    persistMainSettings: async () => true,
    updateConnectivityUI: () => {},
    setTimeout: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(job, null, { updated_at: '' }), false);
  assert.equal(writes, 1);
}

{
  // Completed cards whose planner date was cleared must retain the cloud completion date.
  const job = { id: 'completed-job', status: 'completed', technician: 'Unallocated', booking_date: null, completed_at: null, amount_quoted: 820, customer_note: 'price' };
  const app = { jobs: [{ ...job }] };
  let wrote = null, saves = 0;
  let reads = 0;
  const chain = { select: () => chain, eq: () => chain, single: async () => {
    reads += 1;
    return reads === 1
      ? { data: { completed_at: '2026-09-15T15:54:54.734Z', booking_date: null }, error: null }
      : { data: { ...job, archived: true, completed_at: '2026-09-15T15:54:54.734Z' }, error: null };
  } };
  const context = contextWith(['syncSavedJobBundleInBackground'], {
    app, remoteClient: { from: () => chain }, navigator: { onLine: true }, window: {},
    upsertRemote: async (table, row) => { if (table === 'jobs') wrote = { ...row }; return [{ ...row, archived: true }]; },
    vectaWithTimeout: value => value, vectaGuardJobUpsert: async () => ({ allow: true }), vectaWriteTerminalJobState: async () => true,
    vectaProtectJobSnapshot: async () => true, vectaJobHasFinancialValue: () => true,
    rememberJobCustomer: async () => {}, persistMainSettings: async () => true,
    updateConnectivityUI: () => {}, saveLocal: () => { saves += 1; }, setTimeout: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(job, null, { updated_at: '' }), true);
  assert.equal(wrote.completed_at, '2026-09-15T15:54:54.734Z');
  assert.equal(app.jobs[0].completed_at, wrote.completed_at);
  assert.equal(saves, 1);
}

{
  // A timestamp-only cloud write must not block a deliberate edit, but a changed price must.
  const old = { id: 'valid-uuid', updated_at: '2026-09-25T12:00:00Z', registration: 'AB12CDE',
    status: 'booked', booking_date: '2026-09-25', drop_time: '08:00', amount_quoted: 90,
    customer_note: 'priced line', work_required: 'Service' };
  const remote = { ...old, updated_at: '2026-09-25T12:05:00Z', drop_time: '08:00:00' };
  const chain = { select: () => chain, eq: () => chain, limit: async () => ({ data: [remote], error: null }) };
  let adopted = 0;
  const context = contextWith(['vectaSameRemoteJobField', 'vectaGuardJobUpsert'], {
    remoteClient: { from: () => chain }, isUuid: () => true, fromRemote: x => x,
    jobCompletionEvidence: () => false, vectaJobHasFinancialValue: () => true,
    vectaUndoStamp: () => 0, vectaAdoptRemoteJob: () => { adopted += 1; }
  });
  const edited = { ...old, updated_at: '2026-09-25T12:06:00Z', work_required: 'Service and check brakes' };
  assert.equal((await context.vectaGuardJobUpsert(edited, { expectedRemoteUpdatedAt: old.updated_at, expectedRemoteRow: old })).allow, true);
  remote.amount_quoted = 120;
  assert.equal((await context.vectaGuardJobUpsert(edited, { expectedRemoteUpdatedAt: old.updated_at, expectedRemoteRow: old })).allow, false);
  assert.equal(adopted, 1);
}

{
  // A stale completion draft safely rebases an unrelated cloud note, then confirms the write.
  const previous = { id: 'valid-uuid', status: 'work_complete', amount_quoted: 30,
    technician: 'Alfie', booking_date: '2026-09-29', customer_note: 'price', technician_notes: '', updated_at: '2026-09-29T10:28:00Z' };
  const remote = { ...previous, technician_notes: 'Finding from mechanic', updated_at: '2026-09-29T10:29:00Z' };
  const draft = { ...previous, status: 'completed', archived: true, completed_at: '2026-09-29T11:00:00Z',
    updated_at: '2026-09-29T11:00:00Z', customer_note: 'price\n[[VECTA_WORK_COMPLETED:2026-09-29T11:00:00Z]]' };
  const app = { jobs: [{ ...draft }] };
  let probes = 0, wrote;
  const context = contextWith(['vectaSameRemoteJobField', 'vectaRebaseJobDraft', 'syncSavedJobBundleInBackground'], {
    app, remoteClient: {}, navigator: { onLine: true }, window: {},
    jobCompletionEvidence: row => row.status === 'completed' || !!row.archived,
    vectaUndoStamp: () => 0,
    vectaGuardJobUpsert: async () => ++probes === 1 ? { allow: false, remote, conflictingFields: ['technician_notes'] } : { allow: true, remote },
    upsertRemote: async (table, row) => { wrote = { ...row }; return [{ ...row }]; },
    vectaWriteTerminalJobState: async () => true, vectaProtectJobSnapshot: async () => true,
    rememberJobCustomer: async () => {}, persistMainSettings: async () => true,
    updateConnectivityUI: () => {}, saveLocal: () => {}, setTimeout: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(draft, null, previous), true);
  assert.equal(probes, 2);
  assert.equal(wrote.technician_notes, 'Finding from mechanic');
  assert.equal(wrote.amount_quoted, 30);
  assert.equal(app.jobs[0].status, 'completed');
}

{
  // The same safe merge applies before Ready to Invoice, without creating completion evidence.
  const previous = { id: 'ready-job', status: 'booked', amount_quoted: 70,
    technician: 'Alfie', booking_date: '2026-09-29', drop_time: '12:45',
    customer_note: '[[PARTS_STATUS:Awaiting parts]]', updated_at: '2026-09-29T13:00:00Z' };
  const remote = { ...previous, drop_time: '13:00:00', customer_note: '[[PARTS_STATUS:Parts here]]', updated_at: '2026-09-29T13:19:00Z' };
  const draft = { ...previous, status: 'ready_to_invoice', updated_at: '2026-09-29T13:25:00Z' };
  const app = { jobs: [{ ...draft }] };
  let probes = 0, wrote, terminalWrites = 0;
  const context = contextWith(['vectaSameRemoteJobField', 'vectaNoteDraftSignature', 'vectaRebaseJobDraft', 'syncSavedJobBundleInBackground'], {
    app, remoteClient: {}, navigator: { onLine: true }, window: {},
    jobCompletionEvidence: row => row.status === 'completed' || !!row.archived,
    vectaUndoStamp: () => 0,
    vectaGuardJobUpsert: async () => ++probes === 1 ? { allow: false, remote, conflictingFields: ['customer_note', 'drop_time'] } : { allow: true, remote },
    upsertRemote: async (table, row) => { wrote = { ...row }; return [{ ...row }]; },
    vectaWriteTerminalJobState: async () => { terminalWrites++; }, vectaProtectJobSnapshot: async () => true,
    vectaJobHasFinancialValue: () => true, rememberJobCustomer: async () => {},
    persistMainSettings: async () => true, updateConnectivityUI: () => {},
    saveLocal: () => {}, setTimeout: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(draft, null, previous), true);
  assert.equal(probes, 2);
  assert.equal(wrote.customer_note, remote.customer_note);
  assert.equal(wrote.drop_time, remote.drop_time);
  assert.equal(wrote.status, 'ready_to_invoice');
  assert.equal(terminalWrites, 0);
}

{
  // A real work-complete marker wins over a synthetic future planner completion date.
  const ledgers = {
    yr: { state: 'completed', completed_at: '2026-09-23T09:37:24.726Z' },
    ef: { state: 'completed', completed_at: '2026-09-11T17:00:00.000Z' }
  };
  const context = contextWith(['vectaActualWorkCompletionAt', 'vectaAlignActualCompletion', 'financeCompletedDate'], {
    vectaWorkCompletedAt: job => job.marker || '',
    vectaTerminalJobState: id => ledgers[id] || null,
    vectaCompletionStampIsSynthetic: value => String(value).includes('17:00:00'),
    financeIsRecognisedJob: () => true
  });
  const job = { status: 'completed', marker: '2026-09-25T13:54:20.561Z',
    completed_at: '2026-09-30T17:00:00.000Z', booking_date: '2026-09-30' };
  assert.equal(context.financeCompletedDate(job), '2026-09-25');
  context.vectaAlignActualCompletion(job);
  assert.equal(job.completed_at, '2026-09-25T13:54:20.561Z');

  // A later edit marker cannot move YR74 JKU's genuine 23 September completion to today.
  const yr = { id: 'yr', status: 'completed', marker: '2026-09-25T10:42:11.756Z',
    completed_at: '2026-09-23T17:00:00.000Z', booking_date: '2026-09-23' };
  assert.equal(context.financeCompletedDate(yr), '2026-09-23');
  context.vectaAlignActualCompletion(yr);
  assert.equal(yr.completed_at, '2026-09-23T09:37:24.726Z');

  // Without an exact ledger, a marker created after the saved completion day is ignored.
  const ef = { id: 'ef', status: 'completed', marker: '2026-09-17T15:09:58.494Z',
    completed_at: '2026-09-11T17:00:00.000Z', booking_date: '2026-09-11' };
  assert.equal(context.financeCompletedDate(ef), '2026-09-11');
  context.vectaAlignActualCompletion(ef);
  assert.equal(ef.completed_at, '2026-09-11T17:00:00.000Z');
}

{
  const syncSource = functionSource('syncSavedJobBundleInBackground');
  const writeJob = syncSource.indexOf("upsertRemote('jobs', j");
  const confirmation = syncSource.indexOf('var saved = result.find(');
  const writeLedger = syncSource.indexOf("vectaWriteTerminalJobState(j, 'completed'");
  assert.ok(writeJob > 0 && syncSource.includes('confirmJobSave: true') && confirmation > writeJob && writeLedger > confirmation,
    'the completed job row must be returned and checked before its terminal ledger');
}

{
  // A rejected job write must leave no remote completion ledger or protected snapshot.
  const job = { id: 'failed-completion', status: 'completed', completed_at: '2026-09-25T14:13:49.289Z',
    booking_date: '2026-09-25', technician: 'Alfie', amount_quoted: 320, customer_note: 'priced work' };
  let terminalWrites = 0, snapshotWrites = 0;
  const context = contextWith(['syncSavedJobBundleInBackground'], {
    remoteClient: {}, navigator: { onLine: true }, window: {},
    vectaGuardJobUpsert: async () => ({ allow: true }),
    upsertRemote: async () => { throw new Error('Server rejected the job'); },
    vectaWriteTerminalJobState: async () => { terminalWrites++; return true; },
    vectaProtectJobSnapshot: async () => { snapshotWrites++; return true; },
    updateConnectivityUI: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(job, null, { updated_at: '' }), false);
  assert.equal(terminalWrites, 0);
  assert.equal(snapshotWrites, 0);
}

{
  // An unavailable conflict check fails closed before any completion write.
  const job = { id: 'unchecked-completion', status: 'completed', completed_at: '2026-09-25T14:13:49.289Z',
    booking_date: '2026-09-25', technician: 'Alfie', amount_quoted: 320, customer_note: 'priced work' };
  let jobWrites = 0, terminalWrites = 0;
  const context = contextWith(['syncSavedJobBundleInBackground'], {
    remoteClient: {}, navigator: { onLine: true }, window: {},
    vectaGuardJobUpsert: async () => ({ allow: true, check_failed: true }),
    upsertRemote: async () => { jobWrites++; return [{ id: job.id }]; },
    vectaWriteTerminalJobState: async () => { terminalWrites++; return true; },
    updateConnectivityUI: () => {}
  });
  assert.equal(await context.syncSavedJobBundleInBackground(job, null, { updated_at: '' }), false);
  assert.equal(jobWrites, 0);
  assert.equal(terminalWrites, 0);
}

assert.match(functionSource('saveJob'), /j\.status\s*===\s*'completed'\s*&&\s*!wasCompleted[\s\S]*?vectaRecordWorkCompleted\(j\)/, 'only a genuine new completion may create a work-finished marker');

console.log('Finance integrity regression tests passed.');

{
  const job={id:'notify-job',registration:'AB12 CDE',status:'completed',customer_account:'Staff',customer_name:'Jane Smith',customer_phone:'07712 345678',customer_email:'jane@example.com'};
  const app={jobs:[job],customers:[]};
  const context=contextWith(['invoiceCustomerCollectionSentence','invoiceCustomerAccount','invoiceEmailRecipient','invoiceCustomerNotification','saveInvoiceAndNotify'],{app,render(){},financialSection:'main',view:'planner',invoiceNotificationSaves:{},gatherInvoice:()=>app.invoices[0],reserveInvoiceMessageWindow:()=>null,closeInvoiceMessageWindow:()=>{},vehicleTaxInvoiceTitle:()=>'',fleetInvoiceFormatRegistration:v=>v,fleetEomCustomerEmail:()=>'',saveInvoice:async()=>false,promptInvoiceCustomerNotification:()=>{throw Error('Must not notify after failed save')}});
  const inv={id:'invoice',job_id:job.id,registration:'AB12 CDE',total:120,status:'saved'};
  app.invoices=[inv];
  let result=context.invoiceCustomerNotification(inv);
  assert.match(result.whatsapp,/^https:\/\/web\.whatsapp\.com\/send\?phone=447712345678&text=/);
  assert.match(result.body,/Your car is ready to collect.*£120.00/);
  assert.match(result.email,/jane%40example.com/);
  job.status='in_progress';
  const early=context.invoiceCustomerNotification(inv);
  assert.match(early.body,/Your car is ready to collect.*£120.00/);
  assert.equal(job.status,'in_progress');
  job.status='completed';
  job.customer_phone='0191 1234567';assert.equal(context.invoiceCustomerNotification(inv).whatsapp,'');
  job.customer_account='Contractors';assert.equal(context.invoiceCustomerNotification(inv),null);
  job.customer_account='NMUK';job.nmuk_vehicle_type='Internal';result=context.invoiceCustomerNotification(inv);assert.equal(result.whatsapp,'');assert.match(result.body,/ready to collect/);assert.doesNotMatch(result.body,/payment link|£/);
  job.nmuk_vehicle_type='MVOS';assert.equal(context.invoiceCustomerNotification(inv),null);
  job.customer_account='Staff';job.customer_phone='07712 345678';assert.equal(context.invoiceCustomerNotification({...inv,source:'fleet_eom'}),null);
  assert.equal(await context.saveInvoiceAndNotify(inv.id),false);
  let prompts=0;context.saveInvoice=async()=>true;context.promptInvoiceCustomerNotification=()=>{prompts++};
  await context.saveInvoiceAndNotify(inv.id);assert.equal(prompts,1,'Explicit Save & Message opens WhatsApp on existing invoices');assert.equal(context.view,'invoices');assert.equal(context.financialSection,'invoiceList');
  inv.status='draft';await context.saveInvoiceAndNotify(inv.id);assert.equal(prompts,2,'Newly saved invoices must prompt');
}

{
  const app={jobs:[{id:'pdf-job',registration:'AB12 CDE',customer_account:'Staff',customer_phone:'07712345678',customer_name:'Jane Smith',customer_email:'jane@example.com'}],customers:[]};
  const context=contextWith(['invoiceCustomerCollectionSentence','invoiceCustomerAccount','invoiceEmailRecipient','invoiceCustomerNotification'],{app,vehicleTaxInvoiceTitle:()=>'',fleetInvoiceFormatRegistration:v=>v,fleetEomCustomerEmail:()=>''});
  const link='https://workshop.example/invoice?token=secure-token';
  const result=context.invoiceCustomerNotification({job_id:'pdf-job',registration:'AB12 CDE',total:174},link);
  assert.ok(decodeURIComponent(result.whatsapp).includes(link));
  assert.ok(decodeURIComponent(result.email).includes(link));
  assert.match(result.body,/You can view your invoice here/);
}

{
  let submitted;
  const context=contextWith(['createInvoiceCustomerLink'],{URL,AbortSignal,window:{location:{host:'workshop.example'}},fetch:async(path,options)=>{submitted={path,...options};return {ok:true,json:async()=>({url:'https://workshop.example/invoice?token=test-token'})}}});
  const link=await context.createInvoiceCustomerLink({id:'saved-invoice'});
  assert.equal(link,'https://workshop.example/invoice?token=test-token');
  assert.equal(submitted.path,'/api/additional-work?invoicePdf=1');
  assert.equal(submitted.credentials,'same-origin');
  assert.deepEqual(JSON.parse(submitted.body),{invoice_id:'saved-invoice',compact:true,presentation:{}},'Link service receives the saved invoice id and artwork without a shortening request');
  context.fetch=async()=>({ok:false,json:async()=>({error:'Manager sign-in required'})});
  await assert.rejects(context.createInvoiceCustomerLink({id:'saved-invoice'}),/Manager sign-in required/);
  context.fetch=async()=>({ok:true,json:async()=>({url:'https://attacker.example/invoice?token=test-token'})});
  await assert.rejects(context.createInvoiceCustomerLink({id:'saved-invoice'}),/Unexpected invoice address/);
}

{
  const {parseHTML}=await import('linkedom');
  const {document}=parseHTML('<html><body><div id="invoiceModal"></div></body></html>');
  const context=contextWith(['promptInvoiceCustomerNotification'],{document,closeInvoiceMessageWindow:()=>{},esc:v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),closeModals:()=>document.getElementById('invoiceModal').classList.remove('open'),invoiceCustomerNotification:(inv,url)=>({body:'Hi Jane. Total £174.00.'+(url?'\nPDF: '+url:''),whatsapp:'https://wa.me/447712345678?text='+encodeURIComponent(url||''),email:'mailto:jane@example.com?body='+encodeURIComponent(url||'')}),createInvoiceCustomerLink:async()=>{throw new Error('Link service unavailable')}});
  const inv={id:'saved-invoice'};
  assert.equal(await context.promptInvoiceCustomerNotification(inv),false);
  assert.ok(document.getElementById('retryInvoiceLink'));
  assert.equal(document.querySelectorAll('#invoiceModal a').length,0,'Never offer a customer message with a missing PDF link');
  context.createInvoiceCustomerLink=async()=> 'https://workshop.example/invoice?token=test-token';
  assert.equal(await context.promptInvoiceCustomerNotification(inv),true);
  assert.equal(document.querySelectorAll('#invoiceModal a').length,2);
  assert.ok(decodeURIComponent(document.querySelector('#invoiceModal a').getAttribute('href')).includes('token=test-token'));
  context.createInvoiceCustomerLink=async()=>{document.getElementById('invoiceModal').classList.remove('open');return 'https://workshop.example/invoice?token=test-token'};
  assert.equal(await context.promptInvoiceCustomerNotification(inv),false,'A closed notification must not reopen after its link finishes loading');
}


