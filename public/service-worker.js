const CACHE='vecta-workshop-pro-shell-v58-contractor-startup';
const APP_VERSION='v374-contractor-startup';
const DATA_CACHE='vecta-workshop-pro-data-last-known-v1';
const HEALTH_CACHE='vecta-workshop-pro-cloud-health-v1';
const MAIN_CACHE='vecta-workshop-pro-manager-shell-v1';
const CORE=[
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icons/vecta-192.png',
  '/icons/vecta-512.png',
  '/js/vecta-job-rules.js',
  '/js/vecta-workshop-access.js',
  '/js/vecta-cloud-reads.js',
  '/js/vecta-invoice-save.js?v=20261216-invoice-completion',
  '/js/vecta-invoice-rules.js',
  '/js/vecta-planner-rules.js',
  '/js/vecta-finance-rules.js',
  '/js/vecta-fleet-rules.js?v=due-counts-2',
  '/js/vecta-fleet-concurrency.js',
  '/js/vecta-booking-rules.js',
  '/js/vecta-offline-sync-rules.js'
];

function isSupabaseRestRequest(url){
  return /\.supabase\.co$/i.test(url.hostname) && url.pathname.startsWith('/rest/v1/');
}

function isJobsHealthProbe(url){
  return isSupabaseRestRequest(url)
    && url.pathname.endsWith('/rest/v1/jobs')
    && url.searchParams.get('select')==='id'
    && url.searchParams.get('limit')==='1';
}

async function writeHealthState(ok){
  try{
    const cache=await caches.open(HEALTH_CACHE);
    const state={ok:!!ok,at:Date.now()};
    await cache.put('/__vecta_cloud_health_state__',new Response(JSON.stringify(state),{
      headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
    }));
  }catch(_e){}
}

async function recordCloudSuccess(){await writeHealthState(true);}

