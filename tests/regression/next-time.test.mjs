import test from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/vecta-next-time.js';
const {read,write,outstanding} = globalThis.VectaNextTime;
test('next visit reminders follow the plate and clear independently on a saved visit',()=>{
  const note = write('original','Check rear pads\nInspect exhaust',[]);
  const source = {id:'first',registration:'AB12 CDE',customer_note:note,archived:true};
  const lookup = (rows, id='new') => outstanding(rows,'ab12cde',id,j=>j.deleted);
  const items = lookup([source]);
  assert.equal(items.length,2);
  assert.deepEqual(lookup([source],'first'),[]);
  const receipt = {id:'second',registration:'AB12CDE',customer_note:write('', '', [items[0].id])};
  assert.deepEqual(lookup([source,receipt]),[items[1]]);
  assert.deepEqual(lookup([source,{...receipt,deleted:true}]),items);
  assert.deepEqual(lookup([{...source,registration:'AB13CDE'}]),[]);
  assert.equal(write(note,'',[]),'original');
  assert.deepEqual(read(write(note,'Recheck [mount]',[])).work,'Recheck [mount]');
});

import {parseHTML} from 'linkedom';
test('booking editor refreshes on registration change and only saves ticked work',()=>{
  const {document, Event} = parseHTML('<html><body><div id="modal"><input id="job_registration"><textarea id="job_work_required"></textarea><textarea id="job_internal_workshop_notes"></textarea></div></body></html>');
  globalThis.document = document;
  try {
    const modal = document.querySelector('#modal'), reg = modal.querySelector('input');
    const source = {id:'a',registration:'AB12 CDE',customer_note:write('','Inspect pads',[])};
    const job = {id:'b',registration:'AB12CDE'};
    reg.value = job.registration;
    globalThis.VectaNextTime.mount(modal, job, [source], () => false);
    const entry = modal.querySelector('#job_next_time');
    const check = modal.querySelector('[type=checkbox]');
    assert.match(modal.textContent,/Inspect pads/);
    check.checked = true;
    check.onchange();
    entry.value = 'Check tyres';
    assert.equal(read(entry.nextTimeNote('existing')).resolved.length,1);
    reg.value = 'XX99ABC';
    reg.dispatchEvent(new Event('change'));
    assert.equal(modal.querySelector('[type=checkbox]'),null);
    assert.equal(read(entry.nextTimeNote('existing')).resolved.length,0);
  } finally { delete globalThis.document; }
});
