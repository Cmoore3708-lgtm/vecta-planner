import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const source=fs.readFileSync('public/js/vecta-task-editor.js','utf8');
function fixture({mechanic=false}={}){
  const {document,window,MutationObserver}=parseHTML('<body><nav id="nav"><button data-view="fleet"></button><button data-view="jobs"></button><button data-view="parts"></button></nav><main id="content"></main></body>');
  const reminders=new Map();
  let timestamp=0,check;
  window.VECTA_MECHANIC_DEPLOYMENT=mechanic;
  const append=document.body.append.bind(document.body);
  document.body.append=node=>{node.showModal=()=>node.setAttribute('open','');append(node)};
  const ctx=vm.createContext({window,document,Intl,MutationObserver,URL,location:{href:'https://fixture.invalid/'},
    Date:class extends Date{static now(){return timestamp}},
    localStorage:{setItem:(k,v)=>reminders.set(k,v),getItem:k=>reminders.get(k)},
    setInterval:fn=>{check=fn},setTimeout(){}});
  vm.runInContext(source,ctx);
  window.VectaTaskEditor.startReminders(()=>[],()=>{});
  function tick(iso){timestamp=Date.parse(iso);check?.();return document.querySelector('dialog[open]')}
  return {tick,document,reminders};
}
test('Workshop routine follows UK time, weekdays and the agreed break',()=>{
  const {tick}=fixture();
  for(const day of ['2026-12-19','2026-12-20','2026-12-23','2026-12-28','2027-01-04']){
    assert.equal(tick(day+'T11:00:00Z'),null,day);
  }
  assert.equal(tick('2026-12-21T09:29:00Z'),null);
  const fleet=tick('2026-12-21T09:30:00Z');assert.match(fleet.textContent,/Fleet booking time/);
  fleet.querySelector('[data-routine-dismiss]').onclick();
  assert.equal(tick('2026-12-21T09:31:00Z'),null);
  assert.equal(tick('2026-12-22T09:30:00Z'),null);
  const parts=tick('2026-12-22T11:00:00Z');assert.match(parts.textContent,/next working day/);
  parts.querySelector('[data-routine-dismiss]').onclick();
  const invoice=tick('2026-12-22T14:00:00Z');assert.match(invoice.textContent,/payment requests/);
  invoice.querySelector('[data-routine-dismiss]').onclick();
  const summer=tick('2027-07-06T10:00:00Z');assert.match(summer.textContent,/parts ordered/);
});
test('does not interrupt forms and is absent from the mechanics app',()=>{
  const {tick,document}=fixture();
  const busy=document.createElement('div');busy.className='modal open';document.body.append(busy);
  assert.equal(tick('2026-12-21T09:40:00Z'),null);
  busy.remove();
  assert.ok(tick('2026-12-21T09:41:00Z'));
  assert.equal(fixture({mechanic:true}).tick('2026-12-21T09:40:00Z'),null);
});
test('opens Fleet Manager, waits for render, then selects overdue work',async()=>{
  const {tick,document}=fixture();
  const nav=document.querySelector('[data-view="fleet"]'),content=document.querySelector('main');let opens=0;
  nav.onclick=()=>{nav.classList.add('active');queueMicrotask(()=>{
    const btn=document.createElement('button');btn.dataset.fleetMode='overdue';btn.onclick=()=>opens++;content.append(btn);
  })};
  const task=tick('2026-12-21T09:30:00Z');task.querySelector('[data-routine-open]').onclick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(opens,1);
  assert.equal(tick('2026-12-21T09:32:00Z'),null);
});
