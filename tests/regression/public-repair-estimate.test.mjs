import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {previewPublicRepairEstimate} from '../../lib/public-repair-estimate.js';

const raw=readFileSync(new URL('../fixtures/repair-pricing/front-brakes.json',import.meta.url),'utf8');
const replay=fileURLToPath(new URL('../../workers/repair-quotes/replay-public-estimate.mjs',import.meta.url));
const fresh=()=>JSON.parse(raw);
const estimate=f=>previewPublicRepairEstimate(f.request,f.result,f.now);
const discs=f=>f.result.parts.discs.options;
const pad=f=>f.result.parts.pads.options[0];
const unavailable={status:'review_required'};
const expected={status:'estimate',totalIncVatPence:20500,currency:'GBP',expiresAt:'2026-12-18T12:15:00.000Z'};
function rejects(cases){
 for(const [label,mutate] of Object.entries(cases)){
  const f=fresh();
  mutate(f);
  assert.deepEqual(estimate(f),unavailable,label);
 }
}

test('projects only the VAT-inclusive public total for two singles, one pad set and one combined labour operation',()=>{
 const f=fresh();
 f.result.internalNotes='merchant-only';
 pad(f).merchantUrl='https://example.invalid/private';
 assert.deepEqual(estimate(f),expected);
 discs(f)[0].availablePacks=1;
 assert.deepEqual(estimate(f),{...expected,totalIncVatPence:21500});
 discs(f)[1].availablePacks=0;
 assert.deepEqual(estimate(f),unavailable);
});
test('rejects mismatched requests, invalid stock, incomplete variants and non-combined labour',()=>{
 rejects({
  'same job requested again':f=>f.request.requestId='new-request',
  'different registration':f=>f.request.registration='QA13ABC',
  'changed work':f=>f.request.operation='rear-brakes',
  'different result operation':f=>f.result.operation='front-pads',
  'pending worker':f=>f.result.status='pending',
  'unavailable worker':f=>f.result.status='unavailable',
  'wrong live provider':f=>f.result.parts.source='unknown',
  'different VIN':f=>f.result.labour.vin='TEST12345A1234568',
  'mixed variants':f=>discs(f)[1].brakeSetupKey='other-caliper',
  'incomplete catalogue':f=>f.result.parts.discs.total++,
  'wrong pack':f=>pad(f).unitsPerPack=2,
  'wrong axle':f=>pad(f).axle='rear',
  'unknown stock':f=>delete discs(f)[1].availablePacks,
  'standalone operations':f=>f.result.labour.operations=f.result.labour.operations.flatMap(row=>[
    {...row,operation:'front-discs',includes:['discs']},{...row,operation:'front-pads',includes:['pads']}
  ]),
  'duplicate combined operation':f=>f.result.labour.operations.push({...f.result.labour.operations[0]}),
  'different labour unit':f=>f.result.labour.operations[0].unit='minutes',
 });
});
test('allows a matching included sensor, but no separate, missing or contradictory wear-sensor evidence',()=>{
 const f=fresh();
 pad(f).wearSensor={...pad(f).wearSensor,required:true,includedInPack:true};
 assert.deepEqual(estimate(f),expected);
 rejects({
  'separate sensor':f=>pad(f).wearSensor.required=true,
  'unknown requirement':f=>delete pad(f).wearSensor.required,
  'missing evidence':f=>delete pad(f).wearSensor,
  'contradictory':f=>pad(f).wearSensor.includedInPack=true,
  'another pack':f=>pad(f).wearSensor.padSku='OTHER',
  'another axle':f=>pad(f).wearSensor.axle='rear',
  'another setup':f=>pad(f).wearSensor.brakeSetupKey='other',
  'ABS is not pad wear evidence':f=>{pad(f).absSensor=pad(f).wearSensor;delete pad(f).wearSensor;},
 });
});
test('withholds estimates on unknown and positive deposits or undecided extra costs',()=>{
 rejects({
  'unknown but default zero':f=>pad(f).charges.exchange='unknown',
  'missing amount':f=>delete pad(f).charges.exchangeDepositPence,
  'known positive exchange':f=>Object.assign(pad(f).charges,{exchange:'required',exchangeDepositPence:5400}),
  'inconsistent positive exchange':f=>pad(f).charges.exchangeDepositPence=1200,
  'detail badge never inspected':f=>{pad(f).charges.exchange='unknown';pad(f).charges.exchangeEvidence='detail-not-reviewed';},
  'missing evidence on a disc':f=>delete discs(f)[0].charges,
  'customer extras unresolved':f=>pad(f).charges.unavoidableCustomerExtras='unknown',
 });
});
test('uses the oldest relevant evidence and refuses future, expired, or invalid observations',()=>{
 const f=fresh();
 discs(f)[1].checkedAt='2026-12-18T11:50:00.000Z';
 pad(f).wearSensor.checkedAt='2026-12-18T11:48:00.000Z';
 assert.deepEqual(estimate(f),{...expected,expiresAt:'2026-12-18T12:03:00.000Z'});
 f.now+=3*60000;
 assert.deepEqual(estimate(f),unavailable);
 rejects({
  'expired result':f=>f.result.checkedAt='2026-12-18T11:44:00.000Z',
  'malformed evidence date':f=>pad(f).charges.checkedAt='unknown',
  'future read':f=>f.result.parts.checkedAt='2026-12-18T12:00:01.000Z',
  'stale combined operation':f=>f.result.labour.operations[0].checkedAt='2026-12-18T11:44:00.000Z',
 });
});
test('local stdin replay uses the same contract and does not echo private data or errors',()=>{
 const run=input=>spawnSync(process.execPath,[replay],{input,encoding:'utf8'});
 const accepted=run(raw);
 assert.equal(accepted.status,0);
 assert.deepEqual(JSON.parse(accepted.stdout),expected);
 const f=fresh();
 pad(f).charges.exchangeDepositPence=5400;
 const refused=run(JSON.stringify(f));
 assert.equal(refused.status,0);
 assert.deepEqual(JSON.parse(refused.stdout),unavailable);
 const invalid=run('private malformed input');
 assert.equal(invalid.status,1);
 assert.deepEqual(JSON.parse(invalid.stdout),unavailable);
 assert.equal(invalid.stderr,'');
});
