import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

test('month-end keeps existing non-void invoices visible and hides inactive income streams',()=>{
 const html=fs.readFileSync('index.html','utf8');
 const app={invoices:[
  {id:'1',fleet_customer:'NMUK',fleet_month:'2026-11',status:'draft',invoice_number:'EX1'},
  {id:'2',fleet_customer:'Staff',fleet_month:'2026-10',status:'unpaid',invoice_number:'EX2'},
  {id:'3',fleet_customer:'Other',fleet_month:'2026-11',status:'void',invoice_number:'EX3'},
 ]};
 const c=vm.createContext({app,fleetEomMonth:'2026-11',fleetEomCustomer:'',fleetEomJobs:()=>[],fleetInvoiceCustomers:()=>['NMUK','Staff','Other'],fleetEomCustomerTotal:()=>0,fleetEomCustomerEmail:x=>x+'@example.test',fleetNormaliseCustomer:x=>String(x||'').toUpperCase(),money:x=>'£'+x,esc:String});
 c.window=c;
 vm.runInContext(fs.readFileSync('public/js/vecta-invoice-rules.js','utf8'),c);
 for(const [name,next] of [['vectaInvoiceIsActive','vectaActiveInvoices'],['vectaActiveInvoices',null],['fleetEomSavedPreview','fleetEomPreviewInvoice'],['fleetEomCustomerVisible',null],['fleetEomVisibleRows',null],['fleetEomBaseHtml',null]]){
  const start=html.indexOf('function '+name+'(');
  const end=next?html.indexOf('function '+next+'(',start):html.indexOf('\n',start);
  vm.runInContext(html.slice(start,end),c);
 }
 const render=()=>parseHTML(c.fleetEomBaseHtml()).document;
 const values=doc=>[...doc.querySelectorAll('.fleetEomStatus')].map(el=>el.textContent);
 const before=JSON.stringify(app);
 const nov=render();
 assert.deepEqual([...nov.querySelectorAll('.fleetEomCustomerHead span')].map(e=>e.textContent),['Customer / income stream','Jobs','Total ex VAT','Invoice created','Invoice email']);
 assert.deepEqual(values(nov),['✓']);
 assert.equal(nov.querySelector('[data-eom-customer="NMUK"] .fleetEomStatus').getAttribute('aria-label'),'Invoice created');
 assert.equal(nov.querySelector('[data-eom-customer="Staff"]'),null);
 c.fleetEomMonth='2026-10';
 assert.deepEqual(values(render()),[]);
 assert.equal(render().querySelector('[data-eom-customer="Staff"]'),null);
 assert.equal(app.invoices[1].invoice_number,'EX2');
 assert.equal(JSON.stringify(app),before);
});
