import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('public/js/vecta-garage-booking.js','utf8');
const profile={name:'Alex',phone:'07700900123',email:'alex@example.invalid',contact_preference:'Email'};
function fixture({embedded=false,initial={}}={}){
 const form={registration:'ZZ00AAA',customer_name:'',email:'',phone:'',contact_preference:'WhatsApp',...initial};
 const requests=[],events={},patches=[],button={hidden:false};
 const window={location:{search:embedded?'?app=1':'',origin:'https://www.vectamotors.co.uk'},document:{querySelector:()=>button},
 fetch:(url,opts)=>new Promise(resolve=>requests.push({url,opts,reply:(body,status=200)=>resolve({ok:status===200,status,json:async()=>body})})),
 addEventListener:(event,fn)=>events[event]=fn,AbortSignal};
 window.parent=embedded?{}:window;
 vm.runInNewContext(source,{window,URLSearchParams,AbortSignal});
 let active=true;
 const controller=window.VectaGarageBooking.directDetails({getForm:()=>form,isActive:()=>active,readFields:()=>form,updateFields:patch=>patches.push({...patch})});
 return {form,requests,events,patches,controller,button,window,setActive:value=>active=value};
}
test('direct cookie prefill automatically fills contact fields once and is not embedded',async()=>{
 const a=fixture(),done=a.controller.check();
 assert.equal(a.requests.length,1);assert.equal(a.requests[0].url,'/api/job-progress');
 assert.deepEqual(JSON.parse(a.requests[0].opts.body),{action:'garage-booking-details',registration:'ZZ00AAA',session:'cookie'});
 a.requests[0].reply({registration:'ZZ00AAA',profile});assert.equal(await done,true);
 assert.equal(a.form.customer_name,'Alex');assert.equal(a.form.email,profile.email);assert.equal(a.form.phone,profile.phone);assert.equal(a.form.contact_preference,'Email');assert.equal(a.button.hidden,true);
 a.controller.mount();assert.equal(a.requests.length,1);assert.equal(fixture({embedded:true}).controller,null);
});
test('plate-only guest and failed network remain manually bookable with no identity data',async()=>{
 const a=fixture(),done=a.controller.check();a.requests[0].reply({},401);assert.equal(await done,false);
 assert.equal(a.button.hidden,false);assert.equal(a.form.customer_name,'');assert.equal(a.form.phone,'');assert.equal(a.patches.length,0);
 a.controller.mount();assert.equal(a.requests.length,1);
});
test('delayed result cannot replace edited contact details, different plate or inactive booking',async()=>{
 for(const mode of ['edit','plate','inactive','wrong-reg','wrong-email']){
  const a=fixture(),done=a.controller.check('ZZ00AAA',mode==='wrong-email'?{explicit:true,expectedEmail:'different@example.invalid'}:{});
  if(mode==='edit')a.form.customer_name='Manually typed';
  if(mode==='plate'){a.controller.invalidate({clear:true});a.form.registration='ZZ00BBB';}
  if(mode==='inactive')a.setActive(false);
  a.requests[0].reply({registration:mode==='wrong-reg'?'ZZ00BBB':'ZZ00AAA',profile});await done;
  assert.equal(a.form.email,'');assert.equal(a.form.phone,'');assert.equal(a.form.customer_name,mode==='edit'?'Manually typed':'');
 }
});
test('new registration, signed-out event and bfcache invalidate only auto-filled values',async()=>{
 const a=fixture(),done=a.controller.check();a.requests[0].reply({registration:'ZZ00AAA',profile});await done;
 a.form.customer_name='Edited';
 a.events.storage({key:'vecta.garage.session.v1'});
 assert.equal(a.form.email,'');assert.equal(a.form.phone,'');assert.equal(a.form.customer_name,'Edited');assert.equal(a.window.VectaGarageBooking.prefilled,false);
 a.form.registration='ZZ00BBB';const next=a.controller.check();a.requests[1].reply({registration:'ZZ00BBB',profile});await next;
 assert.equal(a.form.customer_name,'Edited');assert.equal(a.form.email,'');
});
test('a late A response after A-B-A registration changes cannot win',async()=>{
 const a=fixture(),first=a.controller.check();a.controller.invalidate();a.form.registration='ZZ00BBB';
 const second=a.controller.check();a.controller.invalidate();a.form.registration='ZZ00AAA';const third=a.controller.check();
 a.requests[2].reply({registration:'ZZ00AAA',profile});await third;
 a.requests[0].reply({registration:'ZZ00AAA',profile:{...profile,name:'Old'}});await first;
 a.requests[1].reply({registration:'ZZ00BBB',profile:{...profile,name:'Other'}});await second;
 assert.equal(a.form.customer_name,'Alex');assert.equal(a.patches.length,1);
});
test('both normal booking hosts use direct controller and contact autocomplete with portal bridge preserved',()=>{
 const a=fs.readFileSync('public/booking.html','utf8'),b=fs.readFileSync('website/booking/index.html','utf8');assert.equal(a,b);
 assert.match(a,/void directDetails\?\.check\(reg\)/);assert.match(a,/data-saved-booking-details/);assert.match(a,/autocomplete="name" data-field="customer_name"/);assert.match(a,/autocomplete="tel" data-field="phone"/);assert.match(a,/autocomplete="email" data-field="email"/);
 assert.equal(source,fs.readFileSync('website/js/vecta-garage-booking.js','utf8'));
});
