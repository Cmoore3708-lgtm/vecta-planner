import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const read=file=>fs.readFileSync(new URL('../../'+file,import.meta.url),'utf8');
const section=(code,start,end)=>code.slice(code.indexOf(start),code.indexOf(end));
const standalone={eligible:true,standalone_mot:true,usable_pence:1500,held_pence:0,remaining_pence:1500};
const money=p=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(p/100);

test('standalone MOT turns off pending checkout redemption but unknown or mixed work does not',async()=>{
 for(const file of ['public/app/garage.js','website/app/garage.js']){
  const source=read(file);
  const {document}=parseHTML('<div id="bookingHost"><div id="bookingFrame"></div></div>');
  const frame=document.getElementById('bookingFrame'), sender={};
  Object.defineProperty(frame,'contentWindow',{value:sender});
  const $=id=>document.getElementById(id),calls=[];
  const ctx=vm.createContext({document,$,money,bookingTotal:null,requestedCredit:0,loyalty:{redemption_enabled:true,available_pence:1500},prefill:{registration:'QA00QA'},
   window:{addEventListener:(type,fn)=>{assert.equal(type,'message');ctx.receive=fn;}},bookingFrame:frame,location:{origin:'https://example.invalid'},
   api:async(action,body)=>{calls.push({action,body});return {held_pence:body.pence};},message:()=>{},refresh:async()=>{},renderLoyalty:()=>ctx.renderBookingCredit(true)});
  vm.runInContext(section(source,' function bookingCreditIneligible',' function renderLoyalty'),ctx);
  vm.runInContext(section(source,' window.addEventListener(\'message\'',' $(\'bookingChange\').onclick'),ctx);
  const send=data=>ctx.receive({origin:'https://example.invalid',source:sender,data});
  const set=(pence,eligible_pence,pending)=>send({type:'vecta-booking-total',registration:'QA00QA',pence,eligible_pence,pending});
  set(7500,0,true);
  const input=$('bookingCreditAmount');
  assert.equal(input.disabled,false,'other work still being priced');
  input.value='10';
  input.oninput({target:input});
  assert.equal(ctx.requestedCredit,1000);
  set(7500,0,false);
  assert.equal(input.disabled,true);
  assert.equal(ctx.requestedCredit,0,'the prior choice was cleared');
  assert.match($('bookingCreditEstimate').textContent,/earn loyalty credit on an MOT/);
  // Also refuse to submit the old selection if a stale value arrives.
  ctx.requestedCredit=1000;
  send({type:'vecta-booking-confirmed',request_id:'mot'});
  assert.equal(calls.length,0);
  set(0,0,false);
  assert.equal(input.disabled,false,'no price exists yet');
  set(10500,3000,false);
  assert.equal(input.disabled,false,'an MOT plus £30 of eligible work');
  input.value='10';
  input.oninput({target:input});
  send({type:'vecta-booking-confirmed',request_id:'mixed'});
  assert.deepEqual(JSON.parse(JSON.stringify(calls)),[{action:'garage-loyalty-receipt',body:{request_id:'mixed',pence:1000}}]);
 }
});

test('portal standalone MOT status offers only removal of a preexisting hold',async()=>{
 for(const file of ['public/js/vecta-customer-portal.js','website/js/vecta-customer-portal.js']){
  const {document}=parseHTML('<main id="customerPortal"></main>');
  const calls=[];
  const ctx=vm.createContext({document,Intl,$:id=>document.getElementById(id),node:tag=>document.createElement(tag),window:{},cancelled:false,bonusPanel:null,bonusLoaded:false,bonusLoading:false,bonusCachedAt:0,verifiedBonus:null,paintBonus(){},
   api:async(action,data)=>{assert.equal(action,'portal-loyalty');calls.push(data);return data?standalone:{...standalone,held_pence:1000,remaining_pence:500};}});
  ctx.window.parent=ctx.window;
  vm.runInContext(section(read(file),' async function showSpendBonus',' async function refresh'),ctx);
  await ctx.showSpendBonus();
  const panel=document.getElementById('spendLoyalty'),input=panel.querySelector('input'),apply=panel.querySelector('[type=submit]'),remove=panel.querySelector('[data-remove]');
  assert.equal(apply.hidden,true);
  assert.equal(input.disabled,true);
  assert.equal(remove.hidden,false);
  panel.querySelector('form').onsubmit({preventDefault(){}});
  assert.equal(calls.length,1);
  await remove.onclick();
  assert.equal(calls[1].pence,0);
  assert.equal(remove.hidden,true);
  assert.equal(apply.hidden,true);
  assert.match(panel.querySelector('[role=status]').textContent,/returned/);
 }
});

test('Workshop Pro offers removal only when necessary on a known standalone MOT',async()=>{
 const {document}=parseHTML('<div id="invoiceModal"><div class="invoiceDetails" data-invoice-job-id="mot"></div><div id="invoiceSummary"></div></div>');
 let observe;
 const calls=[];
 const window={document,location:{origin:'https://example.invalid'},confirm:()=>true,MutationObserver:class {constructor(cb){observe=cb;}observe(){}},fetch:async(url,options)=>{
  assert.equal(url,'/api/job-progress');
  const payload=JSON.parse(options.body);calls.push(payload);
  return {ok:true,json:async()=>payload.pence===0?standalone:{...standalone,held_pence:1000,remaining_pence:500}};
 }};
 vm.runInNewContext(read('public/js/vecta-invoice-save.js'),{window,AbortSignal,Intl});
 observe();
 await new Promise(resolve=>setImmediate(resolve));
 const panel=document.querySelector('.noPrintControl'),apply=panel.querySelector('button'),remove=panel.querySelector('[data-loyalty-remove]');
 assert.equal(apply.hidden,true);
 assert.equal(remove.hidden,false);
 await remove.onclick();
 assert.deepEqual(calls,[{action:'loyalty-workshop',job_id:'mot'},{action:'loyalty-workshop',job_id:'mot',pence:0}]);
 assert.equal(remove.hidden,true);
});
