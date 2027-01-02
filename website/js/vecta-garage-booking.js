/* Same-origin app/website hand-off. Never reads a session or accepts URL contact data. */
(function(root){'use strict';
 function connect({getForm,render,applyNevos}){
  if(root.parent===root||new URLSearchParams(root.location.search).get('app')!=='1')return null;
  root.document?.documentElement?.classList.add('vecta-app-booking');
  let applied=false;
  const receive=event=>{
   if(applied||event.origin!==root.location.origin||event.source!==root.parent||event.data?.type!=='vecta-garage-prefill')return;
   const data=event.data,form=getForm(),reg=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
   if(!reg(data.registration)||reg(data.registration)!==reg(form.registration))return;
   const profile=data.profile;if(!profile||typeof profile.email!=='string')return;
   // The customer can still edit every contact field before confirming.
   form.customer_name=String(profile.name||'').slice(0,100);form.email=profile.email.slice(0,254);form.phone=String(profile.phone||'').slice(0,40);
   if(['Email','Telephone','WhatsApp'].includes(profile.contact_preference))form.contact_preference=profile.contact_preference;
   form.returning_choice='yes';form.returning_contact=form.email;form.customer_found=true;
   for(const field of ['vehicle','vehicle_make','vehicle_colour'])if(!form[field]&&typeof data[field]==='string')form[field]=data[field].slice(0,200);
   if(!['yes','no'].includes(form.nevos_vehicle)&&['yes','no'].includes(data.nevos_vehicle))applyNevos?.(data.nevos_vehicle);
   root.VectaGarageBooking.prefilled=true;
   applied=true;render();root.removeEventListener('message',receive);
  };
  root.addEventListener('message',receive);root.parent.postMessage({type:'vecta-booking-ready'},root.location.origin);
  return {confirmed(requestId){root.parent.postMessage({type:'vecta-booking-confirmed',request_id:requestId},root.location.origin);}};
 }
 // Normal top-level booking: reuse the same verified, HttpOnly portal session.
 // A registration alone never asks for a workshop customer's contact record.
 function directDetails({getForm,isActive,readFields,updateFields,onState}){
  if(root.parent!==root||new URLSearchParams(root.location.search).get('app')==='1')return null;
  const reg=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const keys=['customer_name','phone','email','contact_preference'];
  let generation=0,checked='',verified=false,applied={},pending=null,dialog=null;
  const sessionKey='vecta.garage.session.v1';
  const values=()=>{const fields=readFields?.()||getForm();return Object.fromEntries(keys.map(key=>[key,String(fields[key]??getForm()[key]??'')]));};
  const same=(a,b)=>keys.every(key=>a[key]===b[key]);
  const scope=()=>reg(getForm().registration);
  const api=async(action,body={})=>{
   const response=await root.fetch('/api/job-progress',{method:'POST',headers:{'Content-Type':'application/json'},cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(12000),body:JSON.stringify({action,...body})});
   const data=await response.json();
   if(!response.ok)throw Object.assign(Error(data?.error||'Please try again.'),{status:response.status});
   return data;
  };
  function present(){
   const button=root.document?.querySelector('[data-saved-booking-details]');
   if(button){button.hidden=verified;button.onclick=openSignIn;}
   onState?.(verified);
  }
  function apply(data,registration,start,explicit){
   const profile=data?.profile;
   if(data?.registration!==registration||!profile||typeof profile.email!=='string'||!/^\S+@\S+\.\S+$/.test(profile.email)||typeof profile.name!=='string'||typeof profile.phone!=='string')return false;
   verified=true;
   // Do not mix identities or overwrite manual or native-autofill edits.
   const before=values();
   if(!same(before,start)||(!explicit&&(before.customer_name||before.phone||before.email)&&(!before.email||before.email.toLowerCase()!==profile.email.toLowerCase())))return true;
   const candidate={customer_name:profile.name.slice(0,100),phone:profile.phone.slice(0,40),email:profile.email.slice(0,254),contact_preference:profile.contact_preference};
   const patch={};
   for(const key of keys){
    if(key==='contact_preference'){if(['Email','Telephone','WhatsApp'].includes(candidate[key])&&(explicit||!before.customer_name&&!before.phone&&!before.email))patch[key]=candidate[key];}
    else if((explicit||!before[key])&&(candidate[key]||explicit&&before.email&&before.email.toLowerCase()!==profile.email.toLowerCase()))patch[key]=candidate[key];
   }
   Object.assign(getForm(),patch);applied={...applied,...patch};
   if(Object.keys(patch).length)root.VectaGarageBooking.prefilled=true;
   updateFields?.(patch);return true;
  }
  async function check(registration=scope(),{explicit=false,expectedEmail='',start=values(),stillCurrent=()=>true}={}){
   registration=reg(registration);
   if(!isActive()||registration!==scope()||registration.length<2||registration.length>8)return false;
   if(!explicit&&checked===registration)return pending||verified;
   const attempt=++generation;checked=registration;verified=false;present();
   const current=()=>generation===attempt&&scope()===registration&&isActive()&&stillCurrent();
   const work=(async()=>{
    try{
     const data=await api('garage-booking-details',{registration,session:'cookie'});
     if(!current())return false;
     if(expectedEmail&&data?.profile?.email?.toLowerCase()!==expectedEmail.toLowerCase())return false;
     return apply(data,registration,start,explicit);
    }catch{return false;}
    finally{if(current()){pending=null;present();}}
   })();
   pending=work;return work;
  }
  function invalidate({clear=false,hold=false}={}){
   generation++;pending=null;checked=hold?scope():'';verified=false;root.VectaGarageBooking.prefilled=false;
   if(dialog?.open)dialog.close();
   if(clear){
    const patch={};
    const before=values();
    for(const key of Object.keys(applied))if(before[key]===applied[key])patch[key]=key==='contact_preference'?'WhatsApp':'';
    Object.assign(getForm(),patch);updateFields?.(patch);
   }
   applied={};present();
  }
  function openSignIn(){
   if(!isActive()||verified)return;
   if(pending){generation++;pending=null;checked='';}
   const registration=scope(),start=values(),attempt=++generation;checked=registration;
   const current=()=>generation===attempt&&scope()===registration&&isActive()&&dialog?.open;
   if(!dialog){
    dialog=root.document.createElement('dialog');dialog.id='bookingSavedDetails';dialog.className='booking-saved-details-dialog';
    dialog.innerHTML='<h2>Sign in to your portal</h2><p>Enter your email address to receive a six-digit sign-in code.</p><form data-booking-email-form><label>Email address<input type="email" name="email" autocomplete="email" maxlength="254" required></label><button type="submit" class="primary">Email my sign-in code</button></form><form data-booking-code-form hidden><label>Six-digit email code<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label><button type="submit" class="primary">Continue</button><button type="button" class="secondary" data-booking-change-email>Use another email / request a new code</button></form><p data-booking-signin-message role="status" aria-live="polite"></p><p>You’ll stay signed in on this device. Use your own phone.</p><button class="secondary" type="button" data-booking-signin-cancel>Cancel</button>';
    root.document.body.append(dialog);
   }
   const emailForm=dialog.querySelector('[data-booking-email-form]'),codeForm=dialog.querySelector('[data-booking-code-form]'),email=emailForm.elements.email,code=codeForm.elements.code,notice=dialog.querySelector('[data-booking-signin-message]');
   let challenge='',verifiedEmail='',challengeVersion=0,finished=false;
   const showEmail=()=>{challengeVersion++;challenge='';notice.textContent='';emailForm.hidden=false;codeForm.hidden=true;code.value='';};
   showEmail();email.value=start.email;emailForm.querySelector('button').disabled=false;codeForm.querySelector('button').disabled=false;
   dialog.onclose=()=>{if(!finished&&scope()===registration){generation++;checked=registration;pending=null;verified=false;present();}};
   dialog.querySelector('[data-booking-signin-cancel]').onclick=()=>dialog.close();
   dialog.querySelector('[data-booking-change-email]').onclick=()=>{showEmail();email.focus();};
   emailForm.onsubmit=async event=>{
    event.preventDefault();if(!current())return;const button=emailForm.querySelector('button');if(button.disabled)return;
    const version=++challengeVersion,requested=email.value.trim().toLowerCase();button.disabled=true;notice.textContent='';
    try{
     const result=await api('garage-sign-in',{email:requested});
     if(!current()||version!==challengeVersion)return;
     if(typeof result?.challenge!=='string'||!result.challenge)throw Error('Please try again.');
     challenge=result.challenge;verifiedEmail=requested;emailForm.hidden=true;codeForm.hidden=false;notice.textContent='Check your email for your six-digit code.';code.focus();
    }catch(error){if(current()&&version===challengeVersion)notice.textContent=error.message;}finally{button.disabled=false;}
   };
   codeForm.onsubmit=async event=>{
    event.preventDefault();if(!current()||!challenge)return;const button=codeForm.querySelector('button');if(button.disabled)return;
    const version=challengeVersion,change=dialog.querySelector('[data-booking-change-email]');button.disabled=true;change.disabled=true;notice.textContent='';
    try{
     const result=await api('garage-verify',{challenge,code:code.value});
     if(!current()||version!==challengeVersion)return;
     if(typeof result?.session!=='string'||result.email!==verifiedEmail)throw Error('Please try again.');
     try{root.localStorage.setItem(sessionKey,result.session);}catch{}
     // The code endpoint has confirmed the session and set its HttpOnly cookie.
     // Re-read the profile via that cookie, not an email or token in the URL.
     const loaded=await check(registration,{explicit:true,expectedEmail:verifiedEmail,start,stillCurrent:()=>dialog.open&&version===challengeVersion});
     if(loaded&&dialog.open){finished=true;dialog.close();return;}
     if(dialog.open&&scope()===registration){showEmail();notice.textContent='Please try again.';}
    }catch(error){if(current()&&version===challengeVersion)notice.textContent=error.message;}finally{button.disabled=false;change.disabled=false;}
   };
   dialog.showModal();email.focus();
  }
  root.addEventListener('storage',event=>{if(event.key===sessionKey)invalidate({clear:true,hold:true});});
  root.addEventListener('pageshow',event=>{if(event.persisted)invalidate({clear:true,hold:true});});
  return {check,invalidate,mount(){present();if(!checked&&!dialog?.open&&scope()&&isActive())void check();}};
 }
 root.VectaGarageBooking={connect,directDetails,rememberNevos(registration,answer){
  if(root.parent!==root&&new URLSearchParams(root.location.search).get('app')==='1'&&['yes','no'].includes(answer))root.parent.postMessage({type:'vecta-nevos-choice',registration,nevos_vehicle:answer},root.location.origin);
 },updateTotal(total){
  if(root.parent!==root&&new URLSearchParams(root.location.search).get('app')==='1')root.parent.postMessage({type:'vecta-booking-total',registration:total.registration,pence:total.pence,pending:total.pending.length>0,...(Number.isSafeInteger(total.tyre_pence)&&total.tyre_pence>=0&&total.tyre_pence<=total.pence?{tyre_pence:total.tyre_pence}:{}),...(Number.isSafeInteger(total.eligible_pence)?{eligible_pence:total.eligible_pence}:{})},root.location.origin);
 }};
})(window);
