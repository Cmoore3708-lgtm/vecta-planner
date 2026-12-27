import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync('public/app/garage.js','utf8');
const historySource=source.slice(source.indexOf(' async function history('),source.indexOf(' function savePdf('));

function harness(){
 const cars=[{id:'a',registration:'ZZ00AAA'},{id:'b',registration:'ZZ00BBB'}];
 const dialog={open:false},messages=[],requests=[],files=[];
 const controls={modal:dialog};
 const row=(id,page)=>({work:id+' '+page});
 const ctx={garage:{vehicles:cars,email:'fixture@example.invalid'},modalVersion:0,historyVehicle:null,
   $:id=>controls[id],plate:r=>r,esc:v=>String(v??''),motHistory:()=>'',bookingRows:b=>b.map(x=>x.work).join('|'),
   message:(value,modal=false)=>messages.push({value,modal}),run:async(b,fn)=>fn(),
   modal(html){
     for(const id of ['bookingsHistory','olderHistory','downloadHistory'])if(controls[id])controls[id].isConnected=false;
     dialog.open=true;controls.modalBody={innerHTML:html};
     return ++ctx.modalVersion;
   },
   api(action,body){
     if(action==='garage-history'&&body.offset==null)return Promise.resolve({bookings:[row(body.vehicle_id,0)],next_offset:1});
     if(action==='garage-history')return new Promise((resolve,reject)=>requests.push({action,body,resolve,reject}));
     requests.push({action,body});return Promise.resolve({filename:body.document_id||body.vehicle_id});
   },
   savePdf:data=>files.push(data)
 };
 Object.defineProperty(controls,'modalBody',{configurable:true,get(){return body},set(v){body=v;Object.defineProperty(body,'innerHTML',{get(){return this.html},set(html){this.html=html;const m=html.match(/ZZ00AAA|ZZ00BBB/);if(!html.includes('bookingsHistory'))return;
   const id=m[0]==='ZZ00AAA'?'a':'b';
   controls.bookingsHistory={isConnected:true,rows:[id+' 0'],insertAdjacentHTML(_pos,html){this.rows.push(...html.split('|'))}};
   controls.olderHistory={isConnected:true,disabled:false,hidden:false};controls.downloadHistory={isConnected:true};
 }});}});
 let body;
 vm.createContext(ctx);vm.runInContext(historySource,ctx);
 return {dialog,messages,requests,files,open:id=>ctx.history(id),close(){dialog.open=false;ctx.modalVersion++;},other(){ctx.modal('unrelated modal');delete controls.bookingsHistory;delete controls.olderHistory;},get list(){return controls.bookingsHistory},get more(){return controls.olderHistory},page(){return controls.olderHistory.onclick({currentTarget:controls.olderHistory});},download:(id)=>ctx.download({dataset:{document:id,type:'invoice'}}),report:()=>controls.downloadHistory.onclick({currentTarget:controls.downloadHistory}),resolve(i,id,n,next){requests[i].resolve({bookings:[row(id,n)],next_offset:next});},fail(i,error){requests[i].reject(error);}};
}
test('normal older history pagination maintains offset and stops at the end',async()=>{
 const h=harness();await h.open('a');
 let p=h.page();assert.equal(h.more.disabled,true);await h.page();assert.equal(h.requests.length,1);
 assert.equal(h.requests[0].body.offset,1);h.resolve(0,'a',1,2);await p;
 assert.deepEqual(h.list.rows,['a 0','a 1']);assert.equal(h.more.hidden,false);
 p=h.page();assert.equal(h.requests[1].body.offset,2);h.resolve(1,'a',2,null);await p;
 assert.deepEqual(h.list.rows,['a 0','a 1','a 2']);assert.equal(h.more.hidden,true);
 await h.page();assert.equal(h.requests.length,2);
});
test('late A page cannot contaminate B history or offset; B PDF uses B identity',async()=>{
 const h=harness();await h.open('a');const p=h.page();h.close();await h.open('b');
 h.resolve(0,'a',1,null);await p;assert.deepEqual(h.list.rows,['b 0']);assert.equal(h.more.hidden,false);
 const q=h.page();assert.equal(h.requests[1].body.vehicle_id,'b');assert.equal(h.requests[1].body.offset,1);
 h.resolve(1,'b',1,null);await q;assert.deepEqual(h.list.rows,['b 0','b 1']);
 await h.download('b-doc');assert.equal(h.requests.at(-1).body.vehicle_id,'b');assert.equal(h.requests.at(-1).body.document_id,'b-doc');
 await h.report();assert.equal(h.requests.at(-1).body.vehicle_id,'b');assert.equal(h.files.length,2);
});
test('closed dialog and reopened same car do not receive old page',async()=>{
 const h=harness();await h.open('a');const p=h.page(),list=h.list;h.close();h.resolve(0,'a',1,null);await p;assert.deepEqual(list.rows,['a 0']);
 await h.open('a');const old=h.page();h.close();await h.open('a');h.resolve(1,'a',1,null);await old;assert.deepEqual(h.list.rows,['a 0']);assert.equal(h.more.hidden,false);
});
test('unrelated modal receives neither stale page nor stale failure',async()=>{
 const h=harness();await h.open('a');const p=h.page();h.close();h.other();h.resolve(0,'a',1,null);await p;
 await h.open('a');const q=h.page();h.close();await h.open('b');const before=h.messages.length;h.fail(1,Object.assign(Error('slow'),{name:'TimeoutError'}));await q;assert.equal(h.messages.length,before);assert.deepEqual(h.list.rows,['b 0']);assert.equal(h.more.hidden,false);
});
test('same dialog failure preserves pagination and existing timeout feedback',async()=>{
 const h=harness();await h.open('a');const p=h.page();h.fail(0,Object.assign(Error('slow'),{name:'TimeoutError'}));await p;
 assert.deepEqual(h.list.rows,['a 0']);assert.equal(h.more.disabled,false);assert.equal(h.more.hidden,false);
 assert.deepEqual(h.messages.at(-1),{value:'This is taking longer than expected. Please try again.',modal:true});
 const q=h.page();assert.equal(h.requests[1].body.offset,1);h.resolve(1,'a',1,null);await q;assert.deepEqual(h.list.rows,['a 0','a 1']);
});
test('both portal copies are identical',()=>assert.equal(source,fs.readFileSync('website/app/garage.js','utf8')));
