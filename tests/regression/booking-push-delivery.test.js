import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import webpush from 'web-push';
import {sendBookingBadges} from '../../api/_push.js';
import pushTest from '../../api/push-test.js';

// Both network boundaries are replaced before invoking application code. No
// production credentials, database, push service or device are used here.
const databaseOrigin='https://push-regression.invalid';
const workshopOrigin='https://workshop-regression.invalid';
const credentials={user:'push-test-manager',password:'synthetic-test-password'};
const mechanicCredentials={user:'push-test-mechanic',password:'synthetic-mechanic-password'};
const authorization='Basic '+Buffer.from(credentials.user+':'+credentials.password).toString('base64');
function subscription(id,audience='manager'){
  const endpoint='https://push-service.invalid/'+id+'?token=synthetic&device='+id;
  return {endpoint,audience,subscription:{endpoint,keys:{p256dh:'synthetic-public-key',auth:'synthetic-auth'}}};
}
function setup(t){
  const env={VERCEL_ENV:'production',VERCEL_PROJECT_NAME:'push-regression',VERCEL_PROJECT_PRODUCTION_URL:'push-regression.invalid',
    VITE_SUPABASE_URL:databaseOrigin,SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key',VAPID_SECRET:'synthetic-vapid-secret',
    VECTA_MAIN_USER:credentials.user,VECTA_MAIN_PASSWORD:credentials.password,
    VECTA_MECHANIC_USER:mechanicCredentials.user,VECTA_MECHANIC_PASSWORD:mechanicCredentials.password};
  const previous=Object.fromEntries(Object.keys(env).map(key=>[key,process.env[key]]));
  Object.assign(process.env,env);
  t.after(()=>{for(const [key,value]of Object.entries(previous))if(value===undefined)delete process.env[key];else process.env[key]=value;});
  const state={subscriptions:[subscription('iphone'),subscription('desktop'),subscription('mechanic','mechanic')],pendingCount:1,
    calls:[],sent:[],info:[],warnings:[],pushFailures:new Map(),readFailure:false};
  t.mock.method(console,'info',(...args)=>state.info.push(args));
  t.mock.method(console,'warn',(...args)=>state.warnings.push(args));
  t.mock.method(console,'error',()=>{});
  t.mock.method(webpush,'sendNotification',async(sub,payload,options)=>{
    state.sent.push({subscription:sub,payload:JSON.parse(payload),options});
    const statusCode=state.pushFailures.get(sub.endpoint);
    if(statusCode)throw Object.assign(Error('Synthetic push failure'),{statusCode});
    return {statusCode:201};
  });
  t.mock.method(globalThis,'fetch',async(input,options={})=>{
    const url=new URL(input),method=options.method||'GET';
    assert.equal(url.origin,databaseOrigin,'an unexpected network destination must never be contacted');
    state.calls.push({url,method});
    if(state.readFailure)return new Response('Synthetic database failure',{status:503});
    let rows;
    if(url.pathname==='/rest/v1/workshop_push_subscriptions'){
      const endpoint=url.searchParams.get('endpoint');
      if(method==='DELETE'){
        assert.ok(endpoint?.startsWith('eq.'));
        state.subscriptions=state.subscriptions.filter(row=>row.endpoint!==endpoint.slice(3));
        rows=[];
      }else{
        assert.equal(method,'GET');
        rows=state.subscriptions;
        if(endpoint)rows=rows.filter(row=>row.endpoint===endpoint.slice(3));
        const audience=url.searchParams.get('audience');
        if(audience)rows=rows.filter(row=>row.audience===audience.slice(3));
      }
    }else if(url.pathname==='/rest/v1/website_booking_requests'){
      assert.equal(method,'GET','notification delivery must not create or update bookings');
      rows=Array.from({length:state.pendingCount},(_,i)=>({id:'synthetic-booking-'+i}));
    }else{
      assert.fail('Unexpected database operation: '+url.pathname);
    }
    return new Response(JSON.stringify(rows),{status:200,headers:{'Content-Type':'application/json'}});
  });
  state.request=async(overrides={})=>{
    const req={method:'POST',body:{endpoint:state.subscriptions[0]?.endpoint},...overrides,
      headers:{host:new URL(workshopOrigin).host,origin:workshopOrigin,authorization,...overrides.headers}};
    const res={headers:{},setHeader(key,value){this.headers[key]=value;},status(code){this.code=code;return this;},json(data){this.data=data;return this;}};
    await pushTest(req,res);
    return res;
  };
  return state;
}

