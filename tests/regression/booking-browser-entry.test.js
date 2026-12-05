import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const script=fs.readFileSync('public/js/vecta-install-guide.js','utf8');
const fragment='#request.fixture.'+'r'.repeat(43);
function portal(search='',{installed=false,seen=false}={}){
 const {document}=parseHTML('<html><body><p class="installGuideRow"><a class="installGuideLink">Install</a></p><div id="view-current"></div></body></html>');
 const storage=new Map();
 if(seen)storage.set('vecta.portal.install-guide.seen.v1','yes');
 const window={matchMedia:()=>({matches:installed}),addEventListener(){}};
 window.top=window;
 const navigator={userAgent:'iPhone',standalone:false};
 const location=new URL('https://www.vectamotors.co.uk/app/home'+search+fragment);
 const localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)};
 vm.runInNewContext(script,{window,navigator,document,location,localStorage,URL,URLSearchParams});
 return {document,storage};
}

test('browser-first signed link skips install on a fresh or returning browser without changing the first-visit preference',()=>{
 for(const seen of [false,true]){
  const {document,storage}=portal('?browser=1',{seen});
  assert.equal(document.getElementById('receiptInstallGuide'),null);
  assert.equal(storage.has('vecta.portal.install-guide.seen.v1'),seen);
  assert.equal(document.querySelector('.installGuideLink').href,'https://www.vectamotors.co.uk/app/home?setup=1'+fragment);
 }
});

test('intentional setup remains accessible and both continue links return to the same signed browser booking',()=>{
 const {document}=portal('?setup=1',{seen:true});
 const guide=document.getElementById('receiptInstallGuide');
 assert.ok(guide);
 for(const a of guide.querySelectorAll('.guidePortalButton')){
  assert.equal(a.href,'https://www.vectamotors.co.uk/app/home?browser=1'+fragment);
  assert.match(a.textContent,/Continue in browser.*no app needed/);
 }
 assert.equal(guide.querySelectorAll('.guidePortalButton').length,2);
});

test('ordinary first visit still offers installation and installed app never does',()=>{
 assert.ok(portal().document.getElementById('receiptInstallGuide'));
 assert.equal(portal('',{seen:true}).document.getElementById('receiptInstallGuide'),null);
 assert.equal(portal('?setup=1',{installed:true}).document.getElementById('receiptInstallGuide'),null);
});
