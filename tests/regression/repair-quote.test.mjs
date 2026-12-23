import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {repairRequest,cleanRepairEvidence,calculateRepairQuote,repairPartsPrice,repairPartUrl} from '../../lib/repair-quote.js';
import {repairQuoteHandler} from '../../api/repair-quote.js';
import {repairReplayAvailable,repairReplayQuote} from '../../lib/repair-quote-replay.js';
import {repairWorkerHandler} from '../../api/repair-quote-worker.js';
import {parsePence,parseHours,reviewedMapping} from '../../workers/repair-quotes/catalogue.mjs';
const now=Date.parse('2026-10-25T09:00:00Z'),stamp=new Date(now).toISOString();
const request=repairRequest({registration:'AB12 CDE',work:'Supply and fit alternator'});
function fixture(){const part=(sku,costPence,inStock=true,corePence=0)=>({source:'GSF',registration:request.registration,variant:'Synthetic diesel 2.0 150A',fitmentConfirmed:true,vatBasis:'EX_VAT',sku,brand:'Synthetic',description:'Alternator',costPence,corePence,inStock,imageUrl:'https://example.com/part.png',checkedAt:stamp});return {request,variant:'Synthetic diesel 2.0 150A',fitmentEvidence:'Synthetic fixture only',catalogueComplete:true,checkedAt:stamp,parts:[part('NO-STOCK',5000,false),part('AVAILABLE',10001),part('EXPENSIVE',15000)],labour:{source:'HAYNES_PRO',registration:request.registration,variant:'Synthetic diesel 2.0 150A',operation:request.operation,operationId:'synthetic-123',operationLabel:'Alternator remove and refit',hoursMilli:1500,unit:'hours',scopeConfirmed:true,checkedAt:stamp}};}
function response(){return {code:200,setHeader(){},status(n){this.code=n;return this;},json(body){this.body=body;return this;}};}
test('select cheapest stocked part; sliding markup and fractional labour at £50 without VAT',()=>{const q=calculateRepairQuote(fixture(),request,{now});assert.equal(q.part.sku,'AVAILABLE');assert.equal(q.partsPence,13501);assert.equal(q.labourPence,7500);assert.equal(q.netPence,21250);assert.equal(q.vatBasis,'EX_VAT');});
test('cheaper unavailable parts are sorted and priced separately from the selected quote',()=>{
 const raw=fixture();
 raw.unavailableOptions=[{brand:'WAI',description:'Alternator',costPence:4999}];
 raw.parts.push({...raw.parts[0],sku:'EQUAL',costPence:10001});
 const quote=calculateRepairQuote(raw,request,{now});
 assert.equal(quote.part.sku,'AVAILABLE');
 assert.deepEqual(quote.cheaperUnavailable.map(p=>[p.sku,p.costPence,p.sellingIncVatPence]),[['',4999,8999],['NO-STOCK',5000,9000]]);
 assert.equal(quote.totalIncVatPence,calculateRepairQuote(fixture(),request,{now}).totalIncVatPence);
});
test('exchange deposit is excluded from the quote for now',()=>{const r=fixture();r.parts[1].corePence=3000;const q=calculateRepairQuote(r,request,{now});assert.equal(q.netPence,21250);assert.equal(q.payableNetPence,21250);assert.equal(q.corePence,0);assert.equal(q.surchargeExcluded,true);});
test('do not price multi-part or unsupported requests as one alternator',()=>{for(const work of ['alternator and belt','Supply and fit alternator and battery','diagnose alternator','fit starter motor'])assert.throws(()=>repairRequest({...request,work}),/UNSUPPORTED_OPERATION/);});
test('reject stale/wrong vehicle, uncertain VAT, partial catalogue and ambiguous labour',()=>{for(const mutate of [r=>r.parts[1].registration='WRONG',r=>r.parts[1].variant='other engine',r=>r.parts[1].vatBasis='INC_VAT',r=>r.catalogueComplete=false,r=>r.labour.unit='minutes',r=>r.labour.scopeConfirmed=false,r=>r.labour.hoursMilli=0,r=>r.labour.hoursMilli=NaN,r=>r.checkedAt='2020-01-01',r=>r.parts[1].costPence=-1]){const r=fixture();mutate(r);assert.throws(()=>calculateRepairQuote(r,request,{now}));}const r=fixture();r.parts.forEach(p=>p.inStock=false);assert.throws(()=>calculateRepairQuote(r,request,{now}),/OUT_OF_STOCK/);});
test('expiry uses oldest source; unsafe images stripped',()=>{const r=fixture();r.parts[1].checkedAt=new Date(now-240000).toISOString();r.parts[1].imageUrl='javascript:alert(1)';const q=calculateRepairQuote(r,request,{now});assert.equal(q.part.imageUrl,'');assert.equal(Date.parse(q.expiresAt),now+660000);});
test('strict currency and hours parsers; no unapproved PC calibration',()=>{assert.equal(parsePence('£1,234.56'),123456);assert.equal(parseHours('1.25','hours'),1250);for(const s of ['£15.00 £18.00','15','£0.001','RRP £15.00'])assert.throws(()=>parsePence(s));assert.throws(()=>parseHours('90','minutes'));assert.throws(()=>reviewedMapping({calibrationApproved:false},request));});
test('manager endpoint authenticates, blocks cross-origin and uses setup gate',async()=>{let calls=0;const queue=async()=>{calls++;return {status:'MATCHED',result:fixture()};};let h=repairQuoteHandler({env:{REPAIR_QUOTING_ENABLED:'true'},authenticate:async(_,r)=>{r.status(401).json({});return false;},queue,now:()=>now}),res=response();await h({method:'POST',body:request},res);assert.equal(res.code,401);assert.equal(calls,0);h=repairQuoteHandler({env:{REPAIR_QUOTING_ENABLED:'true'},authenticate:async()=>true,queue,now:()=>now});res=response();await h({method:'POST',headers:{origin:'https://evil.example',host:'workshop.example'},body:request},res);assert.equal(res.code,403);assert.equal(calls,0);res=response();await h({method:'POST',body:request},res);assert.equal(res.body.quote.netPence,21250);assert.equal(calls,1);h=repairQuoteHandler({env:{},authenticate:async()=>true,queue});res=response();await h({method:'POST',body:request},res);assert.equal(res.body.status,'SETUP_REQUIRED');assert.equal(calls,1);});
test('worker endpoint checks secret and validates evidence before saving',async()=>{const token='a'.repeat(64);let calls=0;const h=repairWorkerHandler({env:{REPAIR_QUOTING_ENABLED:'true',REPAIR_QUOTE_WORKER_TOKEN:token},queue:async()=>{calls++;return {status:'SAVED'};},now:()=>now});let res=response();await h({method:'POST',headers:{},body:{action:'pull'}},res);assert.equal(res.code,401);assert.equal(calls,0);const body={action:'complete',id:'11111111-1111-4111-8111-111111111111',lease:'22222222-2222-4222-8222-222222222222',status:'MATCHED',request,result:fixture()};res=response();await h({method:'POST',headers:{authorization:'Bearer '+token},body},res);assert.equal(res.body.status,'SAVED');body.result.labour.registration='WRONG';res=response();await h({method:'POST',headers:{authorization:'Bearer '+token},body},res);assert.equal(res.code,400);assert.equal(calls,1);});
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');
function functionSource(name){const start=html.indexOf('function '+name+'('),end=html.indexOf('\nfunction ',start+1);assert.ok(start>=0);return html.slice(start,end<0?undefined:end);}
function editor(jobOverride){const {window,document}=parseHTML('<html><body><div id="jobModal" class="open"><section class="jobWorkSection"><textarea id="job_work_required">Supply and fit alternator</textarea></section><input id="job_registration" value="AB12 CDE"><input id="job_status" value="quote"><input id="job_vat_mode" value="ex_vat"><input id="job_estimated_hours"><input id="job_amount_quoted"><strong id="privatePricingTotal"></strong><div id="privatePricingRows"></div></div></body></html>');const ctx={window,document,console,MutationObserver:window.MutationObserver,fetch:async()=>({status:200,json:async()=>({status:'MATCHED',quote:calculateRepairQuote(fixture(),request,{now})})}),setTimeout:()=>1,clearTimeout:()=>{},AbortController,Date:class extends Date{static now(){return now;}},esc:v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),bindJobPartsEditor:()=>{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync('public/js/vecta-job-pricing.js','utf8'),ctx);for(const name of ['privatePricingRowHtml','gatherPrivatePricingItems','syncPrivatePricingTotal','privatePricingWorkLines','syncWorkRequiredToPrivatePricing','fitPrivatePricingDescription','schedulePrivatePricingFit','privatePricingViewportResize','bindPrivatePricing','privatePricingItemsFromNote','noteWithPrivatePricing','stripPrivatePricingFromNote'])vm.runInContext(functionSource(name),ctx);ctx.PRIVATE_PRICING_PREFIX='[[VECTA_PRIVATE_PRICING:';vm.runInContext(fs.readFileSync(new URL('../../public/js/vecta-repair-quote.js',import.meta.url),'utf8'),ctx);const mount=job=>{ctx.j=job;vm.runInContext(html.match(/if\(window\.VectaRepairQuote\)window\.VectaRepairQuote\.mount\([^;]+\);/)[0],ctx);};mount(jobOverride||{status:'quote'});return {ctx,document,window,mount};}
test('editor preserves manual lines, adds net parts/labour once and persists private audit',async()=>{const {ctx,document}=editor(),rows=document.getElementById('privatePricingRows');rows.innerHTML=ctx.privatePricingRowHtml({description:'Existing work',price:20},0);document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));assert.match(document.querySelector('[data-rq-result]').textContent,/212.50/);document.querySelector('[data-rq-apply]').click();document.querySelector('[data-rq-apply]').click();const items=ctx.gatherPrivatePricingItems();assert.equal(items.length,4);assert.equal(items[0].description,'Existing work');assert.equal(document.getElementById('job_amount_quoted').value,'232.50');assert.equal(document.getElementById('job_estimated_hours').value,'1.5');const note=ctx.noteWithPrivatePricing('Customer note',items),saved=ctx.privatePricingItemsFromNote(note);assert.equal(saved[1].repair_quote.part.sku,'AVAILABLE');assert.equal(saved[2].repair_quote.labour.hoursMilli,1500);assert.equal(ctx.stripPrivatePricingFromNote(note),'Customer note');const amount=rows.children[1].querySelector('.privatePriceAmount');amount.value='160';amount.dispatchEvent(new ctx.window.Event('input'));assert.equal(rows.children[1].dataset.repairQuote,undefined);});
test('gross existing lines block application; registration edit invalidates result',async()=>{let e=editor();e.document.getElementById('privatePricingRows').innerHTML=e.ctx.privatePricingRowHtml({description:'Gross existing',price:120},0);e.document.getElementById('job_vat_mode').value='inc_vat';e.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));e.document.querySelector('[data-rq-apply]').click();assert.equal(e.document.getElementById('privatePricingRows').children.length,1);assert.match(e.document.querySelector('.rqStatus').textContent,/different VAT mode/);e=editor();e.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));e.document.getElementById('job_registration').value='XY99ZZZ';e.document.getElementById('job_registration').dispatchEvent(new e.window.Event('input'));assert.equal(e.document.querySelector('[data-rq-apply]'),null);});
test('cleaned worker evidence survives relay validation and quote calculation',()=>{const raw=fixture();const cleaned=cleanRepairEvidence(raw,request,{now});const twice=cleanRepairEvidence(cleaned,request,{now});const q=calculateRepairQuote(twice,request,{now});assert.equal(q.netPence,21250);});

