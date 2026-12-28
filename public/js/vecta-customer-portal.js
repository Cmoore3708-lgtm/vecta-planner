(async()=>{'use strict';
 if(window.VectaPortalSignIn)await window.VectaPortalSignIn.ready;
 const token=location.hash.slice(1);if(!token)return;
 const $=id=>document.getElementById(id),node=(tag,text)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;return n;};
 const date=value=>value?new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',...(value.includes('T')?{timeStyle:'short'}:{}),timeZone:'Europe/London'}).format(new Date(value.includes('T')?value:value+'T12:00:00Z')):'Date not recorded';
 const root=$('customerPortal'),history=$('portalHistory'),form=$('portalForm'),dialog=$('portalDialog');
 let current=null,busy=false,sending=false,kind='message',requestId=null,older=null,timer,historyKey='',cancelled=false,vehicleImageKey='',visibleCount=5,historyLoaded=false;
 const initialApproval=token.startsWith('approval.')?token.split('.')[1]:new URLSearchParams(location.search).get('approval');
 const events=new Map(),announced=new Set(initialApproval?[initialApproval]:[]);
 const emailDialog=$('portalEmailDialog');let emailId=null;
 const seenNotices=new Set();
 const noticeKey=item=>'vecta.portal.notice.'+item.id;
 function seen(item){
  if(seenNotices.has(item.id))return true;
  try{return localStorage.getItem(noticeKey(item))==='1';}catch{return false;}
 }
 function acknowledge(item){
  seenNotices.add(item.id);
  try{localStorage.setItem(noticeKey(item),'1');}catch{}
  if(item.seq)navigator.serviceWorker?.controller?.postMessage({type:'vecta-message-read',seq:String(item.seq)});
 }
 const confirmed=item=>item.details?.booking_confirmation===true;
 let activeNotice=null;
 function showNextNotice(){
  if(document.hidden||document.querySelector('dialog[open]'))return;
  const item=current?.events.slice().reverse().find(e=>e.actor==='workshop'&&(e.kind==='message'||confirmed(e))&&!seen(e));
  if(!item)return;
  activeNotice=item;
  $('portalEmailTitle').textContent=confirmed(item)?'Congratulations, your booking is confirmed by the workshop.':'You have a new message from the workshop.';
  $('portalEmailDate').textContent=date(item.created_at);$('portalEmailDate').dateTime=item.created_at;
  $('portalEmailBody').replaceChildren(eventBody(item));emailDialog.showModal();
 }
 function showEmail(item){
  acknowledge(item);
  emailId=item.id;$('portalEmailTitle').textContent=window.VectaMessageSummary?.title(item)||'Workshop message';
  if(confirmed(item))$('portalEmailTitle').textContent='Booking confirmation';
  $('portalEmailDate').textContent=date(item.created_at);$('portalEmailDate').dateTime=item.created_at;
  $('portalEmailBody').replaceChildren(eventBody(item));if(!emailDialog.open)emailDialog.showModal();
 }
 $('portalEmailClose').onclick=()=>emailDialog.close();
 emailDialog.addEventListener('close',()=>{
  if(activeNotice){acknowledge(activeNotice);activeNotice=null;}
  const link=[...history.querySelectorAll('.portalEmailLink')].find(button=>button.closest('.portalEvent').dataset.eventId===emailId);
  $('portalEmailBody').replaceChildren();emailId=null;link?.focus({preventScroll:true});showNextNotice();
 });
 async function api(action,body={}){
  const r=await fetch('/api/job-progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,token,session:window.VectaPortalSignIn?.session(),...body}),cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)});
  const data=await r.json();if(!r.ok)throw Object.assign(Error(data.error||'The portal is unavailable. Please try again.'),{status:r.status});return data;
 }
 const labels={message:'Message',amendment:'Booking amendment requested',additional_work:'Additional work requested',cancelled:'Booking cancelled',preferences:'Authorisation updated',booking_update:'Booking updated',approval_request:'Work requested',approval_response:'Customer decision',correspondence:'Workshop message'};
 function colour(item){if(item.kind==='preferences')return item.details?.preferences?.serious_repairs==='change_parts'?'green':'red';const s=item.details?.status;return s==='approved'?'green':s==='declined'?'red':item.kind==='approval_request'||item.kind==='amendment'||item.kind==='additional_work'?'amber':'';}
 const historyEvents=()=>Array.from(events.values()).filter(item=>window.VectaMessageSummary?.visible?.(item)!==false);
 function renderHistory(){
  const ordered=historyEvents().sort((a,b)=>b.created_at.localeCompare(a.created_at)||Number(b.seq||0)-Number(a.seq||0)),key=JSON.stringify([ordered,current?.approvals,visibleCount]);
  $('portalOlder').hidden=ordered.length<=visibleCount&&!older;$('portalLatest').hidden=visibleCount<=5;
  if(key===historyKey)return;historyKey=key;const expanded=new Set([...history.querySelectorAll('.portalEvent[open]')].map(card=>card.dataset.eventId));history.replaceChildren();
  for(const item of ordered.slice(0,visibleCount)){
   if(item.kind==='correspondence'){
    const card=node('article');card.className='portalEvent';card.dataset.eventId=item.id;
    const link=node('button');link.type='button';link.className='portalEmailLink';link.setAttribute('aria-haspopup','dialog');link.setAttribute('aria-controls','portalEmailDialog');
    const timestamp=node('time',date(item.created_at));timestamp.dateTime=item.created_at;
    link.append(node('strong',window.VectaMessageSummary?.title(item)||'Workshop message'),timestamp);link.onclick=()=>showEmail(item);
    card.append(link);history.append(card);continue;
   }
   const card=node('details');card.className='portalEvent';card.dataset.signal=colour(item);card.dataset.eventId=item.id;
   const timestamp=node('time',date(item.created_at));timestamp.dateTime=item.created_at;
   const heading=node('summary');heading.className='portalEventHeading';heading.append(node('strong',window.VectaMessageSummary?.title(item)||(labels[item.kind]||'Update')),timestamp);
   if(item.actor==='workshop')heading.addEventListener('click',()=>{if(!card.open)acknowledge(item);});
   card.append(heading,eventBody(item));if(expanded.has(item.id)||(!history.dataset.initialised&&item===ordered[0]&&item.actor==='workshop'&&item.kind==='message'))card.setAttribute('open','');history.append(card);
  }
  if(ordered.length)history.dataset.initialised='true';
 }
 function eventBody(item){
   const body=node('div');body.className='portalEventBody';
   if(item.details?.status==='approved'||item.details?.status==='declined'){const badge=node('span',item.details.status==='approved'?'Authorised':'Not authorised');badge.className='portalSignal';body.append(badge);}
   const progress=window.VectaMessageSummary?.progress?.(item);
   // Link to the currently authorised portal, never an old email's credentials.
   const message=node('p'),parts=String(progress?.message||item.message||'').split(/https:\/\/[^\s]+\/(?:track|app\/booking)#[^\s]*/g);
   parts.forEach((part,index)=>{
    if(index){const link=node('a','Your personalised portal');link.href='/track#'+encodeURIComponent(token);link.onclick=()=>{if(emailDialog.open)emailDialog.close();};message.append(link);}
    message.append(document.createTextNode(part));
   });
   body.append(message);
   if(item.details?.requested_date)body.append(node('p','Requested date: '+date(item.details.requested_date)+'. Your current date stays booked until Vecta confirms the change.'));
   if(item.details?.work_required&&!progress)body.append(node('p',item.details.work_required));
   if(item.details?.customer_reply){const reply=node('div');reply.className='portalQuoteReply';reply.append(node('strong','Your message'),node('p',item.details.customer_reply));body.append(reply);}
   if(item.details?.quote_description)body.prepend(node('p','About quote: '+item.details.quote_description));
   if(Number.isInteger(item.details?.estimated_pence))body.append(node('b','£'+(item.details.estimated_pence/100).toFixed(2)+' including VAT'));
   if(item.details?.delivery==='prepared')body.append(node('small','Email draft prepared — sending has not been confirmed.'));
   const approval=current?.approvals.find(a=>a.id===item.details?.approval_id);
   if(approval&&(item.kind==='approval_request'&&approval.status==='pending'||item.kind==='approval_response')){
    const button=node('button',approval.status==='pending'?'View request & respond':'View work details');button.type='button';button.className='portalApproval';button.dataset.signal=colour(item);button.onclick=()=>showApproval(approval);body.append(button);
   }
   return body;
 }
 function showApproval(item){if(listSending||listAttempt)return;window.VectaProgressApproval?.open(item.id);}
 function renderVehicleImage(booking){
  const frame=$('portalVehicle'),identity=$('identity');if(!frame)return;
  const url=String(booking.image_url||''),registration=String(booking.registration||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  const studio=window.VectaVehicleImage?.studioPhotoFor?.(registration);
  const key=JSON.stringify([registration,url,booking.image_colour,booking.vehicle]);
  if(key===vehicleImageKey)return;vehicleImageKey=key;
  frame.replaceChildren();frame.hidden=true;identity.classList.remove('hasVehicleImage');
  if(!studio&&!/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.(svgz?|png|jpe?g|webp)$/.test(url))return;
  const img=node('img');img.alt=[booking.image_colour,booking.vehicle||'Your vehicle'].filter(Boolean).join(' ')+' — vehicle illustration';img.referrerPolicy='no-referrer';img.decoding='async';
  const isCurrent=()=>frame.firstElementChild===img&&vehicleImageKey===key;
  img.onload=()=>{if(isCurrent()){frame.hidden=false;identity.classList.add('hasVehicleImage');}};
  img.onerror=()=>{if(isCurrent()){frame.hidden=true;identity.classList.remove('hasVehicleImage');vehicleImageKey='';}};
  frame.append(img);
  if(studio){img.alt='Green Nissan Qashqai';img.src=studio;}
  else if(/\.svgz?$/.test(url)&&window.VectaVehicleImage){
   Object.assign(img.dataset,{vehicleImage:'1',vehicleSource:url,registration,colour:booking.image_colour||'',vehicleName:booking.vehicle||'',vehicleCrop:'tight',vehicleLogo:'separate'});
   window.VectaVehicleImage.mount(frame);
  }else img.src=url;
 }
 function showBookingHeader(){
  const b=current?.booking;if(!b)return false;
  $('identity').hidden=false;
  $('registration').textContent=b.registration||'';
  $('vehicle').textContent=[b.vehicle,b.image_colour].filter(Boolean).join(' · ');
  if(!b.cancelled && $('live').dataset.progress!=='ready'){
   $('bookingDate').textContent=b.booking_date?'Booking date: '+date(b.booking_date):'';
   $('statusTitle').textContent='Your booking';
   $('statusDescription').textContent='';
   if($('live').dataset.progress==='unavailable')$('error').hidden=true;
  }
  return true;
 }
 const choices=new Map();
 let listSending=false,listAttempt=null,listKey='',listOpened=false;
 // A summary already in flight can predate a committed response. A newer
 // server snapshot is authoritative; never invent or carry a pending decision.
 const confirmedDuringSnapshot=new Map();
 let approvalRevision=0;
 const detailBlocked=()=>window.VectaProgressApproval?.blocksBatch?.()===true;
 function refreshList(){if(current){renderWorkList(current.approvals);renderHistory();}}
 function confirmApproval(id,status){
  if(!['approved','declined','closed'].includes(status))return;
  const item=current?.approvals.find(item=>item.id===id);
  if(item?.status===status)return;
  confirmedDuringSnapshot.set(id,{status,revision:++approvalRevision});
  choices.delete(id);
  if(item)item.status=status;
  refreshList();
 }
 function renderWorkList(items){
  if(items.length<2&&!listAttempt){$('portalWorkList')?.remove();listKey='';return;}
  let panel=$('portalWorkList');
  if(!panel){panel=node('section');panel.id='portalWorkList';($('portalTopUpdates')||root).prepend(panel);}
  for(const item of items)if(item.status!=='pending')choices.delete(item.id);
  const blocked=detailBlocked();
  const key=JSON.stringify([items,[...choices],listSending,!!listAttempt,blocked]);
  if(key===listKey)return;listKey=key;
  panel.replaceChildren(node('h2','Additional work'));
  const total=items.reduce((sum,item)=>sum+(item.status==='approved'||(item.status==='pending'&&choices.get(item.id)==='approved')?item.estimated_pence:0),0);
  const money=pence=>'£'+(pence/100).toFixed(2);
  for(const item of items){
   const row=node('div');row.className='workQuoteItem';
   row.append(node('strong',item.message),node('span',money(item.estimated_pence)));
   if(item.status==='pending'){
    const buttons=node('div');
    for(const [decision,label] of [['approved','✓ Approve'],['declined','✕ Decline']]){
     const control=node('button',label);control.type='button';control.dataset.choice=decision;
     control.setAttribute('aria-pressed',String(choices.get(item.id)===decision));control.disabled=listSending||!!listAttempt||blocked;
     control.onclick=()=>{choices.set(item.id,decision);renderWorkList(current.approvals);};buttons.append(control);
    }
    const view=node('button','View request & respond');view.type='button';view.className='portalApproval';view.disabled=listSending||!!listAttempt;
    view.onclick=()=>showApproval(item);
    buttons.prepend(view);row.append(buttons);
   }else{
    const receipt=node('b',({approved:'✓ Approved',declined:'✕ Declined'})[item.status]||'Closed');
    receipt.dataset.choice=item.status;row.append(receipt);
   }
   panel.append(row);
  }
  panel.append(node('p','Approved work total including VAT · '+money(total)));
  const pending=items.filter(item=>item.status==='pending');
  if(!pending.length&&!listAttempt)return;
  const submit=node('button',listSending?'Sending…':listAttempt?'Retry reply':'Send reply');
  submit.type='button';submit.disabled=listSending||blocked||(!listAttempt&&pending.some(item=>!choices.has(item.id)));
  submit.onclick=async()=>{
   if(listSending||detailBlocked())return;
   listAttempt??=pending.map(item=>({approval_id:item.id,decision:choices.get(item.id),reply_id:crypto.randomUUID(),reply:''}));
   listSending=true;renderWorkList(current.approvals);
   let error='';
   try{
    while(listAttempt.length){
     const next=listAttempt[0],result=await api('approval-decide',next);
     if(result.approval?.id!==next.approval_id||result.approval.status!==next.decision)throw Error('Your choice could not be confirmed. Please retry.');
     confirmApproval(next.approval_id,result.approval.status);
     listAttempt.shift();
    }
    listAttempt=null;
   }catch(e){error=e.message;if([400,403,404,409,410].includes(e.status))listAttempt=null;}
   finally{listSending=false;renderWorkList(current.approvals);panel.append(node('p',error||'Your reply has been sent to the workshop.'));refresh();}
  };
  panel.append(submit);
 }
 function render(data,revisionAtRequest){
  if(!$('portalTopUpdates')){
   const main=root.closest('main'),heading=$('portalConversationTitle')?.parentElement;
   if(main&&heading){
    const top=node('section');top.id='portalTopUpdates';top.className='card portalConversation';
    main.prepend(top);top.append(heading,history);
    const controls=$('portalOlder')?.parentElement;if(controls)top.append(controls);
   }
  }
  const updates=$('portalTopUpdates');if(updates)updates.hidden=!(data.events.length||data.approvals.length||events.size);
  for(const item of data.approvals){
   const confirmed=confirmedDuringSnapshot.get(item.id);
   if(confirmed&&confirmed.revision>revisionAtRequest&&['pending','closed'].includes(item.status))item.status=confirmed.status;
  }
  for(const [id,confirmed] of confirmedDuringSnapshot)if(confirmed.revision<=revisionAtRequest)confirmedDuringSnapshot.delete(id);
  current=data;if(window.VectaCustomerAppLink)window.dispatchEvent(new CustomEvent('vecta:portal-verified'));root.hidden=false;$('portalConversation').hidden=false;
  const b=data.booking;cancelled=b.cancelled;showBookingHeader();renderVehicleImage(b);
  document.title='Your customer portal | Vecta Motors';
  $('portalHeading').hidden=false;$('portalHeading').textContent='Your customer portal';
  $('portalAuthorisation').dataset.signal=data.preferences?.serious_repairs==='change_parts'?'green':'red';
  $('portalAuthorisationTitle').textContent=data.preferences?.serious_repairs==='change_parts'?'Additional parts pre-authorised':'Additional parts not pre-authorised';
  $('portalAuthorisationText').textContent=data.preferences?.serious_repairs==='change_parts'?'If we find a serious repair and cannot reach you, you have asked us to change the parts.':'We need your approval before fitting additional parts.';
  $('portalParts').textContent=data.preferences?'Your parts preference: '+({budget:'Budget',mid_range:'Mid range',oem:'OEM'}[data.preferences.parts]):'No parts preference recorded.';
  $('portalAmend').hidden=!b.can_amend;$('portalPreferences').hidden=!b.can_amend;$('portalAddWork').hidden=!b.can_amend;$('portalCancel').hidden=!b.can_cancel;$('portalMessage').hidden=!b.can_message;
  $('portalDeadline').textContent=b.cancelled?'Your cancellation is recorded below.':b.can_cancel?'Cancel online until '+date(b.cancellation_deadline)+'.':!b.can_amend?'For booking changes, please contact the workshop.':'Online cancellation has closed. Please call us if you need to cancel.';
  if(lastBonusGross!==b.bonus_pence){lastBonusGross=b.bonus_pence;verifiedBonus=null;bonusLoaded=false;}
  paintBonus();
  const estimate=$('portalBookingEstimate');
  if(estimate){estimate.hidden=!b.estimate;estimate.textContent=(b.partial_estimate?'Estimate so far · ':'Overall price estimate · ')+(b.estimate||'');}
  const service=$('interimServicePrice');
  if(service){service.hidden=!b.interim_service_price;service.textContent='Interim service estimate · '+(b.interim_service_price||'');}
  const o=data.original;if(o){$('portalOriginalDate').textContent='Booking created: '+date(o.created_at);$('portalOriginalWork').textContent='Booked for '+date(o.booking_date)+'\n'+o.work_required;$('portalOriginalLegacy').hidden=!o.legacy;}
  for(const e of data.events)events.set(e.id,e);if(!historyLoaded){older=data.older_cursor;historyLoaded=true;}renderHistory();
  const pending=data.approvals.find(item=>item.status==='pending'&&!announced.has(item.id));
  renderWorkList(data.approvals);
  if(data.approvals.length>1&&!listOpened){
   listOpened=true;
   if($('approvalDialog').open)window.VectaProgressApproval?.reveal?.();
   else if(pending)$('portalWorkList')?.scrollIntoView?.({block:'start'});
  }
  if(data.approvals.length===1&&pending&&!$('approvalDialog').open&&!dialog.open&&!emailDialog.open){announced.add(pending.id);showApproval(pending);}
  showNextNotice();
  if(cancelled){$('identity').hidden=false;$('registration').textContent=b.registration;$('vehicle').textContent=b.vehicle;$('bookingDate').textContent='Booking date: '+date(b.booking_date);$('statusTitle').textContent='Your booking is cancelled';$('statusDescription').textContent='Your reason and cancellation are saved in your conversation.';$('error').hidden=true;$('steps').hidden=true;$('progressScene').hidden=true;$('sceneCaption').hidden=true;}
 }
 let bonusPanel,bonusLoading=false,bonusLoaded=false,bonusCachedAt=0,lastBonusGross,verifiedBonus=null;
 function paintBonus(){
  const card=$('portalBonusCard');
  if(!card||typeof vectaBookingBonusContent!=='function')return;
  const value=verifiedBonus?verifiedBonus.bonus_pence:current?.booking?.bonus_pence;
  card.innerHTML=vectaBookingBonusContent(value,{inPortal:true,basis:verifiedBonus?.basis,creditPence:verifiedBonus?.credit_pence,tyreOnly:current?.booking?.bonus_rate_percent===2.5});
 }
 async function showSpendBonus(){
  if(cancelled){if(bonusPanel)bonusPanel.hidden=true;return;}
  if(bonusLoading||(bonusLoaded&&Date.now()-bonusCachedAt<60000))return;
  bonusLoading=true;
  try{
   const data=await api('portal-loyalty');
   bonusLoaded=true;bonusCachedAt=Date.now();verifiedBonus=data.estimate||null;paintBonus();
   if(!data.eligible||cancelled){if(bonusPanel)bonusPanel.hidden=true;return;}
   if(!bonusPanel){
    bonusPanel=node('section');bonusPanel.className='card';bonusPanel.id='spendLoyalty';
    bonusPanel.innerHTML='<h2>Use your loyalty bonus</h2><p data-credit></p><form><label>Bonus to use (£) <input type="number" min="0" step="0.01" inputmode="decimal" required></label><button type="submit">Apply bonus</button> <button type="button" data-remove class="portalQuiet">Remove bonus</button></form><p role="status"></p>';
    $('customerPortal').before(bonusPanel);
   }
   bonusPanel.hidden=false;
   const status=bonusPanel.querySelector('[role=status]'),input=bonusPanel.querySelector('input'),apply=bonusPanel.querySelector('[type=submit]'),remove=bonusPanel.querySelector('[data-remove]');
   const money=p=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(p/100);
   const display=(r,force=false)=>{
    bonusPanel.querySelector('[data-credit]').textContent=money(r.remaining_pence)+' available. '+(r.held_pence?money(r.held_pence)+' reserved for this booking. ':'')+'Your final discount is shown on the invoice.';
    if(r.standalone_mot)bonusPanel.querySelector('[data-credit]').textContent='You can earn loyalty credit on an MOT, but cannot use it on an MOT-only booking.'+(r.held_pence?' You can return the existing reservation to your available balance.':'');
    input.max=(r.standalone_mot?0:r.usable_pence/100).toFixed(2);
    if(force||document.activeElement!==input)input.value=r.held_pence?(r.held_pence/100).toFixed(2):'';
    remove.hidden=!r.held_pence;apply.hidden=input.closest('label').hidden=!!r.standalone_mot;apply.disabled=input.disabled=!!r.standalone_mot||!r.usable_pence;
   };
   const save=async pence=>{
    apply.disabled=remove.disabled=true;status.textContent='Saving…';
    try{
     const r=await api('portal-loyalty',{pence});verifiedBonus=r.estimate||null;paintBonus();display(r,true);
     status.textContent=pence?'Bonus reserved for this booking.':'Bonus returned to your available balance.';
     if(window.parent!==window)window.parent.postMessage({type:'vecta-loyalty-updated'},location.origin);
    }catch(e){status.textContent=e.message;apply.disabled=input.disabled;}
    finally{remove.disabled=false;}
   };
   bonusPanel.querySelector('form').onsubmit=e=>{e.preventDefault();if(!input.disabled&&input.value!=='')void save(Math.round(Number(input.value)*100));};
   remove.onclick=()=>save(0);display(data);
  }catch{/* An unavailable rewards endpoint must not break booking messages. */}
  finally{bonusLoading=false;}
 }
 async function refresh(){
  clearTimeout(timer);if(busy||document.hidden)return;busy=true;
  const revisionAtRequest=approvalRevision;
  try{render(await api('portal-status'),revisionAtRequest);if(typeof window.VectaPortalSignIn?.session==='function')void showSpendBonus();$('portalError').textContent='';form.querySelector('button[type="submit"]').disabled=false;}
  catch(e){if(window.VectaCustomerAppLink)window.dispatchEvent(new CustomEvent('vecta:portal-unavailable',{detail:{status:e.status}}));$('portalError').textContent=e.message+' Your last displayed conversation may be out of date.';form.querySelector('button[type="submit"]').disabled=true;}
  finally{busy=false;timer=setTimeout(refresh,15000);}
 }
 function compose(action){
  kind=action;requestId=crypto.randomUUID();form.reset();$('portalFormStatus').textContent='';
  $('portalFormTitle').textContent={message:'Message the workshop',amendment:'Amend your booking',additional_work:'Request additional work',cancelled:'Cancel your booking',preferences:'Your parts & authorisation'}[action];
  $('portalMessageFields').hidden=action==='preferences';$('portalDateField').hidden=action!=='amendment';$('portalPreferenceFields').hidden=action!=='preferences';
  $('portalMessageLabel').textContent=action==='cancelled'?'Why are you cancelling?':action==='amendment'?'What would you like to change?':action==='additional_work'?'What else would you like us to do?':'Your message';
  $('portalText').required=action!=='preferences';$('portalText').disabled=action==='preferences';
  $('portalRequestedDate').min=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London'}).format(new Date(Date.now()+86400000));
  $('portalPartChoice').value=current?.preferences?.parts||'mid_range';$('portalRepairChoice').value=current?.preferences?.serious_repairs||'book_later';
  $('portalFormHint').textContent=action==='amendment'?'We will confirm any date or work changes. Your current booking remains in place until then.':action==='additional_work'?'We will confirm availability and any additional price before carrying out the work.':action==='cancelled'?'This will cancel your booking. We will keep your reason in the conversation history.':'';
  $('portalSubmit').textContent=action==='cancelled'?'Confirm cancellation':action==='preferences'?'Save preferences':'Send to workshop';
  dialog.showModal();(action==='preferences'?$('portalPartChoice'):$('portalText')).focus();
 }
 for(const [id,action] of [['portalMessage','message'],['portalAmend','amendment'],['portalAddWork','additional_work'],['portalCancel','cancelled'],['portalPreferences','preferences']])$(id).onclick=()=>compose(action);
 $('portalFormClose').onclick=()=>dialog.close();
 form.onsubmit=async e=>{
  e.preventDefault();if(sending)return;sending=true;$('portalSubmit').disabled=true;$('portalFormStatus').textContent='Saving…';
  const body={id:requestId,kind,message:$('portalText').value,requested_date:$('portalRequestedDate').value,preferences:{version:1,parts:$('portalPartChoice').value,serious_repairs:$('portalRepairChoice').value}};
  try{await api('portal-write',body);dialog.close();await refresh();window.dispatchEvent(new Event('vecta-portal-updated'));}
  catch(error){$('portalFormStatus').textContent=error.message;}
  finally{sending=false;$('portalSubmit').disabled=false;}
 };
 // Editing after a failed/uncertain send starts a new operation; an unchanged
 // retry keeps its original UUID and cannot duplicate the saved message.
 form.addEventListener('input',()=>{if(!sending)requestId=crypto.randomUUID();});
 $('portalOlder').onclick=async()=>{
  if(historyEvents().length>visibleCount){visibleCount+=5;renderHistory();return;}
  if(!older)return;$('portalOlder').disabled=true;
  try{const data=await api('portal-status',{before:older});for(const e of data.events)events.set(e.id,e);older=data.older_cursor;visibleCount+=5;renderHistory();}
  catch(e){if(window.VectaCustomerAppLink)window.dispatchEvent(new CustomEvent('vecta:portal-unavailable',{detail:{status:e.status}}));$('portalError').textContent=e.message;}finally{$('portalOlder').disabled=false;}
 };
 $('portalLatest').onclick=()=>{visibleCount=5;renderHistory();$('portalHistory').setAttribute('tabindex','-1');$('portalHistory').focus({preventScroll:true});$('portalConversation').scrollIntoView({block:'start'});};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else refresh();});window.addEventListener('online',refresh);window.addEventListener('vecta-approval-decided',refresh);
 window.VectaCustomerPortal={refresh,showBookingHeader,isCancelled:()=>cancelled,blocksDetail:()=>listSending||!!listAttempt,detailState:refreshList,confirmApproval};refresh();
})();
