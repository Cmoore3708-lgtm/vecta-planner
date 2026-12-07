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

test('older signed bookings and approval links skip the guide on both hosts without changing public or embedded tracking',()=>{
 const signature='r'.repeat(43);
 const job='12345678-1234-4234-8234-123456789012';
 for(const path of ['public/track.html','website/track.html']){
  const html=fs.readFileSync(path,'utf8');
  const redirect=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([,source])=>source.includes("location.replace(target.pathname"))?.[1];
  assert.ok(redirect,path);
  function navigate(route,{embedded=false}={}){
   const window={};window.top=embedded?{}:window;
   const location=new URL('https://www.vectamotors.co.uk'+route);
   let replacement;
   location.replace=next=>{replacement=new URL(next,location.origin);};
   vm.runInNewContext(redirect,{window,location,URL});
   return replacement;
  }
  for(const token of [job+'.'+signature,'request.'+job+'.'+signature,'approval.'+job+'.'+job]){
   const hash='#'+token;
   for(const path of ['/track','/app/booking']){
    const next=navigate(path+'?approval=review'+hash);
    assert.equal(next.pathname,'/app/home');
    assert.equal(next.hash,hash);
    assert.equal(next.searchParams.get('approval'),'review');
    assert.equal(next.searchParams.get('browser'),'1');
    assert.equal(portal(next.search).document.getElementById('receiptInstallGuide'),null);
    assert.equal(navigate(path+'?setup=1'+hash).search,'?setup=1');
    assert.ok(portal(navigate(path+'?setup=1'+hash).search).document.getElementById('receiptInstallGuide'));
    assert.equal(navigate(path+'?browser=1'+hash).search,'?browser=1');
    assert.equal(navigate(path+hash,{embedded:true}),undefined);
   }
  }
  assert.equal(navigate('/track'),undefined);
  assert.equal(navigate('/track#not-a-signed-link').search,'');
  assert.equal(navigate('/app/booking').href,'https://www.vectamotors.co.uk/app/home');
 }
});
