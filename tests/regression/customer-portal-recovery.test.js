import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
const js=fs.readFileSync('public/app/garage.js','utf8');
const fn=(start,next)=>js.slice(js.indexOf(start),js.indexOf(next,js.indexOf(start)+1));
test('missing dates are actual controls while saved dates and SORN are not placeholders',()=>{
 const c={date:x=>x||'Add date',esc:x=>String(x),plate:x=>x,carArt:()=>'',dueClass:()=>''};
 vm.runInNewContext(fn('function annualServiceMileage(','function dueClass(')+'\n'+fn('function carCard(','function mountImages('),c);
 const vehicle={id:'one',registration:'QA12ABC',vehicle_data:{},service_automatic:true};
 const page=car=>parseHTML(c.carCard(car)).document;
 assert.deepEqual([...page(vehicle).querySelectorAll('[data-due-field]')].map(x=>[x.tagName,x.dataset.dueField]),[['BUTTON','mot'],['BUTTON','tax'],['BUTTON','service']]);
 assert.equal(page(vehicle).querySelector('[data-insurance-date]').tagName,'BUTTON');
 const saved=page({...vehicle,vehicle_data:{tax_status:'SORN'},mot_due:'2027-02-01',service_due:'2027-01-05',service_booked:true});
 assert.equal(saved.querySelectorAll('[data-due-field]').length,0);assert.match(saved.toString(),/SORN/);
 const annual=page({...vehicle,service_due:'2027-01-05',service_due_mileage:62000});
 assert.match(annual.querySelector('.serviceMileageDue').textContent,/or 62,000 miles/);assert.equal(annual.querySelector('.serviceMileageNote').textContent,'Whichever comes first');
 const booked=page({...vehicle,service_due:'2027-01-05',service_booked:true,service_due_mileage:62000});
 assert.match(booked.querySelector('.serviceMileageDue').textContent,/Due at 62,000 miles/);assert.equal(booked.querySelector('.serviceMileageNote'),null);
 assert.match(page({...vehicle,service_due:'2027-01-05',service_due_mileage:9001}).querySelector('.serviceMileageDue').textContent,/9,001 miles/);
 assert.match(page({...vehicle,service_due:'2027-01-05',service_due_mileage:2050000}).querySelector('.serviceMileageDue').textContent,/2,050,000 miles/);
 assert.equal(page({...vehicle,service_automatic:false,service_due:'2027-01-05',service_due_mileage:62000}).querySelector('.serviceMileageDue'),null);

});
test('documents show and retry failure in-place without dropping loaded invoices or paging cursor',async()=>{
 const {document}=parseHTML('<html><body><div id="documentCars"></div><div id="vehicleDocuments"></div></body></html>');
 Object.defineProperty(document.defaultView.HTMLSelectElement.prototype,"value",{configurable:true,get(){return this.querySelector("option[selected],option")?.getAttribute("value")||"";}});
 const calls=[];let error=true;
 const c={document,$:id=>document.getElementById(id),garage:{vehicles:[{id:'one',registration:'QA12ABC',vehicle_data:{}}]},esc:String,date:String,navigator:{onLine:true},motHistory:()=>'',modal(){},run(){},savePdf(){},api:async(action,{vehicle_id,offset})=>{assert.equal(action,'garage-history');assert.equal(vehicle_id,'one');calls.push(offset);if(error)throw Error('temporarily unavailable');return {bookings:[{date:'2026-12-18',documents:[{id:'invoice'+offset,type:'invoice',label:'Invoice '+offset}]}],next_offset:offset?null:30};}};
 vm.runInNewContext(fn('async function documentsPage(','async function history('),c);
 await c.documentsPage();
 const more=c.$('loadPaperwork'),status=c.$('paperworkStatus'),list=c.$('documentList');
 assert.equal(more.previousElementSibling,status);assert.match(status.textContent,/couldn’t load your paperwork/);assert.equal(more.textContent,'Try again');
 error=false;await more.onclick();assert.match(list.textContent,/Invoice 0/);assert.equal(status.textContent,'');
 error=true;await more.onclick();assert.match(list.textContent,/Invoice 0/);assert.match(status.textContent,/older visits/);assert.equal(more.textContent,'Try again');
 error=false;await more.onclick();assert.equal(list.querySelectorAll('button').length,2);assert.equal(more.hidden,true);assert.deepEqual(calls,[0,0,30,30]);
});
test('a PDF failure and retry stay with the affected document and do not fetch history again',async()=>{
 const {document}=parseHTML('<html><body><div id="documentCars"></div><div id="vehicleDocuments"></div></body></html>');
 Object.defineProperty(document.defaultView.HTMLSelectElement.prototype,'value',{configurable:true,get(){return this.querySelector('option')?.getAttribute('value')||'';}});
 const calls=[];let fail=true, saved=0, resolveDownload;
 const c={document,$:id=>document.getElementById(id),garage:{vehicles:[{id:'one',registration:'QA12ABC',vehicle_data:{}}]},esc:String,date:String,navigator:{onLine:true},motHistory:()=>'',modal(){},run(){},
 savePdf(pdf,inModal,feedback){assert.equal(inModal,false);assert.equal(pdf.filename,'example.pdf');saved++;feedback.textContent='Ready';},
 api:async(action,payload)=>{calls.push(action);if(action==='garage-history')return {bookings:[{date:'2026-12-18',documents:[{id:'invoice',type:'invoice',label:'Invoice'}]}],next_offset:null};
 assert.deepEqual({...payload},{vehicle_id:'one',document_id:'invoice',type:'invoice'});if(fail)throw Error('Temporary issue');return new Promise(r=>{resolveDownload=r;});}};
 vm.runInNewContext(fn('async function documentsPage(','async function history('),c);await c.documentsPage();
 const row=c.$('documentList').firstElementChild,button=row.querySelector('button'),feedback=row.querySelector('[role=status]');
 await button.onclick();assert.match(feedback.textContent,/couldn’t download this PDF/);assert.match(button.textContent,/^Try again: Invoice/);assert.equal(c.$('paperworkStatus').textContent,'');
 fail=false;const retry=button.onclick();assert.equal(button.disabled,true);resolveDownload({filename:'example.pdf'});await retry;
 assert.equal(saved,1);assert.equal(feedback.textContent,'Ready');assert.doesNotMatch(button.textContent,/Try again/);
 const stale=button.onclick();row.remove();resolveDownload({filename:'example.pdf'});await stale;
 assert.equal(saved,1);assert.deepEqual(calls,['garage-history','garage-document','garage-document','garage-document']);
});
