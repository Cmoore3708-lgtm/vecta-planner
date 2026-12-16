import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

test('registration lookups only check deletion state for matching jobs and retain the latest eligible job',()=>{
  const html=readFileSync('index.html','utf8');
  const start=html.indexOf('function fleetLatestJobForRegistration(');
  const code=html.slice(start,html.indexOf('\nfunction ',start+1));
  const checked=[];
  const jobs=[null,{id:'older',registration:'QA12 ABC',updated_at:'2026-12-11'},
    {id:'deleted',registration:'QA12ABC',updated_at:'2026-12-16',deleted:true},
    {id:'current',registration:'qa12abc',booking_date:'2026-12-15'},
    ...Array.from({length:850},(_,i)=>({id:'history-'+i,registration:'ZZ11ZZZ',booking_date:'2026-12-16'}))
  ];
  const scope={app:{jobs},normReg:value=>value.toUpperCase().replace(/[^A-Z0-9]/g,''),vectaJobIsDeletedForLists:job=>{checked.push(job.id);return job.deleted;}};
  vm.runInNewContext(code,scope);
  assert.equal(scope.fleetLatestJobForRegistration('QA12 ABC').id,'current');
  assert.deepEqual(checked,['older','deleted','current']);
  assert.equal(scope.fleetLatestJobForRegistration('UN55EEN'),null);
  assert.equal(checked.length,3);
});
