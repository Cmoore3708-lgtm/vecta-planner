import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function worker(){
  const stores=new Map(),listeners={};
  const key=r=>new URL(typeof r==='string'?r:r.url,'https://workshop.test').href;
  const caches={
    async open(name){
      if(!stores.has(name)) stores.set(name,new Map());
      const data=stores.get(name);
      return {async put(r,s){data.set(key(r),s.clone())},async match(r){return data.get(key(r))?.clone()},async delete(r){return data.delete(key(r))},async keys(){return [...data.keys()].map(url=>new Request(url))}};
    },
    async keys(){return [...stores.keys()]},
    async delete(name){return stores.delete(name)},
    async match(r){for(const data of stores.values())if(data.has(key(r)))return data.get(key(r)).clone()}
  };
  const context={caches,URL,Request,Response,Set,Date,Promise,console,
    fetch:async()=>new Response('asset'),
    self:{location:{origin:'https://workshop.test'},navigator:{onLine:true},addEventListener:(type,fn)=>listeners[type]=fn,
      skipWaiting:async()=>{},clients:{claim:async()=>{},matchAll:async()=>[]}}};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(new URL('../../public/service-worker.js',import.meta.url),'utf8'),context);
  return {context,listeners,caches,stores,run:source=>vm.runInContext(source,context)};
}
const shell=()=>new Response('<script src="/assets/planner.js"></script><h1>Planner</h1>',{headers:{'X-Vecta-Manager-Authenticated':'1'}});

test('authenticated planner survives worker activation and cold offline reopen',async()=>{
  const w=worker();w.context.shell=shell();
  await w.run('cacheShell(shell)');
  let activation;w.listeners.activate({waitUntil:p=>activation=p});await activation;
  w.context.self.navigator.onLine=false;
  w.context.fetch=async()=>{throw Error('airplane mode')};
  const response=await w.run("handleMainNavigation(new Request('https://workshop.test/?date=2026-10-01'))");
  assert.match(await response.text(),/Planner/);
  assert.ok(await w.caches.match('https://workshop.test/assets/planner.js'));
  assert.ok(await w.caches.match('https://workshop.test/supabase.min.js?v=20260901-refresh2'));
});

test('public page or legacy shell cannot authorise offline Main',async()=>{
  const w=worker();w.context.shell=new Response('<h1>Booking</h1>');
  await w.run('cacheShell(shell)');
  const old=await w.caches.open('vecta-workshop-pro-shell-old');await old.put('/index.html',new Response('old planner'));
  w.context.fetch=async()=>{throw Error('offline')};
  assert.equal((await w.run("handleMainNavigation(new Request('https://workshop.test/'))")).type,'error');
});

test('denied manager authentication revokes cached access; server outage preserves it',async()=>{
  const w=worker();w.context.shell=shell();await w.run('cacheShell(shell)');
  w.context.fetch=async()=>new Response('outage',{status:503});
  assert.match(await (await w.run("handleMainNavigation(new Request('https://workshop.test/'))")).text(),/Planner/);
  w.context.fetch=async()=>new Response('sign in',{status:401});
  assert.equal((await w.run("handleMainNavigation(new Request('https://workshop.test/'))")).status,401);
  w.context.fetch=async()=>{throw Error('offline')};
  assert.equal((await w.run("handleMainNavigation(new Request('https://workshop.test/'))")).type,'error');
});

