import test from 'node:test';
import assert from 'node:assert/strict';
import {lookupLiveService} from '../../workers/gsf/live-service.mjs';
import {gsfWorkerHandler} from '../../api/gsf-worker.js';

const registration = 'DEMO123';
const request = {registration, service: 'Full Service', range: 'Budget', mileage: null};

test('the live catalogue explains unsupported grades before any supplier activity', async () => {
  let calls = 0;
  const touchCatalogue = async () => { calls++; };
  for (const range of ['Budget', 'Premium/Dealer']) {
    await assert.rejects(
      lookupLiveService({}, {...request, range}, {capture: touchCatalogue, captureKit: touchCatalogue}),
      {message: 'REVIEW_REQUIRED', diagnosticReason: 'CATALOGUE_RANGE_UNSUPPORTED'}
    );
  }
  assert.equal(calls, 0);
  await assert.rejects(
    lookupLiveService({}, {...request, range: 'Mid Range'}, {captureKit: null, capture: touchCatalogue}),
    {message: 'REVIEW_REQUIRED', diagnosticReason: 'SELECTED_VEHICLE_NOT_CONFIRMED'}
  );
  assert.ok(calls > 0);
});

test('the private relay logs only recognised reasons on accepted review completions', async () => {
  const token = 'a'.repeat(64);
  const id = '10000000-0000-0000-0000-000000000001';
  const lease = '20000000-0000-0000-0000-000000000002';
  const logged = [];
  let ack = 'SAVED';
  const handler = gsfWorkerHandler({
    env: {GSF_SERVICE_PRICING_ENABLED: 'true', GSF_WORKER_TOKEN: token},
    queue: async (action, payload) => {
      assert.equal(action, 'complete');
      assert.equal(payload.result, null);
      return {status: ack};
    },
    log: (...args) => logged.push(args)
  });
  const complete = async (reason, status = 'REVIEW_REQUIRED') => {
    const res = {setHeader() {}, status(code) {assert.equal(code, 200); return this;}, json(body) {assert.deepEqual(body, {status: ack});}};
    await handler({method: 'POST', headers: {authorization: 'Bearer ' + token},
      body: {action: 'complete', id, lease, request, status, reason}}, res);
  };
  await complete('CATALOGUE_RANGE_UNSUPPORTED');
  await complete(undefined);
  await complete('untrusted supplier text');
  await complete('CATALOGUE_RANGE_UNSUPPORTED', 'UNAVAILABLE');
  ack = 'EXPIRED';
  await complete('CATALOGUE_RANGE_UNSUPPORTED');
  assert.deepEqual(logged, [['GSF catalogue review', {jobId: id, reason: 'CATALOGUE_RANGE_UNSUPPORTED'}]]);
});