test('marginal part markup matches agreed examples and exact alternator price',()=>{
 for(const [cost,price] of [[2000,3000],[5000,7500],[10000,13500],[15000,19500],[20000,25000],[40000,47000],[19474,24421]])assert.equal(repairPartsPrice(cost),price);
 for(const bad of [-1,NaN,Infinity,1.1,'100'])assert.throws(()=>repairPartsPrice(bad));
});
test('no selling-price drops at band boundaries or penny rounding transitions',()=>{
 let last=repairPartsPrice(0);for(let cost=1;cost<=100000;cost++){const next=repairPartsPrice(cost);assert.ok(next>last);last=next;}
 assert.equal(repairPartsPrice(4999),7499);assert.equal(repairPartsPrice(5001),7501);
 assert.equal(repairPartsPrice(14999),19499);assert.equal(repairPartsPrice(15001),19501);
});

test('labour rounds up to 30 minutes; exact half-hours stay unchanged',()=>{
 for(const [source,charged,price] of [[1,500,2500],[499,500,2500],[500,500,2500],[501,1000,5000],[1000,1000,5000],[1100,1500,7500],[1500,1500,7500],[1501,2000,10000],[2000,2000,10000]]){const r=fixture();r.labour.hoursMilli=source;const q=calculateRepairQuote(r,request,{now});assert.equal(q.labour.hoursMilli,source);assert.equal(q.chargedHoursMilli,charged);assert.equal(q.labourPence,price);}
});
test('internal panel shows cost and both time values; invoice and planner use rounded hours',async()=>{
 const e=editor();const raw=fixture();raw.labour.hoursMilli=1100;
 e.ctx.fetch=async()=>({status:200,json:async()=>({status:'MATCHED',quote:calculateRepairQuote(raw,request,{now})})});
 e.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 const panel=e.document.querySelector('[data-rq-result]');assert.equal(panel.querySelector('[data-rq-cost]').value,'100.01');assert.match(panel.textContent,/Parts cost price \(ex VAT\)Sale price \(ex VAT\)Labour hoursLabour costFinal price \(inc VAT\)/);assert.match(panel.textContent,/Haynes time: 1.1 hours/);assert.match(panel.textContent,/Charged time: 1.5 hours/);
 e.document.querySelector('[data-rq-apply]').click();const items=e.ctx.gatherPrivatePricingItems();assert.match(items[1].description,/1.5 hours at £50/);assert.equal(items[1].price,75);assert.equal(items[1].repair_quote.labour.hoursMilli,1100);assert.equal(items[1].repair_quote.chargedHoursMilli,1500);assert.equal(e.document.getElementById('job_estimated_hours').value,'1.5');assert.ok(!items.some(i=>/cost price/i.test(i.description)));
});