test('a failed dependency download never replaces a usable offline planner',async()=>{
  const w=worker();w.context.shell=shell();await w.run('cacheShell(shell)');
  w.context.fetch=async()=>new Response('missing',{status:404});
  w.context.shell=new Response('new planner',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
  await assert.rejects(w.run('cacheShell(shell)'));
  assert.match(await (await w.run('cachedMain()')).text(),/Planner/);
});

test('mutable planner helpers refresh online and keep their updated offline copy',async()=>{
 const w=worker(),req=new Request('https://workshop.test/js/vecta-planner-rules.js');
 const cache=await w.caches.open('vecta-workshop-pro-manager-shell-v1');await cache.put(req,new Response('old Other rules'));
 w.context.fetch=async()=>new Response('new Chris rules');let result;
 w.listeners.fetch({request:req,respondWith:p=>result=p});assert.equal(await (await result).text(),'new Chris rules');
 w.context.fetch=async()=>{throw Error('offline')};
 w.listeners.fetch({request:req,respondWith:p=>result=p});assert.equal(await (await result).text(),'new Chris rules');
});

const versionShell=n=>new Response(`<script src="/assets/vecta-inline-10-${String(n).padStart(10,'0')}.js"></script>Planner ${n}`,{headers:{'X-Vecta-Manager-Authenticated':'1'}});
const versionAsset=n=>'/assets/vecta-inline-10-'+String(n).padStart(10,'0')+'.js';
test('upgrade prunes obsolete generated chunks while preserving current, previous and offline data',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1'),data=await w.caches.open('vecta-workshop-pro-data-last-known-v1'),generic=await w.caches.open('vecta-workshop-pro-shell-v58-contractor-startup');
 await data.put('https://example.supabase.co/rest/v1/jobs',new Response('[{"id":"offline-job"}]'));
 await manager.put('/assets/manual-artwork.svg',new Response('artwork'));
 // Upgrade from an existing worker with no generation metadata.
 await manager.put('/index.html',versionShell(1));await manager.put(versionAsset(1),new Response('one'));
 for(const n of [2,2,3]){w.context.shell=versionShell(n);await w.run('cacheShell(shell)');}
 await generic.put(versionAsset(1),new Response('duplicate old chunk'));w.context.shell=versionShell(3);await w.run('cacheShell(shell)');
 assert.equal(await manager.match(versionAsset(1)),undefined);assert.equal(await generic.match(versionAsset(1)),undefined);
 for(const n of [2,3])assert.ok(await manager.match(versionAsset(n)));
 assert.ok(await manager.match('/assets/manual-artwork.svg'));
 assert.match(await (await data.match('https://example.supabase.co/rest/v1/jobs')).text(),/offline-job/);
 w.context.self.navigator.onLine=false;w.context.fetch=async()=>{throw Error('offline')};
 assert.match(await (await w.run("handleMainNavigation(new Request('https://workshop.test/'))")).text(),/Planner 3/);
});
test('failed upgrade preserves previous shell and generation assets, and a later upgrade can retry',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1');
 w.context.shell=versionShell(1);await w.run('cacheShell(shell)');
 w.context.shell=versionShell(2);w.context.fetch=async()=>new Response('unavailable',{status:503});
 await assert.rejects(w.run('cacheShell(shell)'));
 assert.match(await (await manager.match('/index.html')).text(),/Planner 1/);assert.ok(await manager.match(versionAsset(1)));
 w.context.fetch=async()=>new Response('asset');await w.run('cacheShell(shell)');
 assert.match(await (await manager.match('/index.html')).text(),/Planner 2/);assert.ok(await manager.match(versionAsset(1)));
});