function assertBookingPayload(payload,count){
  assert.equal(payload.web_push,8030);
  assert.equal(payload.count,count);
  assert.equal(payload.app_badge,count);
  assert.equal(payload.notification.app_badge,count);
  assert.equal(payload.notification.title,payload.title);
  assert.equal(payload.notification.body,payload.body);
  assert.equal(payload.url,'/?view=websiteRequests');
  assert.equal(payload.notification.navigate,'https://vecta-planner.vercel.app/?view=websiteRequests');
  assert.equal(payload.notification.silent,false);
  assert.notEqual(payload.mutable,true,'delivery must not depend on worker refinement');
  assert.notEqual(payload.notification.mutable,true);
  assert.ok(payload.title.length>0);
  assert.ok(payload.body.length>0);
}
function deliveryFields(payload){
  const copy=structuredClone(payload);
  for(const key of ['title','body','tag']){delete copy[key];delete copy.notification?.[key];}
  return copy;
}

test('device test matches actual booking payload and high-priority transport while targeting one saved phone',async t=>{
  const h=setup(t),phone=h.subscriptions[0];
  await sendBookingBadges();
  const actual=h.sent[0];
  assert.equal(h.sent.length,2,'real bookings reach managers, not the mechanic subscription');
  h.sent.length=0;h.calls.length=0;
  const result=await h.request({body:{endpoint:phone.endpoint,audience:'mechanic',count:99,title:'Untrusted request title',url:'https://attacker.invalid'}});
  assert.equal(result.code,200);assert.equal(result.data.ok,true);
  assert.equal(result.headers['Cache-Control'],'no-store');
  assert.equal(h.sent.length,1,'the test must not broadcast to other saved devices');
  const device=h.sent[0];
  assert.deepEqual(device.subscription,phone.subscription);
  assertBookingPayload(device.payload,1);
  assert.deepEqual(deliveryFields(device.payload),deliveryFields(actual.payload));
  assert.deepEqual(device.options,actual.options);
  assert.equal(device.options.urgency,'high');assert.equal(device.options.timeout,5000);
  assert.match(device.payload.title,/test/i);assert.match(device.payload.body,/no new booking/i);
  assert.doesNotMatch(device.payload.title,/are working|delivered/i);
  assert.equal(device.payload.tag,'vecta-push-test');assert.equal(device.payload.notification.tag,'vecta-push-test');
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');
  assert.equal(h.calls[0].url.searchParams.get('endpoint'),'eq.'+phone.endpoint);
  assert.equal(h.calls[0].url.searchParams.get('select'),'subscription,audience');
  assert.equal(h.calls[0].url.searchParams.get('limit'),'1');
  assert.doesNotMatch(JSON.stringify(device.payload),/synthetic|Untrusted|attacker/);
});

test('real booking payload preserves zero, single and multiple unread counts in both delivery formats',async t=>{
  const h=setup(t);
  for(const count of [0,1,4]){
    h.pendingCount=count;h.sent.length=0;h.calls.length=0;
    await sendBookingBadges();
    assert.equal(h.sent.length,2);
    for(const {payload,options}of h.sent){
      assertBookingPayload(payload,count);
      assert.equal(payload.title,'New VECTA website booking');
      assert.equal(payload.body,'A new customer booking is waiting for review.');
      assert.equal(options.urgency,'high');assert.equal(options.timeout,5000);
      assert.equal(payload.tag,undefined,'test tag must not leak into real alerts');
    }
    const subscriptions=h.calls.find(call=>call.url.pathname.endsWith('/workshop_push_subscriptions'));
    assert.equal(subscriptions.url.searchParams.get('audience'),'eq.manager');
    const pending=h.calls.find(call=>call.url.pathname.endsWith('/website_booking_requests'));
    assert.equal(pending.url.searchParams.get('select'),'id');
    assert.equal(pending.url.searchParams.get('or'),'(status.is.null,status.eq.awaiting_review)');
    assert.equal(pending.url.searchParams.get('reviewed_at'),'is.null');
    assert.ok(h.calls.every(call=>call.method==='GET'));
  }
});

