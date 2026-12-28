import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
import vm from 'node:vm';
const read=p=>readFileSync(p,'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const quotes=()=>[{id:A,message:'First quote',estimated_pence:10000,status:'pending',photo_ids:['photo-a']},{id:B,message:'Second quote',estimated_pence:20000,status:'pending',photo_ids:['photo-b']}];
function fixture({direct=false}={}){
 const {document}=parseHTML(read('public/track.html')); document.hidden=false;
 const el=id=>document.getElementById(id),dialog=el('approvalDialog');
 dialog.showModal=()=>{dialog.open=true};dialog.close=()=>{dialog.open=false;window.VectaCustomerPortal?.detailState()};
 const state={quotes:quotes(),calls:[],hold:null,statusHold:null,writeLost:false,writeHold:null};
 const snapshot=()=>({booking:{registration:'TEST001',booking_date:'2027-01-05',can_message:true},events:[],approvals:structuredClone(state.quotes)});
 const window={addEventListener(){}};
 const context={window,document,location:{hash:direct?'#approval.'+A+'.fixture':'#fixture',search:''},URLSearchParams,Intl,Date,AbortSignal,crypto,setTimeout(){},clearTimeout(){},
 fetch:async(_url,{body})=>{
  const b=JSON.parse(body);state.calls.push(b);
  if(b.action==='portal-status'){
   const data=snapshot();if(state.hold)await state.hold;return Response.json(data);
  }
  if(b.action==='approval-status'){
   if(state.statusHold)await state.statusHold;return Response.json({approval:structuredClone(state.quotes.find(q=>q.id===b.approval_id))});
  }
  if(b.action==='approval-decide'){
   if(state.writeHold)await state.writeHold;
   const item=state.quotes.find(q=>q.id===b.approval_id);
   if(item.status!=='pending'&&item.status!==b.decision)return Response.json({error:'Conflict'},{status:409});
   item.status=b.decision;
   if(state.writeLost){state.writeLost=false;return Response.json({error:'Connection lost'},{status:503});}
   return Response.json({approval:structuredClone(item)});
  }
  if(b.action==='status')return Response.json({registration:'TEST001',stage:'scheduled',title:'In the workshop'});
  throw Error('Unexpected mocked action '+b.action);
 }};
 vm.runInNewContext(read('public/js/vecta-progress.js'),context);
 vm.runInNewContext(read('public/js/vecta-customer-portal.js'),context);
 const rows=()=>[...document.querySelectorAll('.workQuoteItem')];
 const buttons=()=>rows().map(row=>[...row.querySelectorAll('button')]);
 const view=i=>buttons()[i].find(b=>b.textContent==='View request & respond');
 const choice=(i,value)=>buttons()[i].find(b=>b.dataset.choice===value);
 const submit=()=>[...el('portalWorkList').children].find(b=>b.tagName==='BUTTON');
 return {el,dialog,window,state,rows,view,choice,submit};
}
test('direct approval survives multi-quote summary; row evidence uses only selected quote and staged decisions survive detail response',async()=>{
 const f=fixture({direct:true});await tick();assert.equal(f.dialog.open,true);
 assert.equal(f.el('approvalMessage').textContent,'First quote');
 assert.equal(f.rows().length,2);f.dialog.close();
 f.choice(0,'approved').onclick();
 let release;f.state.statusHold=new Promise(r=>release=r);
 f.view(1).onclick();assert.equal(f.el('approvalPhotos').hidden,true);
 release();f.state.statusHold=null;await tick();
 assert.equal(f.el('approvalMessage').textContent,'Second quote');
 assert.equal(f.el('approvalPhotos').hidden,false);
 f.el('quoteReply').value='Keep the old parts';f.el('quoteReply').oninput();
 await f.el('declineWork').onclick();
 assert.match(f.rows()[1].textContent,/Declined/);
 assert.equal(f.choice(0,'approved').getAttribute('aria-pressed'),'true');
 assert.deepEqual(f.state.calls.filter(b=>b.action==='approval-decide').map(b=>[b.approval_id,b.reply]),[[B,'Keep the old parts']]);
});
test('late summary cannot restore a decision, but subsequent server snapshots remain authoritative',async()=>{
 const f=fixture();await tick();f.view(1).onclick();await tick();
 let release;f.state.hold=new Promise(r=>release=r);
 const refresh=f.window.VectaCustomerPortal.refresh();await tick();
 await f.el('declineWork').onclick();
 assert.match(f.rows()[1].textContent,/Declined/);
 release();f.state.hold=null;await refresh;
 assert.match(f.rows()[1].textContent,/Declined/);
 // New, independently confirmed server data, not a local staged guess.
 f.state.quotes[1].status='approved';await f.window.VectaCustomerPortal.refresh();
 assert.match(f.rows()[1].textContent,/Approved/);assert.equal(f.view(1),undefined);
});
test('lost committed response retains the exact UUID and note, prevents overlapping batch, and replay reconciles',async()=>{
 const f=fixture();await tick();f.choice(0,'approved').onclick();f.view(1).onclick();await tick();
 f.el('quoteReply').value='Keep these parts';f.el('quoteReply').oninput();f.state.writeLost=true;
 await f.el('approveWork').onclick();
 assert.equal(f.el('quoteReply').readOnly,true);assert.equal(f.el('quoteReply').value,'Keep these parts');
 f.dialog.close();assert.equal(f.submit().disabled,true);
 // Another device seeing the committed decision cannot make this browser send a second choice.
 await f.window.VectaCustomerPortal.refresh();assert.match(f.rows()[1].textContent,/Approved/);
 assert.equal(f.submit().disabled,true);
 f.window.VectaProgressApproval.open(B);await tick();await f.el('retryApproval').onclick();
 const writes=f.state.calls.filter(b=>b.action==='approval-decide');
 assert.equal(writes.length,2);assert.equal(writes[0].reply_id,writes[1].reply_id);
 assert.equal(writes[0].reply,writes[1].reply);assert.equal(!!f.dialog.open,false);
 assert.equal(f.choice(0,'approved').getAttribute('aria-pressed'),'true');
});
test('while batch is submitting the direct and history routes cannot start another write',async()=>{
 const f=fixture();await tick();
 f.choice(0,'approved').onclick();f.choice(1,'declined').onclick();
 let release;f.state.writeHold=new Promise(r=>release=r);
 const pending=f.submit().onclick();await tick();
 assert.equal(f.view(1).disabled,true);
 f.window.VectaProgressApproval.open(B);assert.equal(!!f.dialog.open,false);
 release();f.state.writeHold=null;await pending;
 assert.deepEqual(f.state.calls.filter(b=>b.action==='approval-decide').map(b=>[b.approval_id,b.decision]),[[A,'approved'],[B,'declined']]);
});
test('both deployed quote navigation scripts remain byte-identical',()=>{
 for(const name of ['vecta-customer-portal.js','vecta-progress.js'])assert.equal(read('public/js/'+name),read('website/js/'+name));
});