async function handleJobsHealthProbe(req){
  try{
    const fresh=await fetch(req,{cache:'no-store'});
    if(fresh.ok)await recordCloudSuccess();else await writeHealthState(false);
    return fresh;
  }catch(_e){await writeHealthState(false);return Response.error();}
}
function staleResponse(response){
  if(!response)return Response.error();
  const headers=new Headers(response.headers);
  headers.set('X-Vecta-Data-State','stale');
  headers.set('X-Vecta-Cached-At',headers.get('X-Vecta-Cached-At')||headers.get('date')||'unknown');
  headers.set('Cache-Control','no-store');
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
async function fetchSupabaseWithLastKnownFallback(req){
  const cache=await caches.open(DATA_CACHE);
  const freshRequired=req.headers.get('X-Vecta-Require-Fresh')==='1';
  try{
    const fresh=await fetch(req,{cache:'no-store'});
    const contentType=String(fresh.headers.get('content-type')||'').toLowerCase();
    if(fresh.ok && contentType.includes('json')){
      const headers=new Headers(fresh.headers);headers.set('X-Vecta-Cached-At',new Date().toISOString());
      await cache.put(req,new Response(await fresh.clone().arrayBuffer(),{status:fresh.status,statusText:fresh.statusText,headers}));
      await recordCloudSuccess();return fresh;
    }
    if(fresh.status===429||fresh.status>=500){
      await writeHealthState(false);
      if(!freshRequired){const cached=await cache.match(req);if(cached)return staleResponse(cached);}
    }
    return fresh;
  }catch(_e){await writeHealthState(false);return freshRequired?Response.error():staleResponse(await cache.match(req));}
}

function isMainNavigation(url){
  return url.pathname==='/' || url.pathname==='/index.html';
}

const MANAGER_GENERATIONS='/__vecta_manager_asset_generations__';
let managerShellWrite=Promise.resolve();
let managerCacheEpoch=0;
function managerAssets(html){
  const assets=new Set(['/supabase.min.js?v=20260901-refresh2', ...CORE.filter(path=>path!=='/' && path!=='/index.html')].map(path=>new URL(path,self.location.origin).href));
  for(const match of html.matchAll(/<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["']/gi)){
    const url=new URL(match[1],self.location.origin);
    if(url.origin===self.location.origin && /\.(?:js|css)(?:\?|$)/.test(url.href))assets.add(url.href);
  }
  return [...assets].sort();
}
async function pruneManagerAssets(cache,current,previous){
  let generations=[];
  const saved=await cache.match(MANAGER_GENERATIONS);
  if(saved){try{const value=await saved.json();if(Array.isArray(value)&&value.every(group=>Array.isArray(group)&&group.every(url=>typeof url==='string')))generations=value;}catch(_e){}}
  if(!generations.length&&previous?.headers.get('X-Vecta-Manager-Authenticated')==='1')generations=[managerAssets(await previous.text())];
  generations=[current,...generations.filter(group=>JSON.stringify(group)!==JSON.stringify(current))].slice(0,2);
  const keep=new Set(generations.flat());
  await cache.put(MANAGER_GENERATIONS,new Response(JSON.stringify(generations),{headers:{'Content-Type':'application/json'}}));
  // Prune only generated Workshop chunks, after a complete authorised shell has
  // been saved. Keep the previous generation for already-open clients. Never
  // trim last-known database responses, queued edits, artwork or other apps.
  for(const name of [MAIN_CACHE,CACHE]){
    const store=await caches.open(name);
    for(const request of await store.keys()){
      const url=new URL(request.url);
      if(url.origin===self.location.origin&&/^\/assets\/(?:vecta-inline(?:-mechanic)?-\d+|haynes-job-tools|haynes-service-sheet|vecta-vehicle-image|vecta-fleet-images|vecta-monthly-pool|vecta-optional-tools|vecta-repair-quote|vecta-monthly-tracker|vecta-paperwork-cache|vecta-paperwork-recovery)-[a-f0-9]{10}\.(?:js|css)$/.test(url.pathname)&&!keep.has(url.href))await store.delete(request);
    }
  }
}
async function cacheShell(response){
  const epoch=managerCacheEpoch;
  const task=managerShellWrite.catch(()=>{}).then(()=>writeManagerShell(response,epoch));
  managerShellWrite=task;
  return task;
}
async function writeManagerShell(response,epoch){
  if(!response || !response.ok || response.headers.get('X-Vecta-Manager-Authenticated')!=='1') return response;
  const cache=await caches.open(MAIN_CACHE);
  const previous=await cache.match('/index.html');
  // Save dependencies before the HTML so a newly installed worker can cold-start.
  const html=await response.clone().text();
  const assets=managerAssets(html);
  await Promise.all(assets.map(async path=>{
    const request=new Request(new URL(path,self.location.origin),{credentials:'include'});
    const asset=await fetch(request,{cache:'no-store'});
    if(!asset.ok) throw new Error('Offline dependency unavailable');
    await cache.put(request,asset);
  }));
  if(epoch!==managerCacheEpoch)return response;
  await cache.put('/index.html',response.clone());
  // A quota or metadata failure must not discard the newly usable offline shell.
  try{await pruneManagerAssets(cache,assets,previous)}catch(_e){}
  return response;
}

async function cachedMain(){
  const cache=await caches.open(MAIN_CACHE);
  const response=await cache.match('/index.html');
  return response?.headers.get('X-Vecta-Manager-Authenticated')==='1' ? response : null;
}

async function clearCachedMain(){
  managerCacheEpoch++;
  await caches.delete(MAIN_CACHE);
  const cache=await caches.open(CACHE);
  await Promise.all([cache.delete('/'),cache.delete('/index.html')]);
}

async function handleMainNavigation(req,event){
  if(self.navigator?.onLine===false){
    const cached=await cachedMain();
    if(cached) return cached;
  }
  try{
    const fresh=await fetch(req,{cache:'no-store'});
    if(fresh?.ok){
      const stored=cacheShell(fresh.clone()).catch(()=>{});
      // Serve the fresh page immediately. Keep the worker alive to finish its
      // atomic offline replacement, retaining the previous shell on failure.
      if(event?.waitUntil)event.waitUntil(stored);else await stored;
      return fresh;
    }
    if(fresh && (fresh.status===401 || fresh.status===403)){
      await clearCachedMain();
      return fresh;
    }
    return (await cachedMain()) || fresh;
  }catch(_e){
    return (await cachedMain()) || Response.error();
  }
}

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    await Promise.allSettled(CORE.map(async url=>{
      try{
        const response=await fetch(url,{cache:'reload'});
        if(response && response.ok){
          if(url==='/' || url==='/index.html'){
            await cacheShell(response);
          }else{
            await cache.put(url,response.clone());
          }
        }
      }catch(_e){}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    await Promise.all(keys.filter(k=>
      k!==CACHE && (
        k.startsWith('vecta-workshop-pro-offline-') ||
        k.startsWith('vecta-workshop-pro-shell-')
      )
    ).map(k=>caches.delete(k)));
    // The dedicated manager cache contains only server-authorised shells.
    // Legacy public shells are discarded above; authorised copies survive updates.
    await self.clients.claim();
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of windows)client.postMessage({type:'VECTA_APP_UPDATE_READY',version:APP_VERSION});
  })());
});

