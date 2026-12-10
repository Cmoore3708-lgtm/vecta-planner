import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const bind=html.match(/if\(saveJobButton\)saveJobButton\.onclick=[^\n]*?;var createQuoteButton/)?.[0].replace(/;var createQuoteButton$/,'');
const bindHeader=html.match(/if\(mobileSaveButton\)mobileSaveButton\.onclick=[^\n]*?;var deleteButton/)?.[0].replace(/;var deleteButton$/,'');
assert.ok(bind && bindHeader, 'both job-card Save entry points');

function buttons({existing=true,phone=true,view='planner',modal=false}={}){
 const calls=[];
 let finish;
 const saveResult=new Promise(resolve=>finish=resolve);
 const saveJobButton={click(){return this.onclick()}};
 const mobileSaveButton={};
 const state={saveJobButton,mobileSaveButton,view,id:existing?'job-7':null,j:{id:'job-7'},
  document:{querySelector:()=>modal?{}:null},
  window:{matchMedia:q=>({matches:phone && q.includes('760px')}),scrollTo:(...pos)=>calls.push(pos)},
  saveJob:job=>{assert.equal(job,'job-7');return saveResult}};
 vm.runInNewContext(bind+';'+bindHeader,state);
 return {saveJobButton,mobileSaveButton,calls,finish};
}

test('either mobile Save button returns an edited job to the top after saving',async()=>{
 for(const name of ['saveJobButton','mobileSaveButton']){
  const t=buttons();
  t[name].onclick();
  assert.deepEqual(t.calls,[]);
  t.finish(true);
  await new Promise(setImmediate);
  assert.deepEqual(t.calls,[[0,0]]);
 }
});

test('a failed save, desktop, new job or another open view does not jump',async()=>{
 for(const [input,saved] of [[{},false],[{phone:false},true],[{existing:false},true],[{view:'jobs'},true],[{modal:true},true]]){
  const t=buttons(input);
  const saving=t.saveJobButton.click();
  t.finish(saved);
  await saving;
  assert.deepEqual(t.calls,[]);
 }
});