test('fresh navigation returns before slow offline asset downloads finish; replacement stays atomic',async()=>{
 const w=worker();w.context.shell=versionShell(1);await w.run('cacheShell(shell)');
 let release;const slow=new Promise(resolve=>release=resolve),background=[];
 w.context.fetch=async req=>String(req.url||req).endsWith('/')?versionShell(2):(await slow,new Response('asset'));
 const request=new Request('https://workshop.test/');let response;
 w.listeners.fetch({request:{url:request.url,method:'GET',mode:'navigate'},respondWith:p=>response=p,waitUntil:p=>background.push(p)});
 assert.match(await (await response).text(),/Planner 2/);
 assert.match(await (await w.run('cachedMain()')).text(),/Planner 1/);
 release();await Promise.all(background);assert.match(await (await w.run('cachedMain()')).text(),/Planner 2/);
});
test('background caching includes optional tools without executing them and cannot restore revoked access',async()=>{
 const w=worker();w.context.shell=new Response('<link rel="vecta-offline-script" href="/assets/haynes-service-sheet-0000000001.js">Planner',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
 await w.run('cacheShell(shell)');assert.ok(await w.caches.match('https://workshop.test/assets/haynes-service-sheet-0000000001.js'));
 let release;const slow=new Promise(resolve=>release=resolve);w.context.fetch=async()=>{await slow;return new Response('asset');};w.context.shell=versionShell(2);
 const task=w.run('cacheShell(shell)');await new Promise(resolve=>setImmediate(resolve));await w.run('clearCachedMain()');release();await task;
 assert.equal(await w.run('cachedMain()'),null);
});

test('paid-invoice helper upgrades with the planner and preserves last-known data',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1'),data=await w.caches.open('vecta-workshop-pro-data-last-known-v1');
 const old='/js/vecta-invoice-save.js?v=20261216-invoice-completion';
 const revised=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8').match(/src="(\/js\/vecta-invoice-save\.js\?[^"]+)"/)[1];
 assert.notEqual(revised,old);
 assert.ok(w.run('CORE').includes(revised));
 const page=asset=>new Response('<script src="'+asset+'"></script>',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
 await manager.put('/index.html',page(old));await manager.put(old,new Response('previous helper'));
 const offlineJobs='https://example.supabase.co/rest/v1/jobs';
 await data.put(offlineJobs,new Response('last-known jobs'));
 w.context.shell=page(revised);
 w.context.fetch=async req=>req.url.endsWith(revised)?new Response('missing',{status:503}):new Response('asset');
 await assert.rejects(w.run('cacheShell(shell)'));
 assert.ok((await (await w.run('cachedMain()')).text()).includes(old));
 w.context.fetch=async req=>new Response(req.url.endsWith(revised)?'new payment guard':'asset');
 await w.run('cacheShell(shell)');
 w.context.self.navigator.onLine=false;w.context.fetch=async()=>{throw Error('offline')};
 const cached=await w.run("handleMainNavigation(new Request('https://workshop.test/'))");
 assert.ok((await cached.text()).includes(revised));
 assert.equal(await (await manager.match(revised)).text(),'new payment guard');
 assert.equal(await (await manager.match(old)).text(),'previous helper');
 assert.equal(await (await data.match(offlineJobs)).text(),'last-known jobs');
});

test('planner invoice labels stay available after a versioned board upgrade and offline reopen',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1');
 const old='/js/vecta-visit-board.js';
 const revised=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8').match(/src="(\/js\/vecta-visit-board\.js\?[^"]+)"/)[1];
 const page=asset=>new Response('<script src="'+asset+'" defer></script>',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
 await manager.put('/index.html',page(old));await manager.put(old,new Response('previous board'));
 w.context.shell=page(revised);
 w.context.fetch=async req=>req.url.endsWith(revised)?new Response('unavailable',{status:503}):new Response('asset');
 await assert.rejects(w.run('cacheShell(shell)'));
 assert.ok((await (await w.run('cachedMain()')).text()).includes(old+'"'));
 w.context.fetch=async req=>new Response(req.url.endsWith(revised)?'current board':'asset');
 await w.run('cacheShell(shell)');
 w.context.self.navigator.onLine=false;w.context.fetch=async()=>{throw Error('offline')};
 const cached=await w.run("handleMainNavigation(new Request('https://workshop.test/'))");
 assert.ok((await cached.text()).includes(revised));
 assert.equal(await (await manager.match(revised)).text(),'current board');
 assert.equal(await (await manager.match(old)).text(),'previous board');
});

test('the new service-sheet validator replaces the old cached one on reopen',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1');
 const old='/js/vecta-ev-service.js?v=20261216-paid-completion';
 const revised=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8').match(/src="(\/js\/vecta-ev-service\.js\?[^"]+)"/)[1];
 assert.notEqual(old,revised);
 const page=url=>new Response('<script src="'+url+'"></script>',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
 await manager.put('/index.html',page(old));await manager.put(old,new Response('previous validator'));
 w.context.shell=page(revised);
 w.context.fetch=async req=>req.url.endsWith(revised)?new Response('unavailable',{status:503}):new Response('asset');
 await assert.rejects(w.run('cacheShell(shell)'));
 assert.ok((await (await w.run('cachedMain()')).text()).includes(old));
 w.context.fetch=async req=>new Response(req.url.endsWith(revised)?'new validator':'asset');
 await w.run('cacheShell(shell)');
 w.context.self.navigator.onLine=false;w.context.fetch=async()=>{throw Error('offline')};
 const response=await w.run("handleMainNavigation(new Request('https://workshop.test/'))");
 assert.ok((await response.text()).includes(revised));
 assert.equal(await (await manager.match(revised)).text(),'new validator');
 assert.equal(await (await manager.match(old)).text(),'previous validator');
});


test('a reload picks up the new WhatsApp wording helper without discarding the previous offline shell',async()=>{
 const w=worker(),manager=await w.caches.open('vecta-workshop-pro-manager-shell-v1');
 const old='/js/vecta-visit-rules.js?v=20261210-invoice-collection';
 const revised=fs.readFileSync(new URL('../../index.html',import.meta.url),'utf8').match(/src="(\/js\/vecta-visit-rules\.js\?[^"]+)"/)[1];
 assert.notEqual(old,revised);
 const page=url=>new Response('<script src="'+url+'"></script>',{headers:{'X-Vecta-Manager-Authenticated':'1'}});
 await manager.put('/index.html',page(old));await manager.put(old,new Response('previous helper'));
 w.context.shell=page(revised);
 w.context.fetch=async req=>req.url.endsWith(revised)?new Response('unavailable',{status:503}):new Response('asset');
 await assert.rejects(w.run('cacheShell(shell)'));
 assert.ok((await (await w.run('cachedMain()')).text()).includes(old));
 w.context.fetch=async req=>new Response(req.url.endsWith(revised)?'updated wording helper':'asset');
 await w.run('cacheShell(shell)');
 w.context.self.navigator.onLine=false;w.context.fetch=async()=>{throw Error('offline')};
 const response=await w.run("handleMainNavigation(new Request('https://workshop.test/'))");
 assert.ok((await response.text()).includes(revised));
 assert.equal(await (await manager.match(revised)).text(),'updated wording helper');
});