self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET') return;
  const url=new URL(req.url);

  if(isJobsHealthProbe(url)){
    event.respondWith(handleJobsHealthProbe(req));
    return;
  }

  if(isSupabaseRestRequest(url)){
    event.respondWith(fetchSupabaseWithLastKnownFallback(req));
    return;
  }

  if(url.origin===self.location.origin){
    if(url.pathname.startsWith('/api/')) return;

    if(req.mode==='navigate'){
      if(isMainNavigation(url)) event.respondWith(handleMainNavigation(req,event));
      // Public booking and approval pages never populate or read Main's cache.
      return;
    }


    // Mutable helper URLs must refresh online; hashed build assets remain cache-first.
    if(url.pathname.startsWith('/js/')){
      event.respondWith((async()=>{
        try{const fresh=await fetch(req,{cache:'no-store'});if(fresh&&fresh.ok){const cache=await caches.open(MAIN_CACHE);await cache.put(req,fresh.clone());return fresh}}
        catch(_e){}
        return (await caches.match(req)) || Response.error();
      })());
      return;
    }
    event.respondWith((async()=>{
      const cached=await caches.match(req);
      if(cached) return cached;
      try{
        const fresh=await fetch(req,{cache:'no-store'});
        if(fresh && fresh.ok){
          const cache=await caches.open(CACHE);
          await cache.put(req,fresh.clone());
        }
        return fresh;
      }catch(_e){
        return cached || Response.error();
      }
    })());
    return;
  }

  if(url.hostname==='cdn.jsdelivr.net'){
    event.respondWith((async()=>{
      const cached=await caches.match(req);
      if(cached) return cached;
      try{
        const fresh=await fetch(req,{cache:'no-store'});
        if(fresh && fresh.ok){
          const cache=await caches.open(CACHE);
          await cache.put(req,fresh.clone());
        }
        return fresh;
      }catch(_e){
        return cached || Response.error();
      }
    })());
  }
});

self.addEventListener('push',event=>{
  event.waitUntil((async()=>{
    let data={};
    try{data=event.data?event.data.json():{}}catch(_e){data={body:event.data?event.data.text():''}}
    const count=Math.max(0,Number(data.count)||0);
    await self.registration.showNotification(data.title||'New VECTA website booking',{
      body:data.body||'A new customer booking is waiting for review.',
      icon:'/icons/vecta-192.png',badge:'/icons/vecta-192.png',
      tag:data.tag||'vecta-website-bookings',renotify:true,
      data:{url:data.url||'/?view=websiteRequests',count,portal:!!data.portal}
    });
    try{
      if(!data.portal&&!data.taskReminder&&self.navigator&&typeof self.navigator.setAppBadge==='function'){
        if(count)await self.navigator.setAppBadge(count);
        else if(typeof self.navigator.clearAppBadge==='function')await self.navigator.clearAppBadge();
      }
    }catch(_e){}
    if(data.portal){const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const client of windows)client.postMessage({type:'vecta-portal-notification'});}

  })());
});

self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const targetUrl=new URL((event.notification.data&&event.notification.data.url)||'/?view=websiteRequests',self.location.origin);
    if(targetUrl.origin===self.location.origin&&targetUrl.searchParams.get('view')==='websiteRequests')targetUrl.searchParams.set('bookingAlert','1');
    const target=targetUrl.href;
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for(const client of windows){
      if(event.notification.data?.portal&&'focus' in client){client.postMessage({type:'vecta-portal-notification',eventId:new URL(target).searchParams.get('portal_event')});return client.focus();}
      if('focus' in client){try{await client.navigate(target)}catch(_e){};return client.focus()}
    }
    return self.clients.openWindow?self.clients.openWindow(target):undefined;
  })());
});