test('saved mechanic subscriptions keep their non-booking payload and destination even when a manager triggers the test',async t=>{
  const h=setup(t),mechanic=h.subscriptions.find(row=>row.audience==='mechanic');
  const legacyPayload={
    title:'VECTA alerts are working',body:'Background website booking notifications are now connected.',
    count:0,tag:'vecta-push-test',url:'/?view=websiteRequests'
  };
  for(const host of ['vecta-mechanic-dashboard.vercel.app','vecta-mechanic-dashboard-vectaplanner.vercel.app']){
    const headers={host,origin:'https://'+host};
    assert.equal((await h.request({headers,body:{endpoint:mechanic.endpoint}})).code,401,'manager credentials must not authorise the mechanic host');
    h.sent.length=0;h.calls.length=0;
    const result=await h.request({headers:{...headers,authorization:'Basic '+Buffer.from(mechanicCredentials.user+':'+mechanicCredentials.password).toString('base64')},body:{endpoint:mechanic.endpoint,audience:'manager'}});
    assert.equal(result.code,200);assert.equal(result.data.ok,true);
    assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].subscription,mechanic.subscription);
    assert.deepEqual(h.sent[0].payload,legacyPayload);
    assert.deepEqual(h.sent[0].options,{timeout:5000});
    assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');
    assert.equal(h.calls[0].url.searchParams.get('endpoint'),'eq.'+mechanic.endpoint);
    const w=worker(headers.origin);
    await w.dispatch('push',{data:{json:()=>h.sent[0].payload}});
    assert.deepEqual(w.badges,[0],'mechanics must not receive a synthetic unread booking badge');
    await w.dispatch('notificationclick',{notification:{...w.notes[0],close(){}}});
    assert.deepEqual(w.opened,[headers.origin+'/?view=websiteRequests&bookingAlert=1']);
  }
  h.sent.length=0;h.calls.length=0;
  const fromManager=await h.request({body:{endpoint:mechanic.endpoint,audience:'manager'}});
  assert.equal(fromManager.code,200);assert.equal(fromManager.data.ok,true);
  assert.equal(h.sent.length,1);assert.deepEqual(h.sent[0].subscription,mechanic.subscription);
  assert.deepEqual(h.sent[0].payload,legacyPayload,'saved subscription audience controls the format, not the triggering browser or request body');
  assert.deepEqual(h.sent[0].options,{timeout:5000});
  assert.equal(h.calls.length,1);assert.equal(h.calls[0].method,'GET');
});

test('device test retains POST, authentication and same-origin restrictions without any send or database access',async t=>{
  const h=setup(t);
  for(const [changes,code]of [
    [{method:'GET'},405],
    [{headers:{authorization:''}},401],
    [{headers:{authorization:'Basic '+Buffer.from('wrong:password').toString('base64')}},401],
    [{headers:{origin:'https://attacker.invalid'}},403],
    [{headers:{'sec-fetch-site':'cross-site'}},403]
  ]){
    const result=await h.request(changes);
    assert.equal(result.code,code);assert.equal(result.data.ok,undefined);
  }
  assert.equal(h.sent.length,0);assert.equal(h.calls.length,0);
});

test('device test rejects missing or insecure endpoints and unknown saved subscriptions without sending',async t=>{
  const h=setup(t);
  for(const body of [{},undefined,{endpoint:'http://push-service.invalid/phone'}]){
    assert.equal((await h.request({body})).code,400);
  }
  assert.equal(h.calls.length,0);
  assert.equal((await h.request({body:{endpoint:'https://push-service.invalid/not-saved'}})).code,404);
  assert.equal(h.calls.length,1);assert.equal(h.sent.length,0);
});