test('missing exchange surcharge does not block a quote',()=>{const raw=fixture();raw.parts.forEach(p=>delete p.corePence);const q=calculateRepairQuote(raw,request,{now});assert.equal(q.payableNetPence,q.netPence);assert.equal(q.surchargeExcluded,true);});

test('add parts uses sliding markup, rounds extra labour, totals VAT once and persists every line',async()=>{
 const e=editor();e.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 e.document.querySelector('[data-rq-add]').click();const rows=e.document.querySelector('[data-rq-items]');assert.equal(rows.children.length,2);
 const input=(selector,value)=>{const el=rows.children[1].querySelector(selector);el.value=value;el.dispatchEvent(new e.window.Event('input'));};
 input('[data-rq-description]','Drive belt');input('[data-rq-cost]','20');input('[data-rq-hours]','0.1');
 assert.equal(rows.children[1].querySelector('[data-rq-sale]').value,'30.00');assert.equal(rows.children[1].querySelector('[data-rq-labour]').textContent,'£25.00');assert.equal(rows.children[1].querySelector('[data-rq-final]').textContent,'£66.00');assert.equal(e.document.querySelector('[data-rq-total]').textContent,'£319.00');
 e.document.querySelector('[data-rq-apply]').click();const items=e.ctx.gatherPrivatePricingItems();assert.equal(items.length,5);assert.equal(e.document.getElementById('job_amount_quoted').value,'265.83');assert.equal(e.document.getElementById('job_vat_mode').value,'ex_vat');assert.equal(e.document.getElementById('job_estimated_hours').value,'2');assert.equal(items[0].repair_quote.items.length,2);assert.equal(items[0].repair_quote.grossPence,31900);
 e.document.querySelector('[data-rq-apply]').click();assert.equal(e.ctx.gatherPrivatePricingItems().length,5);
 rows.children[1].querySelector('[data-rq-remove]').click();assert.equal(e.document.querySelector('[data-rq-total]').textContent,'£255.00');e.document.querySelector('[data-rq-apply]').click();assert.equal(e.ctx.gatherPrivatePricingItems().length,3);
});
test('blank/invalid additional prices cannot be added; VAT allocation reconciles displayed rows',async()=>{
 const e=editor();e.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));e.document.querySelector('[data-rq-add]').click();assert.equal(e.document.querySelector('[data-rq-apply]').disabled,true);
 const row=e.document.querySelector('[data-rq-items]').children[1];for(const [sel,value] of [['[data-rq-description]','Small part'],['[data-rq-cost]','0.02'],['[data-rq-sale]','0.02']]){const el=row.querySelector(sel);el.value=value;el.dispatchEvent(new e.window.Event('input'));}
 assert.equal(e.document.querySelector('[data-rq-total]').textContent,'£255.00');assert.equal(row.querySelector('[data-rq-final]').textContent,'£0.03');
 row.querySelector('[data-rq-cost]').value='-1';row.querySelector('[data-rq-cost]').dispatchEvent(new e.window.Event('input'));assert.equal(e.document.querySelector('[data-rq-apply]').disabled,true);
});

