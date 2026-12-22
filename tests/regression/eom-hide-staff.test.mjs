import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import '../../public/js/vecta-invoice-rules.js';
const html=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8');

function oneLine(name){
 const start=html.indexOf('function '+name+'(');
 assert.notEqual(start,-1,name);
 return html.slice(start,html.indexOf('\n',start));
}
function auditSource(){
 const start=html.indexOf('function fleetEomAudit(');
 assert.notEqual(start,-1);
 return html.slice(start,html.indexOf('\n}',start)+2);
}
function fixture(selected='',staffRows=true){
 const data=[
  {customer:'NKC',amount:50,job:{id:'n1',amount_quoted:50},date:'2026-11-25'},
  {customer:'NKC',amount:50,job:{id:'n2',amount_quoted:50},date:'2026-11-26'},
  {customer:'NMUK',amount:220,job:{id:'m1',amount_quoted:220},date:'2026-11-26'}
 ];
 if(staffRows)data.push({customer:'Staff',amount:180,job:{id:'s1'},date:'2026-11-26'});
 const invoices=[{id:'historic-staff',fleet_customer:'Staff',fleet_month:'2026-11'}];
 const instance=new Function('data','invoices','selected',`
 let fleetEomMonth='2026-11',fleetEomCustomer=selected;
 let app={jobs:[{id:'unassigned'}]};
 const fleetEomJobs=()=>data,fleetInvoiceCustomers=()=>['NMUK','Staff','NKC','EMPTY'];
 const fleetEomSavedPreview=name=>invoices.find(i=>i.fleet_customer===name)||null;
 const fleetEomCustomerTotal=(_name,_month,rows)=>rows.reduce((sum,r)=>sum+r.amount,0);
 const fleetNormaliseCustomer=v=>String(v).trim(),todayIso=()=> '2026-12-22';
 const fleetInvoiceCustomerProfile=()=>({}),vectaActiveInvoices=()=>invoices,fleetEomCustomerEmail=()=> 'test@example.invalid';
 const fleetEomItemisedRowsHtml=r=>'<span data-job="'+r.job.id+'"></span>';
 const esc=v=>String(v),money=v=>'£'+v.toFixed(2);
 const financeEffectiveJob=j=>j,financeIsRecognisedJob=()=>true,financeCompletedDate=()=> '2026-11-26';
 const fleetCustomerForJob=()=>'',fleetEomIsHeld=()=>false,financeSavedInvoiceForJob=()=>null,financeInvoiceExVatValue=()=>null;
 ${oneLine('fleetEomCustomerVisible')}
 ${oneLine('fleetEomVisibleRows')}
 ${oneLine('fleetEomBaseHtml')}
 ${auditSource()}
 return {render:fleetEomBaseHtml,audit:fleetEomAudit,allRows:fleetEomJobs,selection:()=>fleetEomCustomer,invoices};
 `)(data,invoices,selected);
 return {instance,data,invoices};
}

test('month end summary includes NMUK and contractor jobs and net totals, not staff',()=>{
 const {instance,data,invoices}=fixture();
 const before=JSON.stringify({data,invoices}),out=instance.render();
 assert.match(out,/data-eom-customer="NMUK"/);
 assert.match(out,/data-eom-customer="NKC"/);
 assert.doesNotMatch(out,/data-eom-customer="Staff"|data-eom-customer="EMPTY"/);
 assert.match(out,/<small>Completed jobs<\/small><strong>3<\/strong>/);
 assert.match(out,/<small>Total ex VAT<\/small><strong>£320\.00<\/strong>/);
 assert.match(out,/<small>Income streams with work<\/small><strong>2<\/strong>/);
 assert.match(out,/<b>NKC<\/b><span>2<\/span><strong>£100\.00<\/strong>/);
 assert.deepEqual(instance.audit('2026-11'),{finalised:4,unassigned:1,unpriced:0});
 assert.equal(instance.allRows('2026-11').length,4,'shared finance and historical invoice row source unchanged');
 assert.equal(JSON.stringify({data,invoices}),before,'render must not change any jobs or invoice records');
});
test('saved historical Staff invoice stays out of month-end list even without current Staff work',()=>{
 const {instance}=fixture('',false);
 assert.doesNotMatch(instance.render(),/data-eom-customer="Staff"/);
 assert.equal(instance.invoices[0].id,'historic-staff');
});
test('stale Staff selection returns to fleet summary; contractor details remain usable',()=>{
 const {instance}=fixture(' Staff ');
 assert.match(instance.render(),/<h2>End of month invoicing<\/h2>/);
 assert.equal(instance.selection(),'');
 const {instance:nkc}=fixture('NKC');
 const out=nkc.render();
 assert.match(out,/<h2>NKC<\/h2>/);
 assert.match(out,/data-job="n1"/);
 assert.match(out,/data-job="n2"/);
 assert.doesNotMatch(out,/data-job="s1"/);
 assert.match(out,/£100\.00/);
});