test('device test reports push rejection as failure rather than claiming success',async t=>{
  const h=setup(t);
  h.pushFailures.set(h.subscriptions[0].endpoint,503);
  const result=await h.request();
  assert.equal(result.code,500);assert.equal(result.data.ok,undefined);
  assert.match(result.data.error,/Test notification failed/);
  assert.equal(h.sent.length,1);
  assert.ok(h.calls.every(call=>call.method==='GET'));
});

test('failed subscription lookup cannot trigger a notification',async t=>{
  const h=setup(t);h.readFailure=true;
  const result=await h.request();
  assert.equal(result.code,500);assert.equal(result.data.ok,undefined);assert.equal(h.sent.length,0);
});

test('real bookings retire only expired subscriptions and retain independent successful deliveries',async t=>{
  const h=setup(t);
  h.subscriptions=[subscription('working'),subscription('gone404'),subscription('gone410'),subscription('temporary'),subscription('mechanic','mechanic')];
  for(const [id,code]of [['gone404',404],['gone410',410],['temporary',503]]){
    h.pushFailures.set(h.subscriptions.find(row=>row.endpoint.includes('/'+id+'?')).endpoint,code);
  }
  const expired=h.subscriptions.slice(1,3).map(row=>row.endpoint);
  await sendBookingBadges();
  assert.equal(h.sent.length,4);
  const deleted=h.calls.filter(call=>call.method==='DELETE').map(call=>call.url.searchParams.get('endpoint').slice(3));
  assert.deepEqual(deleted.sort(),expired.sort());
  assert.deepEqual(h.info,[['Website booking push summary',{registered:4,accepted:1}]]);
  assert.deepEqual(h.warnings,[['Website booking push failed',503]]);
  assert.equal(h.subscriptions.length,3,'working, temporary-failure and mechanic subscriptions remain');
});

function worker(origin='https://vecta-planner.vercel.app'){
  const handlers={},notes=[],badges=[],opened=[];
  const self={location:{origin},addEventListener:(name,fn)=>handlers[name]=fn,
    navigator:{setAppBadge:async count=>badges.push(count),clearAppBadge:async()=>badges.push(0)},
    registration:{showNotification:async(title,options)=>notes.push({title,...options})},
    clients:{matchAll:async()=>[],openWindow:async url=>opened.push(url)}};
  vm.runInNewContext(readFileSync('public/service-worker.js','utf8'),{self,URL});
  const dispatch=async(name,event)=>{let waiting;handlers[name]({...event,waitUntil:promise=>waiting=promise});assert.ok(waiting);await waiting;};
  return {notes,badges,opened,dispatch};
}

test('unchanged worker fallback displays device test and real booking alerts and updates badges without an open window',async t=>{
  const h=setup(t);
  await h.request();await sendBookingBadges();
  h.pendingCount=0;await sendBookingBadges();
  const payloads=[h.sent[0].payload,h.sent[1].payload,h.sent[3].payload],w=worker();
  for(const payload of payloads)await w.dispatch('push',{data:{json:()=>payload}});
  assert.deepEqual(w.badges,[1,1,0]);assert.equal(w.notes.length,3);
  for(const [index,payload]of payloads.entries()){
    const note=w.notes[index];
    assert.equal(note.title,payload.title);assert.equal(note.body,payload.body);
    assert.equal(note.data.count,payload.count);assert.equal(note.data.url,payload.url);
    assert.equal(note.tag,index===0?'vecta-push-test':'vecta-website-bookings');
    assert.equal(note.renotify,true);
  }
  let closed=false;
  await w.dispatch('notificationclick',{notification:{...w.notes[0],close(){closed=true;}}});
  assert.equal(closed,true);
  assert.deepEqual(w.opened,['https://vecta-planner.vercel.app/?view=websiteRequests&bookingAlert=1']);
});
