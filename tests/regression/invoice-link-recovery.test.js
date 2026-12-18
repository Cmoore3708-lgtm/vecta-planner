import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import test from 'node:test';
import {parseHTML} from 'linkedom';

const source=readFileSync(new URL('../../public/js/vecta-invoice-save.js',import.meta.url),'utf8');
const planner=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
function fixture(clipboard){
 const {document,Event}=parseHTML('<div id="invoiceModal"><div class="modalCard"><table><tbody id="invoiceLines"></tbody></table><div class="modalFoot"></div></div></div>');
 const window={navigator:{clipboard}};
 runInNewContext(source,{window});
 const modal=document.querySelector('#invoiceModal'),invoice={id:'test-invoice',invoice_number:'TEST-1',status:'saved',updated_at:'2026-12-18T12:00:00Z',lines:[{description:'Replace pads',amount:140}],total:140};
 let draft=structuredClone(invoice), issued=0;
 const mount=(record=invoice,override)=>window.VectaInvoiceSave.mountCustomerLink({modal,invoice:record,gather:()=>draft,issue:override??(async saved=>{assert.equal(saved,invoice);issued++;return 'https://workshop.example/i/abcdefghijklmnopqrstuvwx'})});
 return {mount, modal, invoice, get issued(){return issued;}, change(overrides){draft={...draft,...overrides};modal.firstElementChild.dispatchEvent(new Event('input'));}};
}
test('an amended saved invoice explains stale links and requires save before copying',async()=>{
 const copied=[],f=fixture({writeText:async url=>copied.push(url)}),panel=f.mount();
 const button=panel.querySelector('button'),status=panel.querySelector('[role="status"]');
 assert.equal(status.textContent,'');assert.equal(f.issued,0);
 assert.equal(f.modal.getAttribute('aria-hidden'),'false');
 f.change({payment_method:'card'});assert.equal(button.disabled,false);assert.equal(status.textContent,'');
 f.change({lines:[{description:'Replace rear pads',amount:140}]});
 assert.equal(button.disabled,true);assert.match(status.textContent,/previously shared invoice links/);
 await button.onclick();assert.equal(f.issued,0);
 f.change({lines:[{amount:140,description:'Replace pads'}]});
 assert.equal(button.disabled,false);assert.equal(status.textContent,'');
 await button.onclick();assert.equal(f.issued,1);assert.match(status.textContent,/Nothing was sent/);
 assert.deepEqual(copied,['https://workshop.example/i/abcdefghijklmnopqrstuvwx']);
 assert.equal(f.mount({...f.invoice,status:'draft'}),undefined);
});
test('fresh-link copy falls back to a visible private URL without clipboard permission',async()=>{
 const f=fixture(),panel=f.mount(),field=panel.querySelector('input');
 field.select=()=>{};field.focus=()=>{};
 await panel.querySelector('button').onclick();
 assert.equal(field.hidden,false);assert.match(field.value,/\/i\//);assert.match(panel.querySelector('[role="status"]').textContent,/Copy the fresh link below/);
});
test('Workshop invoice editor connects the recovery control to authenticated issue, not messaging',()=>{
 assert.match(planner,/if\(id&&!isFleetEomInvoice&&!window\.VECTA_MECHANIC_DEPLOYMENT\).*mountCustomerLink.*issue:function\(saved\)\{return window\.VectaInvoiceSave\.customerLink\(saved,true\)\}/);
 assert.match(source,/expected_updated_at:requireCurrent\?inv\.updated_at:undefined/);
});