test('saved multi-part breakdown reopens with cost, sale, source hours and VAT total intact',async()=>{
 const first=editor();first.document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));first.document.querySelector('[data-rq-add]').click();const extra=first.document.querySelector('[data-rq-items]').children[1];for(const [sel,val] of [['[data-rq-description]','Belt'],['[data-rq-cost]','20']]){const input=extra.querySelector(sel);input.value=val;input.dispatchEvent(new first.window.Event('input'));}first.document.querySelector('[data-rq-apply]').click();const note=first.ctx.noteWithPrivatePricing('',first.ctx.gatherPrivatePricingItems());
 const next=editor({status:'quote',customer_note:note});assert.equal(next.document.querySelector('[data-rq-items]').children.length,2);assert.equal(next.document.querySelector('[data-rq-total]').textContent,'£289.00');assert.equal(next.document.querySelector('[data-rq-cost]').value,'100.01');
 const old=first.ctx.gatherPrivatePricingItems().map(item=>{
  if(!item.repair_quote)return item;
  const original=item.repair_quote;
  return {...item,repair_quote:{...original,grossPence:29000,netPence:24167,vatPence:4833,roundingNetPence:original.roundingNetPence+(24167-original.netPence)}};
 });
 const legacy=editor({status:'quote',customer_note:first.ctx.noteWithPrivatePricing('',old)});
 assert.equal(legacy.document.querySelector('[data-rq-total]').textContent,'£290.00','saved pre-change price is not recalculated');

});
test('captured replay is restricted to reviewed test environments and never queries the live queue',async()=>{
 const env={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'amendment/repair-quote-lookup'};
 assert.equal(repairReplayAvailable(env),true);
 assert.equal(repairReplayAvailable({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main'}),true);
 assert.equal(repairReplayAvailable({VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'other'}),false);
 for(const change of [{VERCEL_ENV:'production'},{VERCEL_GIT_COMMIT_REF:'main'},{VECTA_TEST_SUPABASE_URL:'https://jywufozycuwuoshlulwl.supabase.co'}])assert.equal(repairReplayAvailable({...env,...change}),false);
 const handler=repairQuoteHandler({env,authenticate:async()=>true,queue:()=>{throw Error('Replay must not enqueue');},now:()=>now});
 let res=response();await handler({method:'POST',body:{registration:'FV65JTY',work:'Supply and fit alternator',previewReplay:true}},res);
 assert.equal(res.body.quote.previewOnly,true);assert.equal(res.body.quote.netPence,29583);assert.equal(res.body.quote.part.fitmentConfirmed,false);assert.equal(res.body.quote.part.checkedAt,'2026-10-26T10:39:38.602Z');
 assert.throws(()=>cleanRepairEvidence(res.body.quote,res.body.quote.request,{now}));
 res=response();await handler({method:'POST',body:{...request,previewReplay:true}},res);assert.equal(res.code,400);
 res=response();await repairQuoteHandler({env:{VERCEL_ENV:'production'},authenticate:async()=>true})({method:'POST',body:{previewReplay:true}},res);assert.equal(res.code,403);
});
test('captured PC test renders, adds a part and retains test identity on save/reopen',async()=>{
 const first=editor(),q=repairReplayQuote({registration:'FV65JTY',work:'Supply and fit alternator'},{now});
 first.document.getElementById('job_registration').value='FV65JTY';
 first.ctx.fetch=async(url,options)=>({status:200,json:async()=>options?.method==='POST'?{status:'MATCHED',quote:q}:{replayAvailable:true}});
 first.document.querySelector('[data-rq-replay]').click();await new Promise(r=>setImmediate(r));
 assert.match(first.document.querySelector('.rqStatus').textContent,/TEST REPLAY/);assert.equal(first.document.querySelector('[data-rq-total]').textContent,'£355.00');
 const link=first.document.querySelector('.rqPart a');assert.equal(link.getAttribute('href'),'https://trade.gsfcarparts.com/enhancedSearch/DREA8828');assert.equal(link.getAttribute('target'),'_blank');assert.equal(link.getAttribute('rel'),'noopener noreferrer');assert.ok(link.querySelector('img'));assert.match(first.document.querySelector('.rqPart').textContent,/Check the selected vehicle/);
 first.document.querySelector('[data-rq-add]').click();const extra=first.document.querySelector('[data-rq-items]').children[1];
 for(const [sel,value] of [['[data-rq-description]','Drive belt'],['[data-rq-cost]','20'],['[data-rq-hours]','0.1']]){const el=extra.querySelector(sel);el.value=value;el.dispatchEvent(new first.window.Event('input'));}
 assert.equal(first.document.querySelector('[data-rq-total]').textContent,'£425.00');
 first.document.querySelector('[data-rq-apply]').click();const items=first.ctx.gatherPrivatePricingItems();assert.match(items[0].description,/^TEST REPLAY/);assert.equal(items[0].repair_quote.previewOnly,true);assert.equal(items[0].repair_quote.evidenceCapturedAt,q.part.checkedAt);assert.equal(first.document.getElementById('job_amount_quoted').value,'354.17');
 const note=first.ctx.noteWithPrivatePricing('',items),next=editor();next.document.getElementById('job_registration').value='FV65JTY';next.document.getElementById('vectaRepairQuote').remove();next.mount({status:'quote',customer_note:note});
 assert.equal(next.document.querySelector('[data-rq-total]').textContent,'£425.00');assert.match(next.document.querySelector('.rqStatus').textContent,/SAVED TEST REPLAY/);
 assert.equal(next.document.querySelector('.rqPart a').getAttribute('href'),link.getAttribute('href'));
});
test('GSF links only retain observed supplier product/search paths without session parameters',()=>{
 const good='https://trade.gsfcarparts.com/enhancedSearch/DREA8828';assert.equal(repairPartUrl(good),good);
 for(const bad of ['javascript:alert(1)','https://evil.example/partdetails/A8828','https://trade.gsfcarparts.com/basket','https://trade.gsfcarparts.com/parts/Alternator',good+'?token=secret','https://trade.gsfcarparts.com@evil.example/partdetails/A8828'])assert.equal(repairPartUrl(bad),'');
 const raw=fixture();raw.parts[1].gsfUrl=good;assert.equal(calculateRepairQuote(raw,request,{now}).part.gsfUrl,good);raw.parts[1].gsfUrl='javascript:alert(1)';assert.equal(calculateRepairQuote(raw,request,{now}).part.gsfUrl,'');
});

test('initial activation scope rejects other registrations before any queue operation',async()=>{
 let calls=0;const h=repairQuoteHandler({env:{REPAIR_QUOTING_ENABLED:'true',REPAIR_QUOTE_ALLOWED_REGISTRATIONS:'FV65JTY'},authenticate:async()=>true,queue:async()=>{calls++;return {status:'PENDING'};}});
 let res=response();await h({method:'POST',body:request},res);assert.equal(res.body.status,'SETTINGS_REQUIRED');assert.equal(calls,0);
 res=response();await h({method:'POST',body:{registration:'FV65 JTY',work:'Supply and fit alternator'}},res);assert.equal(res.body.status,'PENDING');assert.equal(calls,1);
});

test('new repair runs from the quote editor; changing work mid-lookup cannot apply an old result',async()=>{
 const e=editor(),typed=e.document.getElementById('job_work_required');
 const find=e.document.querySelector('[data-rq-find]');
 typed.value='Replace alternator';
 const requested=repairRequest({registration:request.registration,work:typed.value});
 const raw=fixture();raw.request=requested;
 for(const part of raw.parts)part.description='Alternator';
 raw.labour={...raw.labour,operation:requested.operation,operationLabel:'Renew alternator'};
 const quote=calculateRepairQuote(raw,requested,{now});
 let release;
 e.ctx.fetch=async(_,options)=>{
  assert.deepEqual(JSON.parse(options.body),{registration:requested.registration,work:requested.work});
  await new Promise(r=>{release=r;});return {status:200,json:async()=>({status:'MATCHED',quote})};
 };
 find.click();
 typed.value='Supply and fit alternator';typed.dispatchEvent(new e.window.Event('input'));
 release();await new Promise(r=>setImmediate(r));
 assert.equal(e.document.querySelector('[data-rq-apply]'),null);
 typed.value=requested.work;typed.dispatchEvent(new e.window.Event('input'));
 find.click();release();await new Promise(r=>setImmediate(r));
 assert.match(e.document.querySelector('[data-rq-result]').textContent,/Renew alternator/);
 assert.equal(e.ctx.gatherPrivatePricingItems().length,0);
 e.document.querySelector('[data-rq-apply]').click();
 assert.match(e.ctx.gatherPrivatePricingItems()[0].description,/Alternator/);
 assert.equal(e.ctx.gatherPrivatePricingItems()[0].repair_quote.request.operation,'alternator-replacement');
});

test('applied repair blocks actual Save Quote guard after scope/plate changes, even without the optional panel',async()=>{
 const e=editor(),{ctx,document,window}=e,rows=document.getElementById('privatePricingRows');
 rows.innerHTML=ctx.privatePricingRowHtml({description:'Independent diagnostics',price:20},0);
 const work=document.getElementById('job_work_required'),reg=document.getElementById('job_registration');
 const edit=(input,value)=>{input.value=value;input.dispatchEvent(new window.Event('input',{bubbles:true}));};
 const find=document.querySelector('[data-rq-find]');
 find.click();await new Promise(r=>setImmediate(r));document.querySelector('[data-rq-apply]').click();
 const original=ctx.gatherPrivatePricingItems(),originalTotal=document.getElementById('job_amount_quoted').value;
 const oldAmount=rows.children[1].querySelector('.privatePriceAmount');edit(oldAmount,'140');
 edit(work,'Supply and fit starter motor');
 assert.ok(ctx.window.vectaStaleRepairPriceRows().length>=3,'editing an applied line does not erase its vehicle/work binding');
 assert.equal(document.querySelector('[data-rq-stale]').hidden,false);
 ctx.fetch=async()=>({status:200,json:async()=>({status:'OUT_OF_STOCK'})});
 find.click();await new Promise(r=>setImmediate(r));
 assert.match(document.querySelector('.rqStatus').textContent,/in stock/);
 assert.equal(document.querySelector('[data-rq-stale]').hidden,false,'refusal must not clear the old-price warning');
 const notices=[];
 window.alert=text=>notices.push(text);
 Object.assign(ctx,{app:{jobs:[]},gatherJob:()=>{throw Error('reached gather');}});
 vm.runInContext(html.slice(html.indexOf('async function saveJob(id)'),html.indexOf('function prepareLinkedCustomerVehicleLocal'))+'\n'+html.match(/async function saveQuote\(id\)\{[^\n]+/)[0],ctx);
 assert.equal(await ctx.saveQuote('fixture'),false);assert.match(notices[0],/different work/);
 assert.equal(ctx.window.__vectaSaveAsQuote,false);
 edit(work,'Supply and fit alternator');edit(reg,'AB12CDE');
 assert.equal(ctx.window.vectaStaleRepairPriceRows().length,0);
 await assert.rejects(ctx.saveQuote('fixture'),/reached gather/,'unchanged scope is allowed through the guard');
 reg.value='XY99ZZZ'; // A programmatic registration change need not fire an input event.
 document.getElementById('vectaRepairQuote').remove();
 assert.equal(await ctx.saveQuote('fixture'),false);
 assert.equal(originalTotal,'232.50');
 assert.equal(ctx.gatherPrivatePricingItems().find(x=>x.description==='Independent diagnostics').price,20);
 const reopened=editor({status:'quote',customer_note:ctx.noteWithPrivatePricing('saved',original)});
 reopened.document.getElementById('privatePricingRows').innerHTML=original.map(reopened.ctx.privatePricingRowHtml).join('');
 reopened.ctx.bindPrivatePricing();
 assert.equal(reopened.ctx.window.vectaStaleRepairPriceRows().length,0);
 assert.equal(reopened.document.getElementById('job_amount_quoted').value,originalTotal);
});

test('explicitly remove mismatched repair prices without touching independent lines or copying stale extras',async()=>{
 const e=editor(),{ctx,document,window}=e,rows=document.getElementById('privatePricingRows');
 rows.innerHTML=ctx.privatePricingRowHtml({description:'Independent line',price:20},0);
 const work=document.getElementById('job_work_required'),hours=document.getElementById('job_estimated_hours');
 hours.value='0.75';
 const find=document.querySelector('[data-rq-find]');
 find.click();await new Promise(r=>setImmediate(r));document.querySelector('[data-rq-add]').click();
 const extra=document.querySelector('[data-rq-items]').children[1];
 for(const [sel,v] of [['[data-rq-description]','Old repair belt'],['[data-rq-cost]','12']]){
  const f=extra.querySelector(sel);f.value=v;f.dispatchEvent(new window.Event('input',{bubbles:true}));
 }
 document.querySelector('[data-rq-apply]').click();assert.equal(hours.value,'0.75');
 work.value='Replace alternator';work.dispatchEvent(new window.Event('input',{bubbles:true}));
 const staleCount=ctx.window.vectaStaleRepairPriceRows().length;
 assert.ok(staleCount>=3);
 ctx.fetch=async()=>({status:200,json:async()=>({status:'MATCHED',quote:calculateRepairQuote(fixture(),request,{now})})});
 find.click();await new Promise(r=>setImmediate(r));assert.equal(document.querySelector('[data-rq-apply]'),null,'even a fresh response for the wrong request cannot be applied');
 document.querySelector('[data-rq-remove-stale]').click();assert.equal(hours.value,'0.75');
 assert.equal(ctx.window.vectaStaleRepairPriceRows().length,0);
 const saved=ctx.privatePricingItemsFromNote(ctx.noteWithPrivatePricing('',ctx.gatherPrivatePricingItems()));
 assert.equal(saved.some(x=>/Old repair belt|Alternator|rounding/.test(x.description)),false);
 assert.equal(saved.find(x=>x.description==='Independent line').price,20);
 assert.equal(document.getElementById('job_amount_quoted').value,'20.00');
 const starter=repairRequest({registration:request.registration,work:work.value});
 const raw=fixture();raw.request=starter;raw.parts.forEach(p=>{p.description='Alternator';});raw.labour={...raw.labour,operation:starter.operation,operationLabel:'Renew alternator'};
 ctx.fetch=async()=>({status:200,json:async()=>({status:'MATCHED',quote:calculateRepairQuote(raw,starter,{now})})});
 find.click();await new Promise(r=>setImmediate(r));
 assert.equal(document.querySelector('[data-rq-items]').children.length,1,'the prior repair’s add-on is not carried into a lookup for different work');
 document.querySelector('[data-rq-apply]').click();
 assert.equal(ctx.window.vectaStaleRepairPriceRows().length,0);
 assert.ok(ctx.gatherPrivatePricingItems().some(x=>x.repair_quote?.request.operation==='alternator-replacement'));
});

test('matched result for a new plate replaces stale charges only after explicit apply',async()=>{
 const e=editor(),{ctx,document,window}=e,rows=document.getElementById('privatePricingRows');
 rows.innerHTML=ctx.privatePricingRowHtml({description:'Independent diagnostics',price:20},0);
 const reg=document.getElementById('job_registration'),find=document.querySelector('[data-rq-find]');
 find.click();await new Promise(r=>setImmediate(r));document.querySelector('[data-rq-apply]').click();
 reg.value='XY99ZZZ';reg.dispatchEvent(new window.Event('input',{bubbles:true}));
 const changed=repairRequest({registration:reg.value,work:request.work}),raw=fixture();
 raw.request=changed;raw.labour.registration=changed.registration;
 raw.parts.forEach(p=>{p.registration=changed.registration;p.sku='NEW-'+p.sku;p.costPence+=1000;});
 let calls=0;ctx.fetch=async()=>({status:200,json:async()=>++calls===1?{status:'PENDING'}:{status:'MATCHED',quote:calculateRepairQuote(raw,changed,{now})}});
 find.click();await new Promise(r=>setImmediate(r));
 assert.ok(ctx.window.vectaStaleRepairPriceRows().length);
 assert.equal(document.querySelector('[data-rq-apply]'),null);
 find.click();await new Promise(r=>setImmediate(r));
 const apply=document.querySelector('[data-rq-apply]');assert.equal(apply.textContent,'Replace old repair prices');
 assert.equal(document.getElementById('job_amount_quoted').value,'232.50');
 apply.click();
 assert.equal(ctx.window.vectaStaleRepairPriceRows().length,0);
 const lines=ctx.privatePricingItemsFromNote(ctx.noteWithPrivatePricing('',ctx.gatherPrivatePricingItems()));
 assert.equal(lines.find(x=>x.description==='Independent diagnostics').price,20);
 assert.ok(lines.filter(x=>x.repair_quote).every(x=>x.repair_quote.request.registration==='XY99ZZZ'&&x.repair_quote.part.sku==='NEW-AVAILABLE'));
 assert.equal(document.querySelector('[data-rq-stale]').hidden,true);
});

test('automatic fitting and retail labour ask for review in either order without dropping independent prices',async()=>{
 for(const [account,mode,manualFirst] of [['Staff','ex_vat',true],['Staff','inc_vat',true],['Staff','inc_vat',false],['Contractor','ex_vat',false]]){
  const e=editor(),{ctx,document,window}=e,rows=document.getElementById('privatePricingRows');
  const vat=document.getElementById('job_vat_mode');vat.value=mode;
  const work=document.getElementById('job_work_required');
  work.insertAdjacentHTML('afterend','<div class="jobModalCard"><div class="templateBtns"></div></div><input id="job_customer_account"><button id="addPrivatePriceItem">Add invoice line</button>');
  document.getElementById('job_customer_account').value=account;
  vm.runInContext(fs.readFileSync('public/js/vecta-retail-rates.js','utf8'),ctx);
  ctx.window.VectaJobPricing.install({}, {jobTypeValues:()=>[],fleetIsContractorIncome:value=>value==='Contractor',privatePricingRowHtml:ctx.privatePricingRowHtml,bindPrivatePricing:ctx.bindPrivatePricing,syncPrivatePricingTotal:ctx.syncPrivatePricingTotal});
  const add=document.getElementById('addPrivatePriceItem').nextElementSibling.querySelector('button');
  const hours=add.previousElementSibling;hours.reportValidity=()=>true;
  const decisions=[];let approved=false;window.confirm=text=>{decisions.push(text);return approved;};
  const price=()=>document.getElementById('job_amount_quoted').value;
  const find=document.querySelector('[data-rq-find]');
  if(manualFirst){hours.value='1';add.click();assert.equal(price(),mode==='inc_vat'?'60.00':'50.00');}
  find.click();await new Promise(r=>setImmediate(r));const apply=document.querySelector('[data-rq-apply]');apply.click();
  if(manualFirst&&mode==='inc_vat'){assert.equal(decisions.length,0);assert.equal(price(),'60.00');continue;}
  if(!manualFirst){assert.equal(price(),'212.50');hours.value='1';add.click();assert.equal(price(),'212.50');assert.equal(hours.value,'1');}
  else assert.equal(price(),'50.00');
  assert.equal(decisions.length,1);assert.match(decisions[0],/separate work/);
  approved=true;if(manualFirst)apply.click();else add.click();
  assert.equal(decisions.length,2);assert.equal(price(),'262.50');
  const stored=ctx.privatePricingItemsFromNote(ctx.noteWithPrivatePricing('',ctx.gatherPrivatePricingItems()));
  assert.equal(stored.find(x=>x.description==='Labour · 1 hour').price,50);
  assert.equal(stored.find(x=>x.repair_scope?.kind==='fitting').price,75);
  assert.match(stored.find(x=>x.repair_scope?.kind==='fitting').description,/£50\/hour ex VAT/);
  const reopened=editor({status:'quote',customer_note:ctx.noteWithPrivatePricing('',stored)});
  const freshRows=reopened.document.getElementById('privatePricingRows');
  freshRows.innerHTML=stored.map(reopened.ctx.privatePricingRowHtml).join('');
  reopened.ctx.bindPrivatePricing();
  assert.equal(reopened.document.getElementById('job_amount_quoted').value,'262.50');
  reopened.window.confirm=()=>false;
  assert.equal(reopened.window.vectaReviewFittingOverlap(freshRows,'manual'),false);
  document.getElementById('job_customer_account').value='NMUK';
  document.getElementById('job_customer_account').dispatchEvent(new window.Event('change'));
  assert.equal(add.parentElement.hidden,true);
  hours.value='1';add.click();assert.equal(price(),'262.50');

 }
});

test('job sheet opens a distinct pricing dialog and typed part stays independent of Work required',async()=>{
 const e=editor(),{document,window,ctx}=e;
 const dialog=document.querySelector('#vectaRepairQuote dialog');
 assert.equal(dialog.hasAttribute('open'),false);
 document.getElementById('jobModal').appendChild(document.createElement('input')).id='job_vehicle';
 document.getElementById('job_vehicle').value='Test vehicle';
 document.querySelector('[data-rq-open]').click();
 assert.equal(dialog.hasAttribute('open'),true);
 assert.equal(document.querySelector('[data-rq-registration]').textContent,'AB12CDE');
 assert.equal(document.querySelector('[data-rq-vehicle]').textContent,'Test vehicle');
 const input=document.querySelector('[data-rq-part-input]');
 input.value='front brake pads';input.dispatchEvent(new window.Event('input'));
 assert.equal(document.getElementById('job_work_required').value,'Supply and fit alternator');
 ctx.fetch=async(_,opts)=>{assert.deepEqual(JSON.parse(opts.body),{registration:'AB12CDE',work:'Supply and fit front brake pads'});return {status:400,json:async()=>({status:'UNSUPPORTED_OPERATION'})}};
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 assert.equal(document.querySelector('[data-rq-total]'),null);assert.match(document.querySelector('.rqStatus').textContent,/does not have a confirmed automatic lookup/);
 input.value='Replace alternator';input.dispatchEvent(new window.Event('input'));
 const req=repairRequest({registration:'AB12CDE',work:'Replace alternator'}),f=fixture();f.request=req;
 f.parts.forEach(p=>p.description='Alternator');f.labour={...f.labour,operation:req.operation,operationLabel:'Renew alternator'};
 ctx.fetch=async(_,opts)=>{assert.deepEqual(JSON.parse(opts.body),{registration:'AB12CDE',work:'Replace alternator'});return {status:200,json:async()=>({status:'MATCHED',quote:calculateRepairQuote(f,req,{now})})}};
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 assert.match(document.querySelector('.rqUnavailable').textContent,/NO-STOCK/);
 assert.match(document.querySelector('.rqUnavailable').textContent,/£90.00 inc VAT/);
 assert.ok(document.querySelector('[data-rq-total]'));
 document.querySelector('[data-rq-apply]').click();assert.equal(ctx.gatherPrivatePricingItems().length,0);
 assert.match(document.querySelector('.rqStatus').textContent,/matching repair in Work required/);
 document.querySelector('[data-rq-close]').click();assert.equal(dialog.hasAttribute('open'),false);
});
test('round up and +20% are independent, reversible and do not alter source time or parts',async()=>{
 const e=editor(),{document,ctx}=e;
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 const value=sel=>document.querySelector(sel).textContent;
 const originalParts=value('[data-rq-parts-summary]'),standard=value('[data-rq-total]');
 assert.match(value('[data-rq-time-summary]'),/1.5 hours/);
 document.querySelector('[data-rq-adjust="hour"]').click();
 assert.match(value('[data-rq-time-summary]'),/2 hours/);assert.equal(value('[data-rq-labour-summary]'),'£120.00');
 assert.equal(value('[data-rq-parts-summary]'),originalParts);
 document.querySelector('[data-rq-adjust="plus20"]').click();
 assert.equal(value('[data-rq-labour-summary]'),'£108.00');assert.match(value('[data-rq-time-summary]'),/1.8 hours/);
 assert.match(value('[data-rq-exact-time]'),/Haynes time: 1.5 hours/);
 document.querySelector('[data-rq-adjust="plus20"]').click();assert.equal(value('[data-rq-labour-summary]'),'£108.00');
 document.querySelector('[data-rq-adjust="standard"]').click();assert.equal(value('[data-rq-total]'),standard);
 document.querySelector('[data-rq-adjust="plus20"]').click();document.querySelector('[data-rq-apply]').click();
 const lines=ctx.gatherPrivatePricingItems();assert.equal(lines[1].price,90);assert.equal(lines[1].repair_quote.labour.hoursMilli,1500);assert.equal(lines[1].repair_quote.chargedHoursMilli,1800);
 assert.equal(lines[1].repair_quote.labourAdjustment,'plus20');
 const note=ctx.noteWithPrivatePricing('',lines),reopened=editor({status:'quote',customer_note:note});
 assert.equal(reopened.document.querySelector('[data-rq-labour-summary]').textContent,'£108.00');
 assert.equal(reopened.document.querySelector('[data-rq-adjust="plus20"]').getAttribute('aria-pressed'),'true');
});
test('open job card pricing is lookup-only; completed cards do not mount the lookup',async()=>{
 const e=editor(),{document,ctx}=e;document.getElementById('vectaRepairQuote').remove();
 document.getElementById('job_status').value='booked';e.mount({status:'booked'});
 assert.ok(document.querySelector('[data-rq-open]'));
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 assert.equal(document.querySelector('[data-rq-apply]').hidden,true);
 assert.equal(document.querySelector('[data-rq-apply]').disabled,true);
 document.querySelector('[data-rq-apply]').click();assert.equal(ctx.gatherPrivatePricingItems().length,0);
 document.getElementById('vectaRepairQuote').remove();document.getElementById('job_status').value='completed';e.mount({status:'completed'});
 assert.equal(document.getElementById('vectaRepairQuote'),null);
});

test('labour round-up is on the combined charged time once, not compounded across parts',async()=>{
 const e=editor(),{ctx,document,window}=e;
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 document.querySelector('[data-rq-add]').click();
 const row=document.querySelector('[data-rq-items]').children[1];
 for(const [sel,v] of [['[data-rq-description]','Extra fixture part'],['[data-rq-cost]','20'],['[data-rq-hours]','0.2']]){const input=row.querySelector(sel);input.value=v;input.dispatchEvent(new window.Event('input'));}
 // 1.5+0.5 standard = 2 hours. No whole-hour increase to 3 or 4.
 document.querySelector('[data-rq-adjust="hour"]').click();
 assert.equal(document.querySelector('[data-rq-time-summary]').textContent,'2 hours charged');
 document.querySelector('[data-rq-adjust="plus20"]').click();
 assert.equal(document.querySelector('[data-rq-time-summary]').textContent,'2.4 hours charged');
 assert.equal(document.querySelector('[data-rq-labour-summary]').textContent,'£144.00');
 document.querySelector('[data-rq-apply]').click();
 assert.equal(ctx.gatherPrivatePricingItems()[0].repair_quote.chargedHoursMilli,2400);
});


test('suggested selling price is VAT inclusive, main figure uses standard markup and trade price stays private',async()=>{
 const e=editor(),{document,window,ctx}=e;
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
 const value=sel=>document.querySelector(sel).textContent;
 assert.equal(value('[data-rq-parts-summary]'),'£162.01');
 assert.equal(value('[data-rq-trade-cost]'),'Trade cost (ex VAT): £100.01');
 assert.equal(document.querySelector('[data-rq-actual-sale]').hidden,true);
 const cost=document.querySelector('[data-rq-cost]'),sale=document.querySelector('[data-rq-sale]');
 for(const cents of [2000,4999,5000,5001,10000,14999,15000,15001,20000,40000]){
  cost.value=(cents/100).toFixed(2);cost.dispatchEvent(new window.Event('input'));
  assert.equal(value('[data-rq-parts-summary]'),'£'+(Math.round(repairPartsPrice(cents)*1.2)/100).toFixed(2));
  assert.equal(value('[data-rq-trade-cost]'),'Trade cost (ex VAT): £'+(cents/100).toFixed(2));
  assert.equal(Math.round(Number(sale.value)*100),repairPartsPrice(cents));
 }
 sale.value='490';sale.dispatchEvent(new window.Event('input'));
 assert.equal(value('[data-rq-parts-summary]'),'£564.00');
 assert.equal(value('[data-rq-actual-sale]'),'Edited selling price (inc VAT): £588.00');
 assert.equal(document.querySelector('[data-rq-actual-sale]').hidden,false);
 document.querySelector('[data-rq-apply]').click();
 assert.equal(ctx.gatherPrivatePricingItems()[0].price,490);
 assert.ok(ctx.gatherPrivatePricingItems().every(i=>!/(trade cost|suggested selling)/i.test(i.description)));
 const note=ctx.noteWithPrivatePricing('',ctx.gatherPrivatePricingItems()),reopened=editor({status:'quote',customer_note:note});
 assert.equal(reopened.document.querySelector('[data-rq-parts-summary]').textContent,'£564.00');
 assert.equal(reopened.document.querySelector('[data-rq-actual-sale]').textContent,'Edited selling price (inc VAT): £588.00');
});


test('billing uplift does not alter the saved planning estimate or the converted quote slot',async()=>{
 for(const [mode,charged] of [['standard',1500],['hour',2000],['plus20',1800]]){
  const {ctx,document}=editor(),hours=document.getElementById('job_estimated_hours');
  document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));
  document.querySelector('[data-rq-adjust="'+mode+'"]').click();document.querySelector('[data-rq-apply]').click();
  const lines=ctx.gatherPrivatePricingItems(),meta=lines[0].repair_quote;
  assert.equal(meta.chargedHoursMilli,charged);assert.equal(meta.planningHoursMilli,1500);assert.equal(hours.value,'1.5');
  let stored={id:'q',status:'quote',booking_date:'2027-01-05',drop_time:'08:00',technician:'Alfie',estimated_hours:1.5};
  ctx.app={jobs:[stored,{id:'occupied',status:'booked',booking_date:'2027-01-05',drop_time:'09:30',technician:'Alfie',estimated_hours:0.5}]};
  ctx.clockMinutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3,5));ctx.plannerTechnicianLane=s=>s;ctx.normaliseClock=s=>s;ctx.timeFromMinutes=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');ctx.saveLocal=()=>{};
  for(const name of ['roundPlannerMinutesUp','mechanicBookingIntervals','findNextMechanicSlot'])vm.runInContext(functionSource(name),ctx);
  // Use the actual conversion function; saveJob is a local stub that reads the
  // same planning field and uses Main's actual slot finder, never a live save.
  ctx.saveJob=async()=>{stored.estimated_hours=Number(hours.value);stored.status=document.getElementById('job_status').value;return true;};
  const source=html.match(/async function convertQuoteToJob\(id\)\{[^\n]+\}/)[0];vm.runInContext(source,ctx);
  await ctx.convertQuoteToJob('q');assert.equal(stored.status,'booked');assert.equal(ctx.findNextMechanicSlot(stored,'q').drop_time,'08:00');
 }
 const {ctx,document}=editor(),hours=document.getElementById('job_estimated_hours');hours.value='0.75';
 document.querySelector('[data-rq-find]').click();await new Promise(r=>setImmediate(r));document.querySelector('[data-rq-adjust="hour"]').click();document.querySelector('[data-rq-apply]').click();
 assert.equal(hours.value,'0.75');assert.equal(ctx.gatherPrivatePricingItems()[0].repair_quote.planningEstimateSeeded,false);
});
