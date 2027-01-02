(()=>{'use strict';
 const $=id=>document.getElementById(id),key='vecta.garage.session.v1',bookingKey='vecta.customer-app.booking.v1';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
 const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
 const phoneAlertSettings=ios?'On iPhone, open Settings → Notifications → VECTA and turn on Allow Notifications.':/android/i.test(navigator.userAgent)?'On Android, open Settings → Notifications → App notifications → VECTA and turn on notifications. If VECTA is missing, allow notifications for Chrome, then open your portal in Chrome and tap the icon beside the web address → Permissions → Notifications → Allow.':'';
 let automaticBooking='';
 let passiveRefreshPending=false,passiveRefreshGeneration=0;
 let loyaltyRequest=0,loyaltyAccepted=0,loyaltyGeneration=0;
 let session='',garage=null,loyalty=null,challenge='',installPrompt=null,worker=null,currentTab='current',prefill=null,bookingTotal=null,requestedCredit=0,historyVehicle=null,modalVersion=0,selectedCar=0;
 try{session=localStorage.getItem(key)||'';}catch{}
 function enableAccountTabs(enabled){
  document.querySelectorAll('[data-tab]').forEach(button=>{button.disabled=!enabled&&button.dataset.tab!=='current';});
 }
 const bookingFrame=$('currentBookingFrame');
 const heroArt=$('portalHeroArt');
 const imagePattern=/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.(svgz?|png|jpe?g|webp)$/;
 let heroImageKey='',installImageKey='';
 function updateInstallPreview(vehicle){
  const preview=$('garageInstallPreview'),art=$('garageInstallCar'),count=$('garageInstallCount');
  if(!preview||!art||!count)return; // Older cached portal HTML.
  const vehicles=session&&garage?garage.vehicles:[];
  const signedIn=Boolean(session&&garage);
  count.textContent=vehicles.length===1?'1 vehicle':vehicles.length+' vehicles';
  const bonus=$('garageInstallBonus');
  const pence=loyalty?.redemption_enabled?loyalty.available_pence:loyalty?.earned_bonus_pence;
  bonus.hidden=!signedIn||!Number.isFinite(pence);
  $('garageInstallBalance').textContent=bonus.hidden?'':money(pence);
  $('garageInstallBalanceLabel').textContent=bonus.hidden?'':loyalty.redemption_enabled?'Available to spend':'Bonus earned';
  const studio=vehicle&&window.VectaVehicleImage?.studioPhotoFor?.(vehicle.registration);
  const candidate=vehicle?.image_url||'';
  const local=/^\/assets\/vehicles\/[a-z0-9-]+\.webp$/i.test(candidate);
  const url=signedIn&&(studio||((local||imagePattern.test(candidate))&&candidate))||'';
  const colour=vehicle?.colour||vehicle?.vehicle_data?.colour||'';
  const key=url?url+'|'+vehicle.registration+'|'+colour:'';
  if(key!==installImageKey){
   installImageKey=key;art.replaceChildren();art.hidden=true;
   if(url){
    const img=document.createElement('img');
    img.alt=vehicle.nickname||vehicle.vehicle_data?.vehicle||'Your vehicle';
    img.decoding='async';
    img.onload=()=>{if(art.firstElementChild===img){art.hidden=false;preview.hidden=false;}};
    img.onerror=()=>{if(art.firstElementChild===img){art.hidden=true;preview.hidden=bonus.hidden;}};
    art.append(img);
    if(imagePattern.exec(url)?.[1].startsWith('svg')&&window.VectaVehicleImage){
     Object.assign(img.dataset,{vehicleImage:'1',vehicleSource:url,colour,vehicleCrop:'tight',vehicleLogo:'separate'});
     window.VectaVehicleImage.mount(art).catch(()=>{});
    }else img.src=url;
   }
  }
  preview.hidden=!signedIn||(art.hidden&&bonus.hidden);
 }
 function renderPortalHero(){
  let vehicle;
  if(session&&garage){
   if(currentTab==='current'&&bookingFrame.getAttribute('src')){
    // Match only an existing link in the verified account, never the fragment or plate by itself.
    const fragment=bookingFrame.getAttribute('src').split('#')[1];
    const booking=[...(garage.current||[]),...garage.vehicles.flatMap(v=>v.upcoming||[])].find(b=>b.portal_url&&encodeURIComponent(b.portal_url.split('#')[1])===fragment);
    if(booking)vehicle=garage.vehicles.find(v=>v.registration===booking.registration);
   }else if(currentTab==='book'&&prefill)vehicle=garage.vehicles.find(v=>v.id===prefill.vehicle_id);
   else vehicle=garage.vehicles[selectedCar];
  }
  updateInstallPreview(vehicle);
  if(!heroArt)return; // Older cached portal shells may not have the artwork slot yet.
  const url=vehicle?.image_url||'',match=imagePattern.exec(url);
  const colour=vehicle?.colour||vehicle?.vehicle_data?.colour||'';
  const key=match?url+'|'+colour:'';
  if(key===heroImageKey)return;
  heroImageKey=key;
  heroArt.replaceChildren();
  if(!match)return;
  const img=document.createElement('img');
  img.setAttribute('alt','');
  img.setAttribute('decoding','async');
  if(match[1].startsWith('svg')){
   // Reuse the vehicle's model and colour, without adding a registration or using the sample photo.
   img.dataset.vehicleImage='';
   img.dataset.vehicleSource=url;
   img.dataset.colour=colour;
   img.dataset.vehicleCrop='tight';
   img.dataset.vehicleLogo='separate';
   heroArt.append(img);
   window.VectaVehicleImage?.mount?.(heroArt).catch(()=>{});
  }else{
   img.onload=()=>{img.dataset.vehicleReady='1';};
   heroArt.append(img);
   img.src=url;
  }
 }

 function openBooking(token){
  if(!token || token.length>900 || !/^(?:(?:request\.)?[-\w]+\.[-\w]{43}|approval\.[a-f0-9-]{36}\.[a-f0-9-]{36})$/.test(token))return false;
  $('currentBooking').hidden=false;
  $('signin').hidden=true;
  const approval=new URLSearchParams(window.location.search).get('approval');
  bookingFrame.src='/app/booking'+(approval?'?approval='+encodeURIComponent(approval):'')+'#'+encodeURIComponent(token);
  return true;
 }
 window.addEventListener('hashchange',()=>window.location.reload());
 bookingFrame.onload=async()=>{
  const detail=bookingFrame.contentWindow;
  if(!detail?.VectaPortalSignIn)return;
  const body=detail.document.body;
  const resize=()=>{bookingFrame.style.height=Math.ceil(body.getBoundingClientRect().height)+2+'px';};
  new ResizeObserver(resize).observe(body);resize();
  await detail.VectaPortalSignIn.ready;
  if(detail!==bookingFrame.contentWindow || !bookingFrame.isConnected)return;
  portalRetry=null;accessGeneration++;
  session=detail.VectaPortalSignIn.session();
  if(session&&!garage)run(null,async()=>{await refresh();await notificationState();});
  else if(!session)$('signin').hidden=false;
 };
 function message(text,modal=false){$(modal?'modalStatus':'status').textContent=text;}
 async function api(action,body={},stillCurrent=()=>true){
  const expectedSession=session;
  if(!navigator.onLine)throw Error('Connect to the internet, then try again.');
  const response=await fetch('/api/job-progress',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(45000),body:JSON.stringify({action,session,...body})});
  const data=await response.json().catch(()=>({}));if(!stillCurrent())return null;if(expectedSession&&session!==expectedSession)throw Error('Your sign-in changed. Please reopen your portal.');if(!response.ok){if(response.status===401&&action!=='garage-verify'){session='';try{localStorage.removeItem(key);}catch{}showSignedOut();}throw Object.assign(Error(data.error||'We couldn’t load this. Please try again.'),{status:response.status});}return data;
 }
 async function run(button,fn,{modal=false,modalGuard=null}={}){if(button?.disabled)return;if(button)button.disabled=true;message('',modal);try{await fn();}catch(error){const inModal=modal&&(modalGuard===null||modalGuard===modalVersion&&$('modal').open);message(error.name==='TimeoutError'?'This is taking longer than expected. Please try again.':error.message,inModal);}finally{if(button)button.disabled=false;}}
 function showSignedOut(){ loyaltyGeneration++;loyaltyAccepted=++loyaltyRequest;passiveRefreshPending=false;passiveRefreshGeneration++;automaticBooking='';$('bookingList').replaceChildren();selectTab('current');enableAccountTabs(false);$('noBooking').hidden=true;$('currentBookings').hidden=true;$('currentBooking').hidden=true;bookingFrame.removeAttribute('src');garage=null;selectedCar=0;renderPortalHero();loyalty=null;prefill=null;bookingTotal=null;requestedCredit=0;bookingLayout(false);$('viewLoyalty').hidden=false;$('loyaltyAmount').textContent='Up to 5%';$('loyaltyLabel').textContent='Back on eligible paid work. Tyres earn 2.5%.';$('viewLoyalty').textContent='Sign in';$('accountFooter').hidden=true;$('bookingFrame').removeAttribute('src');$('bookingHost').hidden=true;$('signedin').hidden=true;$('signin').hidden=false;$('modal').close();for(const id of ['vehicleGrid','bookingCars','historyCars','rewardsContent','documentCars','vehicleDocuments','suggestions','modalBody'])$(id).replaceChildren();resetAccess();}
 const date=value=>value&&/^\d{4}-\d{2}-\d{2}/.test(value)?value.slice(8,10)+'/'+value.slice(5,7)+'/'+value.slice(0,4):'Add date';
 function plate(reg){return '<span class="plate">'+esc(reg)+'</span>';}
 function carArt(vehicle){const studio=window.VectaVehicleImage?.studioPhotoFor?.(vehicle.registration);if(studio)return '<div class="carArt"><img src="'+studio+'" alt="Green Nissan Qashqai" loading="lazy"></div>';const url=vehicle.image_url;return '<div class="carArt"><img src="'+esc(url||'/app/car-placeholder.svg')+'" alt="'+esc(url?vehicle.vehicle_data?.vehicle||'Your vehicle':'Vehicle illustration')+'"'+(url?' data-vehicle-image data-vehicle-crop="tight" data-vehicle-logo="separate" data-registration="'+esc(vehicle.registration)+'" data-colour="'+esc(vehicle.colour||vehicle.vehicle_data?.colour||'')+'"':'')+' loading="lazy">'+(!url?'<small>Illustration</small>':'')+'</div>';}
 function annualServiceMileage(v){return v.service_automatic===true&&Number.isInteger(v.service_due_mileage)&&v.service_due_mileage>=1001&&v.service_due_mileage<=2100000?v.service_due_mileage.toLocaleString('en-GB')+' miles':'';}
 function serviceMileageLine(v){const miles=annualServiceMileage(v);return miles?'<span class="serviceMileageDue">'+(v.service_booked?'Due at ':'or ')+'<b>'+esc(miles)+'</b></span>'+(!v.service_booked?'<span class="serviceMileageNote">Whichever comes first</span>':''):'';}
 function dueClass(value){if(!value)return '';const days=(Date.parse(value+'T12:00:00Z')-Date.now())/86400000;return days< -1?'overdue':days<=30?'dueSoon':'';}
 function carCard(v,mode='garage'){
  const label=v.nickname||v.vehicle_data?.vehicle||v.registration;
  let html='<article class="vehicleCard"><div class="carTop"><div class="carLabels">'+plate(v.registration)+'<span class="carTag">My car</span></div>'+carArt(v)+'<h2>'+esc(label)+'</h2><p>'+esc(v.nickname?v.vehicle_data?.vehicle||'':'Your Vecta vehicle record')+'</p></div>';
  if(mode==='garage')html+='<div class="dueGrid">'+[['mot','MOT'],['tax','Tax'],['service','Annual service'],['insurance','Insurance · optional']].map(([k,n])=>{
  if(k==='insurance')return '<div class="insuranceDueCell"><button type="button" data-insurance-date="'+esc(v.id)+'" aria-label="'+(v.insurance_due?'Edit':'Add')+' insurance renewal date for '+esc(v.registration)+'"><small>'+n+'</small><strong class="'+dueClass(v.insurance_due)+'">'+date(v.insurance_due)+'</strong></button></div>';
  const due=v[k+'_due'],label=k==='service'&&v.service_booked?'Service booked':n;
  const sorn=k==='tax'&&/sorn/i.test(v.vehicle_data?.tax_status||'')&&!v.tax_manual;
  if(!sorn&&date(due)==='Add date')return '<div class="missingDueCell"><button type="button" data-detail="'+esc(v.id)+'" data-due-field="'+k+'" aria-label="Add '+n+' date for '+esc(v.registration)+'"><small>'+label+'</small><strong>Add date</strong></button></div>';
  return '<div><small>'+label+'</small><strong class="'+dueClass(due)+'">'+esc(sorn?'SORN':date(due))+'</strong>'+(k==='service'?serviceMileageLine(v):'')+'</div>';
 }).join('')+'</div>'+(v.upcoming||[]).map(b=>'<div class="upcoming">'+esc(date(b.date))+' · '+esc(b.work)+(b.visit_label?' · '+esc(b.visit_label):'')+(b.portal_url?'<a href="'+esc(b.portal_url)+'">Track booking & messages →</a>':'')+'</div>').join('');
  return html+'<div class="cardActions">'+(mode==='garage'?'<button class="quiet" data-detail="'+v.id+'">Manage car</button><button class="primary" data-book="'+v.id+'">Book this car →</button>':mode==='book'?'<button class="primary" data-book="'+v.id+'">Select this car →</button>':'<button class="quiet" data-history="'+v.id+'">History & documents →</button>')+'</div></article>';
 }
 function mountImages(){document.querySelectorAll('.carArt img').forEach(img=>{img.onerror=()=>{img.onerror=null;img.src='/app/car-placeholder.svg';img.alt='Vehicle illustration';};});window.VectaVehicleImage?.mount?.().catch(()=>{});}
 function render(){
  enableAccountTabs(true);
  const current=[...(garage.current||[])].sort((a,b)=>String(a.date||'9999').localeCompare(String(b.date||'9999')));
  const first=current.find(booking=>booking.portal_url);
  if(automaticBooking||!bookingFrame.getAttribute('src')){
   const identity=first&&(first.id||[first.registration,first.date,first.visit_label].join('|'));
   if(first&&identity!==automaticBooking&&openBooking(first.portal_url.split('#')[1]))automaticBooking=identity;
   if(!first&&automaticBooking){
    automaticBooking='';
    bookingFrame.removeAttribute('src');
    $('currentBooking').hidden=true;
   }
  }
  const hasDetail=Boolean(bookingFrame.getAttribute('src'));
  $('currentBookings').hidden=!current.length||(current.length===1&&Boolean(automaticBooking));
  $('noBooking').hidden=hasDetail||current.length>0;
  $('bookingList').innerHTML=current.map(b=>'<p>'+plate(b.registration)+' · '+esc(date(b.date))+' · '+esc(b.visit_label||b.work||'Booked')+(b.portal_url?' <a class="inlineLink" href="/app/home'+esc(b.portal_url.slice(b.portal_url.indexOf('#')))+'">View booking &amp; messages →</a>':'')+'</p>').join('');

  $('signedin').hidden=false;$('signin').hidden=true;$('accountFooter').hidden=false;$('vehicleCount').textContent='('+garage.vehicles.length+')';$('greeting').textContent=garage.profile?.name?'Welcome back, '+garage.profile.name.split(' ')[0]+'.':'Your cars, bookings and reminders, together.';
  $('profileName').value=garage.profile?.name||'';$('profilePhone').value=garage.profile?.phone||'';const contactSelect=$('profileContact');
  if(contactSelect){const preference=garage.profile?.contact_preference||'WhatsApp';for(const option of contactSelect.options)option.selected=option.value===preference;}
  $('profileEmail').textContent='Verified email: '+garage.email;
  for(const [id,mode] of [['vehicleGrid','garage'],['bookingCars','book'],['historyCars','history']])$(id).innerHTML=garage.vehicles.length?garage.vehicles.map(v=>carCard(v,mode)).join(''):'<div class="empty"><h2>Add your first car</h2><p>Add your cars to manage reminders, make bookings and keep your paperwork together.</p><button class="primary" data-add>＋ Add car</button></div>';
  $('suggestions').innerHTML=garage.suggestions?.length?'<p class="small">Cars from your verified booking history — add the ones you still look after:</p>'+garage.suggestions.map(v=>'<button class="quiet" data-suggest="'+esc(v.registration)+'">＋ '+esc(v.registration)+'</button>').join(''):'';
  selectedCar=Math.min(selectedCar,Math.max(0,garage.vehicles.length-1));$('carDots').innerHTML=garage.vehicles.map((v,i)=>'<button aria-label="Show '+esc(v.registration)+'" data-car-index="'+i+'"></button>').join('');requestAnimationFrame(()=>{const card=$('vehicleGrid').children[selectedCar];if(card)$('vehicleGrid').scrollLeft=card.offsetLeft-$('vehicleGrid').children[0].offsetLeft;carouselState();});renderPortalHero();mountImages();
 }
 async function refresh(){const fresh=await api('garage-status');if(garage&&garage.email!==fresh.email){loyaltyGeneration++;loyaltyAccepted=++loyaltyRequest;loyalty=null;requestedCredit=0;const field=$('bookingCreditAmount');if(field)field.value='';$('rewardsContent')?.replaceChildren();}garage=fresh;render();renderLoyalty();await refreshLoyalty().catch(()=>{if(!garage||loyalty)return;$('loyaltyAmount').textContent='—';$('loyaltyLabel').textContent='Balance unavailable';});}
 function selectTab(name){currentTab=name;for(const view of document.querySelectorAll('.view'))view.hidden=view.id!=='view-'+name;document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===name);if(b.dataset.tab===name)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});renderPortalHero();}
 async function tab(name){if(!garage)return;const changed=currentTab!==name;selectTab(name);$('viewLoyalty').hidden=name==='rewards';renderLoyalty();if(changed){window.scrollTo?.({top:0,behavior:'instant'});if(name==='garage')requestAnimationFrame(()=>{const grid=$('vehicleGrid'),first=grid.children[0],selected=grid.children[selectedCar];if(first&&selected)grid.scrollLeft=selected.offsetLeft-first.offsetLeft;carouselState();});}if(name==='current'&&passiveRefreshPending)await passiveResume();if(name==='documents')await documentsPage();if(name==='rewards')await rewards();if(name==='book'&&!prefill&&garage.vehicles.length===1)await startBooking(garage.vehicles[0].id);}
 function carouselState(){if(currentTab!=='garage')return;const grid=$('vehicleGrid'),width=grid.clientWidth+18;selectedCar=Math.max(0,Math.min((garage?.vehicles.length||1)-1,Math.round(grid.scrollLeft/width)));$('carouselLabel').textContent=garage?.vehicles.length>1?'Swipe to change cars · '+(selectedCar+1)+' of '+garage.vehicles.length:'Your car, at a glance';$('previousCar').disabled=selectedCar===0;$('nextCar').disabled=selectedCar>=(garage?.vehicles.length||1)-1;document.querySelectorAll('[data-car-index]').forEach((b,i)=>{b.classList.toggle('active',i===selectedCar);b.setAttribute('aria-pressed',String(i===selectedCar));});renderPortalHero();}
 function scrollCar(index){const grid=$('vehicleGrid'),card=grid.children[index];if(card)grid.scrollTo({left:card.offsetLeft-grid.children[0].offsetLeft,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
 $('vehicleGrid').addEventListener('scroll',carouselState,{passive:true});$('previousCar').onclick=()=>scrollCar(selectedCar-1);$('nextCar').onclick=()=>scrollCar(selectedCar+1);$('vehicleGrid').onkeydown=e=>{if(e.target!==$('vehicleGrid'))return;if(e.key==='ArrowRight'){e.preventDefault();scrollCar(selectedCar+1);}if(e.key==='ArrowLeft'){e.preventDefault();scrollCar(selectedCar-1);}};
 function modal(html){modalVersion++;$('modalBody').innerHTML=html;message('',true);$('modal').showModal();mountImages();return modalVersion;}
 $('modalClose').onclick=()=>{$('modal').close();modalVersion++;};$('modal').addEventListener('cancel',()=>modalVersion++);
 function addCar(reg=''){
  modal('<span class="eyebrow">YOUR VEHICLES</span><h2>Add car</h2><p>We’ll look up public MOT and tax information. Private bookings and documents are only shown when they belong to your verified email.</p><form id="addForm"><label>Registration<input name="registration" autocomplete="off" autocapitalize="characters" maxlength="12" value="'+esc(reg)+'" placeholder="AB12 CDE" required></label><label>Nickname (optional)<input name="nickname" maxlength="60" placeholder="e.g. My daily drive"></label><button class="primary" type="submit">Add to my garage</button></form>');
  $('addForm').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{const f=new FormData(e.target);await api('garage-add',{registration:f.get('registration'),nickname:f.get('nickname')});await refresh();$('modal').close();if(currentTab==='documents')await documentsPage();},{modal:true});};
 }
 function editInsuranceDate(id){
  const v=garage?.vehicles.find(car=>car.id===id);if(!v)return;
  const version=modal(plate(v.registration)+'<h2>Insurance renewal date</h2><form id="insuranceDateForm"><label for="insuranceRenewalDate">Renewal date (optional)<input id="insuranceRenewalDate" type="date" name="insurance_due" value="'+esc(v.insurance_due||'')+'" min="1900-01-01" max="2200-12-31"></label><button class="primary" type="submit">Save date</button></form>');
  $('insuranceDateForm').onsubmit=e=>{e.preventDefault();const field=$('insuranceRenewalDate');if(!field.reportValidity())return;const due=field.value;
   run(e.submitter,async()=>{const saved=await api('garage-insurance-date',{vehicle_id:id,insurance_due:due});const car=garage?.vehicles.find(car=>car.id===id);if(!car)return;car.insurance_due=saved.insurance_due;render();if(modalVersion===version&&$('modal').open){$('modal').close();message('Insurance renewal date saved.');$('vehicleGrid').querySelectorAll('[data-insurance-date]').forEach(b=>{if(b.dataset.insuranceDate===id)b.focus({preventScroll:true});});}},{modal:true});};
 }
 function details(id,dueField){const v=garage.vehicles.find(v=>v.id===id);if(!v)return;
  const version=modal(plate(v.registration)+'<h2 style="margin-top:16px">'+esc(v.nickname||v.vehicle_data?.vehicle||'Your car')+'</h2>'+carArt(v)+'<div class="detailActions"><button class="primary" data-book="'+v.id+'">New booking</button><button class="quiet" data-history="'+v.id+'">History & documents</button></div><form id="vehicleForm" class="formGrid"><label>Nickname<input name="nickname" value="'+esc(v.nickname)+'" maxlength="60"></label>'+'<label>NEVOS vehicle<select name="nevos_vehicle"><option value="" '+(!v.nevos_vehicle?'selected':'')+'>Not set</option><option value="yes" '+(v.nevos_vehicle==='yes'?'selected':'')+'>Yes</option><option value="no" '+(v.nevos_vehicle==='no'?'selected':'')+'>No</option></select></label>'+[['mot','MOT due'],['tax','Tax due'],['service',v.service_booked?'Service booked':'Annual service due'],['insurance','Insurance due (optional)']].map(([k,n])=>'<label>'+n+'<input type="date" name="'+k+'_due" value="'+esc(v[k+'_due']||'')+'" min="1900-01-01" max="2200-12-31"'+(k==='service'&&v.service_automatic?' readonly':'')+'></label>').join('')+(annualServiceMileage(v)?'<p class="fullRow serviceMileageDetail">Annual service due at <strong>'+esc(annualServiceMileage(v))+'</strong>'+(v.service_booked?'':' · whichever comes first')+'</p>':'')+'<label class="fullRow"><input id="serviceAutomatic" name="service_automatic" type="checkbox" '+(v.service_automatic?'checked':'')+'> Use my Vecta service bookings automatically</label><p class="small">Your booked service date appears here. Once completed, your next annual reminder is 12 months after that visit. Untick above to enter a date for servicing elsewhere. Your manufacturer’s mileage schedule still applies.</p><label class="fullRow"><input name="reminders" type="checkbox" '+(v.reminders?'checked':'')+'> Remind me about this car</label><p class="small">Reminders at 30 days, 7 days, 1 day and when due. MOT/tax last checked: '+esc(v.checked_at?date(v.checked_at):'Not yet available')+'.'+(v.vehicle_data?.mot_date_source&&!v.mot_manual?' MOT: '+esc(v.vehicle_data.mot_date_source)+'.':'')+'</p>'+ (v.email_reminders_revision?'<label class="fullRow"><input name="email_reminders" type="checkbox" '+(v.email_reminders_consented_at?'checked':'')+'> Email me MOT and service reminders if I don’t have phone alerts enabled.</label>':'')+'<button class="primary fullRow" type="submit">Save dates & preferences</button></form><section id="insurancePanel" class="insurancePanel" aria-label="Insurance document"></section><div class="detailActions"><button class="quiet" id="refreshCar">Refresh MOT & tax</button><button class="textButton danger" id="removeCar">Remove from my garage</button></div>');
  const form=$('vehicleForm'),automatic=$('serviceAutomatic');
  const focusDate=field=>{field.focus({preventScroll:true});field.closest('label')?.scrollIntoView({block:'center'});};
  automatic.onchange=e=>{form.elements.service_due.readOnly=e.target.checked;if(dueField==='service'&&!e.target.checked)focusDate(form.elements.service_due);};
  if(['mot','tax','service'].includes(dueField))focusDate(dueField==='service'&&automatic.checked?automatic:form.elements[dueField+'_due']);
  $('vehicleForm').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{const f=new FormData(e.target),values=Object.fromEntries(f);delete values.email_reminders;await api('garage-save',{vehicle_id:id,...values,reminders:f.has('reminders'),service_automatic:f.has('service_automatic'),...(v.email_reminders_revision&&f.has('email_reminders')!==!!v.email_reminders_consented_at?{email_reminders:f.has('email_reminders'),email_reminders_revision:v.email_reminders_revision}:{})});await refresh();if(modalVersion===version&&$('modal').open){details(id);message('Your dates and preferences are saved.',true);}else message('Your dates and preferences are saved.');},{modal:true,modalGuard:version});};
  insurancePanel(v);
  $('refreshCar').onclick=e=>run(e.currentTarget,async()=>{await api('garage-refresh',{vehicle_id:id});await refresh();details(id);message('MOT and tax information refreshed. Dates you entered yourself are preserved.',true);},{modal:true});
  $('removeCar').onclick=()=>{modal('<h2>Remove '+esc(v.registration)+'?</h2><p>This removes the car, its reminders and its insurance photo from your portal. Vecta’s workshop records are kept. You can add the car again later.</p><button id="confirmRemove" class="primary">Remove car</button>');$('confirmRemove').onclick=e=>run(e.currentTarget,async()=>{await api('garage-remove',{vehicle_id:id});await refresh();$('modal').close();},{modal:true});};
 }
 async function insuranceImage(file){
  if(!file||!file.size||file.size>25000000)throw Error('Choose a photo smaller than 25 MB.');
  if(file.type&&!file.type.startsWith('image/'))throw Error('Choose a photograph of your insurance document.');
  const url=URL.createObjectURL(file),img=new Image();
  try{await new Promise((resolve,reject)=>{img.onload=resolve;img.onerror=()=>reject(Error('This photo could not be opened. Try a JPEG, PNG or take a new photo.'));img.src=url;});
   const scale=Math.min(1,2400/Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   let result;for(const quality of [.88,.78,.65,.5]){result=canvas.toDataURL('image/jpeg',quality);if(result.length<=2400023)return result;}throw Error('This photo is too large. Try a closer photograph of the document.');
  }finally{URL.revokeObjectURL(url);}
 }
 function insurancePanel(v){
  const version=modalVersion,here=()=>version===modalVersion&&$('modal').open;
  $('insurancePanel').innerHTML='<span class="eyebrow">OPTIONAL</span><h2>Insurance document</h2><p>Keep a photo with this car. Only your signed-in account can open it. Manage the renewal date in Vehicles.</p>'+(v.insurance_uploaded_at?'<p class="insuranceSaved">Photo saved · '+esc(date(v.insurance_uploaded_at))+'</p><div class="detailActions"><button type="button" class="quiet" id="viewInsurance">View photo</button><button type="button" class="textButton danger" id="removeInsurance">Remove photo</button></div><div id="insurancePhoto"></div>':'')+'<div class="insuranceActions"><button type="button" class="quiet" id="cameraInsurance">Take photo</button><button type="button" class="quiet" id="chooseInsurance">'+(v.insurance_uploaded_at?'Replace photo':'Upload photo')+'</button></div><input id="insuranceCamera" type="file" accept="image/*" capture="environment" hidden><input id="insuranceFile" type="file" accept="image/*" hidden><p class="small">One photo per car. Uploading a replacement removes the previous photo. The renewal date is not read automatically.</p>';
  let busy=false;
  const upload=async file=>{if(!file||busy)return;busy=true;const buttons=[...$('insurancePanel').querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);message('Preparing your insurance photo…',true);try{const image=await insuranceImage(file);message('Saving your insurance photo…',true);await api('garage-insurance-upload',{vehicle_id:v.id,image});await refresh();if(here()){insurancePanel(garage.vehicles.find(car=>car.id===v.id));message('Insurance photo saved.',true);}}catch(error){if(here())message(error.message,true);}finally{busy=false;buttons.forEach(b=>b.disabled=false);}};
  $('cameraInsurance').onclick=()=>$('insuranceCamera').click();$('chooseInsurance').onclick=()=>$('insuranceFile').click();
  for(const id of ['insuranceCamera','insuranceFile'])$(id).onchange=e=>{const file=e.target.files?.[0];e.target.value='';upload(file);};
  if(v.insurance_uploaded_at){
   $('viewInsurance').onclick=e=>run(e.currentTarget,async()=>{const data=await api('garage-insurance-view',{vehicle_id:v.id});if(!here())return;const img=document.createElement('img');img.alt='Your insurance document';img.src='data:image/jpeg;base64,'+data.base64;$('insurancePhoto').replaceChildren(img);},{modal:true});
   $('removeInsurance').onclick=e=>{if(!confirm('Remove this insurance photo? Your renewal date will stay saved.'))return;run(e.currentTarget,async()=>{await api('garage-insurance-remove',{vehicle_id:v.id});await refresh();if(here()){insurancePanel(garage.vehicles.find(car=>car.id===v.id));message('Insurance photo removed. Your renewal date is unchanged.',true);}},{modal:true});};
  }
 }
 function bookingRows(bookings){return bookings.map(b=>'<article class="historyItem"><small>'+esc(date(b.date))+' · '+esc(b.visit_label||String(b.status||'').replaceAll('_',' '))+'</small><h3>'+esc(b.work||'Workshop visit')+'</h3>'+(b.portal_url?'<a class="inlineLink" href="'+esc(b.portal_url)+'">Open booking & messages →</a>':'')+(b.documents||[]).map(d=>'<button class="quiet" data-document="'+esc(d.id)+'" data-type="'+esc(d.type)+'">↓ '+esc(d.label)+'</button>').join('')+(!(b.documents||[]).length?'<p class="small">No downloadable paperwork is available for this visit yet.</p>':'')+'</article>').join('');}
 function motHistory(v){
  const tests=v.vehicle_data?.mot_tests||[];
  return '<h2>MOT history & advisories</h2><p class="small">Public MOT records · last checked '+esc(v.checked_at?date(v.checked_at):'not yet')+'. Historical advisories do not confirm the car’s current condition.</p><a class="quiet" target="_blank" rel="noopener noreferrer" href="https://www.gov.uk/replacing-lost-damaged-mot-certificate">↓ Download MOT certificates — GOV.UK</a><p class="small">The official service may ask for the 11-digit number from your V5C log book.</p>'+(tests.length?tests.map(t=>'<details class="motItem"><summary><strong>'+esc(date(t.date))+' · '+esc(t.result)+'</strong><small>'+esc(t.mileage)+' '+esc(t.unit)+'</small></summary>'+(t.defects?.length?'<ul>'+t.defects.map(d=>'<li><strong>'+esc(d.type)+(d.dangerous?' · DANGEROUS':'')+'</strong> — '+esc(d.text)+'</li>').join('')+'</ul>':'<p class="small">No advisories or defects listed for this test.</p>')+'</details>').join(''):'<p>MOT history is not available yet. Refresh MOT & tax from Manage car, then try again.</p>');
 }
 async function documentsPage(){
  const cars=$('documentCars'),body=$('vehicleDocuments');
  const previous=$('documentVehicle')?.value;
  if(!garage.vehicles.length){
   cars.innerHTML='<p>Add your car to view its documents.</p><button class="primary" data-add>Add car</button>';
   body.replaceChildren();
   return;
  }
  cars.innerHTML='<label>Vehicle<select id="documentVehicle">'+garage.vehicles.map(v=>'<option value="'+esc(v.id)+'">'+esc(v.registration)+'</option>').join('')+'</select></label>';
  const select=$('documentVehicle');
  if(garage.vehicles.some(v=>v.id===previous))select.value=previous;
  async function show(){
   const v=garage.vehicles.find(car=>car.id===select.value);
   if(!v)return;
   body.innerHTML='<section class="panel"><h2>Road tax</h2><p>'+esc(/sorn/i.test(v.vehicle_data?.tax_status||'')&&!v.tax_manual?'SORN':v.tax_due?'Due '+date(v.tax_due):'Date unavailable')+'</p></section><section class="panel"><h2>Insurance document</h2><button class="quiet" id="documentInsurance">'+(v.insurance_uploaded_at?'View or replace photo':'Upload insurance photo')+'</button></section><section class="panel"><h2>Invoices and service sheets</h2><div id="documentList"></div><p id="paperworkStatus" class="status" role="status" aria-live="polite"></p><button class="quiet" id="loadPaperwork">Show paperwork</button></section><section class="panel">'+motHistory(v)+'</section>';
   $('documentInsurance').onclick=()=>{
    modal(plate(v.registration)+'<section id="insurancePanel"></section>');
    insurancePanel(garage.vehicles.find(car=>car.id===v.id));
   };
   const list=$('documentList'),more=$('loadPaperwork'),status=$('paperworkStatus');
   let offset=0,found=false;
   async function load(){
    if(more.disabled||!list.isConnected)return;
    more.disabled=true;status.textContent='';
    more.textContent=offset?'Loading older visits…':'Loading paperwork…';
    try{
     const result=await api('garage-history',{vehicle_id:v.id,offset});
     if(!list.isConnected)return;
     for(const booking of result.bookings||[]){
      for(const doc of booking.documents||[]){
       found=true;
       const button=document.createElement('button');
       button.className='quiet';button.textContent=doc.label+' · '+date(doc.date||booking.date);
       const row=document.createElement('div'),feedback=document.createElement('p');
       row.className='documentDownload';feedback.className='status';feedback.setAttribute('role','status');
       const label=button.textContent;
       button.onclick=async()=>{
        if(button.disabled||!row.isConnected)return;
        button.disabled=true;feedback.textContent='';button.textContent='Preparing PDF…';
        let retry=false;
        try{
         const pdf=await api('garage-document',{vehicle_id:v.id,document_id:doc.id,type:doc.type});
         if(!row.isConnected)return;
         savePdf(pdf,false,feedback);
        }catch(error){
         if(!row.isConnected)return;
         retry=true;
         feedback.textContent=error.name==='TimeoutError'?'Preparing this PDF took too long.':!navigator.onLine?'Connect to the internet to download this PDF.':'We couldn’t download this PDF.';
        }finally{button.textContent=retry?'Try again: '+label:label;button.disabled=false;}
       };
       row.append(button,feedback);list.append(row);
      }
     }
     offset=result.next_offset;
     more.hidden=offset==null;
     more.textContent='Load older visits';
     if(!found)list.textContent=more.hidden?'No invoices or service sheets available.':'No paperwork in these visits.';
     else if(list.firstChild?.nodeType===3)list.firstChild.remove();
    }catch(error){
     if(!list.isConnected)return;
     status.textContent=error.name==='TimeoutError'?'Loading paperwork took too long.':!navigator.onLine?'Connect to the internet to load your paperwork.':offset?'We couldn’t load older visits.':'We couldn’t load your paperwork.';
     more.textContent='Try again';
    }finally{more.disabled=false;}
   }
   more.onclick=load;
   await load();
  }
  select.onchange=()=>run(null,show);
  await show();
 }
 async function history(id){const v=garage.vehicles.find(v=>v.id===id);if(!v)return;historyVehicle=v;const version=modal(plate(v.registration)+'<h2 style="margin-top:16px">History & documents</h2><p>Loading your verified bookings…</p>');const data=await api('garage-history',{vehicle_id:id});if(version!==modalVersion||!$('modal').open)return;let historyOffset=data.next_offset;
  $('modalBody').innerHTML=plate(v.registration)+'<h2 style="margin-top:16px">History & documents</h2><p class="small">Only bookings linked to '+esc(garage.email)+' are shown. For older records under a different email, contact Vecta.</p><button class="primary" id="downloadHistory">↓ Download full history report</button><p class="small">Includes all available bookings under your verified email and the MOT history currently held for this car. Download individual paperwork below.</p><div id="bookingsHistory">'+(data.bookings.length?bookingRows(data.bookings):'<p>No bookings linked to your verified email for this car yet.</p>')+'</div><button class="quiet" id="olderHistory" '+(historyOffset===null?'hidden':'')+'>Load older bookings</button><div class="divider"></div>' + motHistory(v);
  $('downloadHistory').onclick=e=>run(e.currentTarget,async()=>{const report=await api('garage-history-report',{vehicle_id:id});savePdf(report);},{modal:true});
  const list=$('bookingsHistory'),more=$('olderHistory');
  const active=()=>version===modalVersion&&$('modal').open&&list.isConnected&&more.isConnected;
  more.onclick=async()=>{
   if(more.disabled||historyOffset===null||!active())return;
   more.disabled=true;message('',true);
   try{
    const old=await api('garage-history',{vehicle_id:id,offset:historyOffset});
    if(!active())return;
    list.insertAdjacentHTML('beforeend',bookingRows(old.bookings));historyOffset=old.next_offset;more.hidden=historyOffset===null;
   }catch(error){
    if(active())message(error.name==='TimeoutError'?'This is taking longer than expected. Please try again.':error.message,true);
   }finally{more.disabled=false;}
  };
 }
 async function download(button){const data=await api('garage-document',{vehicle_id:historyVehicle.id,document_id:button.dataset.document,type:button.dataset.type});savePdf(data);}
 function savePdf(data,inModal=true,feedback=null){const bytes=Uint8Array.from(atob(data.base64),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=data.filename;a.rel='noopener';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);const ready='Your PDF is ready. Check your phone’s downloads or share menu.';if(feedback)feedback.textContent=ready;else message(ready,inModal);}
 async function startBooking(id){const v=garage.vehicles.find(v=>v.id===id);if(!v)return;
  if(prefill&&!confirm('Start a new booking for this car? Any unfinished booking in this page will be discarded.'))return;
  const data=await api('garage-booking-prefill',{vehicle_id:id});prefill=data;bookingTotal=null;requestedCredit=0;$('modal').close();await tab('book');$('bookingCars').hidden=true;$('bookingHost').hidden=false;$('bookingChange').hidden=false;$('bookingSelected').innerHTML=plate(v.registration)+' '+esc(v.nickname||v.vehicle_data?.vehicle||'Your car');$('bookingIntro').textContent='Choose your work and date. We’ve filled in your details.';
  const url='/booking?app=1&reg='+encodeURIComponent(v.registration);$('bookingFallback').href=url;$('bookingFrame').src=url;
 }
 async function rememberNevos(data){
  const selected=prefill,reg=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  if(!selected?.vehicle_id||reg(data.registration)!==reg(selected.registration)||!['yes','no'].includes(data.nevos_vehicle))return;
  try{
   await api('garage-nevos-save',{vehicle_id:selected.vehicle_id,nevos_vehicle:data.nevos_vehicle});
   if(prefill!==selected)return;
   selected.nevos_vehicle=data.nevos_vehicle;
   const car=garage?.vehicles.find(v=>v.id===selected.vehicle_id);if(car)car.nevos_vehicle=data.nevos_vehicle;
  }catch(error){if(prefill===selected)message('Your NEVOS answer applies to this booking, but could not be saved. You can save it in Manage car.');}
 }
 // No names, email addresses, telephone numbers or session tokens in iframe URLs.
 // Only the selected same-origin booking frame can receive the verified prefill.
 window.addEventListener('message',event=>{
  if(event.origin!==location.origin)return;
  if(event.source===bookingFrame.contentWindow&&event.data?.type==='vecta-loyalty-updated'){
   void refreshLoyalty().catch(()=>{});return;
  }
  if(event.source!==$('bookingFrame').contentWindow||!prefill)return;
  if(event.data?.type==='vecta-booking-back-to-vehicles'&&currentTab==='book'){
   if(!confirm('Return to your vehicles? Any unfinished booking on this page will be discarded.'))return;
   resetBooking();
   void tab('garage').then(()=>$('vehicleGrid').focus({preventScroll:true}));return;
  }
  if(event.data?.type==='vecta-nevos-choice')void rememberNevos(event.data);if(event.data?.type==='vecta-booking-ready')event.source.postMessage({type:'vecta-garage-prefill',...prefill},location.origin);if(event.data?.type==='vecta-booking-total'){const data=event.data,reg=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');if(reg(data.registration)===reg(prefill.registration)&&Number.isSafeInteger(data.pence)&&data.pence>=0&&typeof data.pending==='boolean'){bookingTotal={pence:data.pence,pending:data.pending,tyres:Number.isSafeInteger(data.tyre_pence)&&data.tyre_pence>=0&&data.tyre_pence<=data.pence?data.tyre_pence:null,eligible:Number.isSafeInteger(data.eligible_pence)&&data.eligible_pence>=0&&data.eligible_pence<=data.pence?data.eligible_pence:null};renderLoyalty();}}if(event.data?.type==='vecta-booking-confirmed'){
  const selected=bookingCreditIneligible()?0:requestedCredit,request_id=event.data.request_id;requestedCredit=0;const field=$('bookingCreditAmount');if(field)field.value='';
  message('Booking request received. We’ll email you when the workshop confirms.');
  void (async()=>{
   if(selected&&request_id){
    try{const r=await api('garage-loyalty-receipt',{request_id,pence:selected});message(money(r.held_pence)+' reserved for this booking.');}
    catch(error){message('Booking saved. Open it to apply the bonus: '+error.message);}
   }
   await refresh();
  })().catch(()=>{});
 }});
 function resetBooking(){prefill=null;bookingTotal=null;requestedCredit=0;renderLoyalty();$('bookingFrame').removeAttribute('src');$('bookingCars').hidden=false;$('bookingHost').hidden=true;$('bookingChange').hidden=true;$('bookingIntro').textContent='Choose your car. We’ll fill in your saved details.';}
 $('bookingChange').onclick=()=>{if(confirm('Change car? This will discard the unfinished booking in this page.'))resetBooking();};
 const money=pence=>new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(pence/100);
 function loyaltyNote(data){if(data.redemption_enabled)return money(data.reserved_pence)+' reserved · '+money(data.spent_pence)+' used';return data.active?'Bonus on eligible paid work since '+date(data.starts_on)+'. Bonus redemption is not enabled yet.':data.starts_on?'Earning starts '+date(data.starts_on)+'.':'Earning starts when the app launches. Previous spending is not included.';}
 // The form owns scrolling while booking. Keep its viewport stable and leave
 // native dialogs inside that viewport, including when the phone keyboard opens.
 function bookingViewport(){
  if(!document.body.classList.contains('bookingActive'))return;
  const viewport=window.visualViewport;
  if(viewport?.height){document.body.style.setProperty('--booking-viewport-height',Math.round(viewport.height)+'px');document.body.style.setProperty('--booking-viewport-top',Math.round(viewport.offsetTop||0)+'px');}
 }
 function bookingLayout(active){
  const previous=document.body.classList.contains('bookingActive');
  document.body.classList.toggle('bookingActive',Boolean(active));
  if(active)bookingViewport();
  else if(previous){document.body.style.removeProperty('--booking-viewport-height');document.body.style.removeProperty('--booking-viewport-top');window.scrollTo?.({top:0,behavior:'instant'});}
 }
 window.visualViewport?.addEventListener('resize',bookingViewport);
 window.visualViewport?.addEventListener('scroll',bookingViewport);
 function bookingCreditIneligible(){return bookingTotal?.pence>0&&!bookingTotal.pending&&bookingTotal.eligible===0;}
 function paintCheckoutCredit(){
  const label=$('bookingCreditEstimate');
  if(!label)return;
  label.textContent='';
  if(bookingCreditIneligible()){label.textContent='You can earn loyalty credit on an MOT, but cannot use it on an MOT-only booking.';return;}
  if(!requestedCredit)return;
  if(!bookingTotal||bookingTotal.pending||bookingTotal.eligible===null||bookingTotal.tyres===null||!globalThis.VectaLoyaltyRates){
   label.textContent='Your bonus estimate will update when the price is known.';return;
  }
  const proposed=Math.min(requestedCredit,Math.max(0,bookingTotal.eligible-1));
  if(!proposed){label.textContent='This work is not eligible for a loyalty discount.';return;}
  label.textContent='Estimated '+money(globalThis.VectaLoyaltyRates.bonusPence(bookingTotal.pence,bookingTotal.tyres,bookingTotal.pence-proposed))+' back if '+money(proposed)+' credit is applied.';
 }
 function renderBookingCredit(active){
  if(!$('bookingHost'))return;
  let panel=$('bookingCredit');
  if(!active||!loyalty?.redemption_enabled||!loyalty.available_pence){if(panel)panel.hidden=true;return;}
  if(!panel){
   panel=document.createElement('label');panel.className='small';panel.id='bookingCredit';
   panel.style.cssText='display:flex;flex:none;flex-wrap:wrap;gap:4px 8px;align-items:center;margin:0 0 8px';
   panel.innerHTML='<span>Use bonus (£)</span><input id="bookingCreditAmount" type="number" inputmode="decimal" min="0" step="0.01" placeholder="Optional" style="width:110px;max-width:50%;padding:6px"><span id="bookingCreditEstimate" role="status" style="flex-basis:100%"></span>';
   $('bookingFrame').before(panel);
   $('bookingCreditAmount').oninput=e=>{const value=Math.round(Number(e.target.value)*100);requestedCredit=value>0&&value<=loyalty.available_pence?value:0;paintCheckoutCredit();};
  }
  panel.hidden=false;
  const field=$('bookingCreditAmount');field.max=(loyalty.available_pence/100).toFixed(2);
  field.disabled=bookingCreditIneligible();
  if(field.disabled){requestedCredit=0;field.value='';}
  if(document.activeElement!==field)field.value=requestedCredit?(requestedCredit/100).toFixed(2):'';paintCheckoutCredit();
 }
 function renderLoyalty(){
  if(!garage)return;
  const booking=currentTab==='book'&&prefill;
  bookingLayout(booking);renderBookingCredit(booking);
  $('viewLoyalty').textContent='Details';
  if(loyalty?.redemption_enabled){
   $('loyaltyAmount').textContent=money(loyalty.available_pence);
   $('loyaltyLabel').textContent='Available to spend';
   return;
  }
  const pending=loyalty?.pending_bookings||[];
  if(pending.length&&!loyalty?.earned_bonus_pence){
   $('loyaltyAmount').textContent=money(pending.reduce((total,b)=>total+b.bonus_pence,0));
   $('loyaltyLabel').textContent='Pending invoice payment';
   return;
  }
  $('loyaltyAmount').textContent=loyalty?money(loyalty.earned_bonus_pence):'—';
  $('loyaltyLabel').textContent=loyalty?'Bonus earned':'Checking balance…';
 }
 async function refreshLoyalty(){
  const request=++loyaltyRequest,expectedSession=session,expectedAccount=garage?.email,generation=loyaltyGeneration;
  if(!expectedSession||!expectedAccount)return loyalty;
  const stillCurrent=()=>Boolean(garage&&session===expectedSession&&garage.email===expectedAccount&&loyaltyGeneration===generation);
  let data;
  try{data=await api('garage-rewards',{expected_account_email:expectedAccount},stillCurrent);}
  catch(error){if(!stillCurrent()&&error.status!==401)return loyalty;if(stillCurrent()&&request<loyaltyAccepted&&error.status!==401)return loyalty;throw error;}
  if(!stillCurrent()||request<loyaltyAccepted)return loyalty;
  const amount=value=>Number.isSafeInteger(value)&&value>=0;
  if(data?.account_email!==undefined&&data.account_email!==expectedAccount)throw Error('Your sign-in changed. Please reopen your portal.');
  if((expectedSession==='cookie'&&data?.account_email===undefined)||!data||!amount(data.earned_bonus_pence)||!amount(data.paid_spend_pence)||typeof data.redemption_enabled!=='boolean'||(data.redemption_enabled&&!amount(data.available_pence))||!Array.isArray(data.payments)||!Array.isArray(data.pending_bookings))throw Error('We couldn’t load this. Please try again.');
  loyaltyAccepted=request;loyalty=data;
  // A genuinely newer balance may fall. Discard only an over-limit draft, never clamp it silently.
  if(requestedCredit&&(!data.redemption_enabled||requestedCredit>data.available_pence)){requestedCredit=0;const field=$('bookingCreditAmount');if(field)field.value='';}
  renderLoyalty();renderPortalHero();renderRewards(data);return data;
 }
 async function rewards(){await refreshLoyalty();}
 function renderRewards(data){
  if(!$('rewardsContent'))return; // Older cached portal HTML.
  const pending=data.pending_bookings||[];
  const pendingCards=pending.map(b=>'<section class="rewardHero"><span class="loyaltyRate">BOOKING BONUS</span><div class="rewardScore">'+esc(money(b.bonus_pence))+'</div><p>'+(b.basis==='after_credit'?'If '+esc(money(b.credit_pence))+' credit is applied. ':b.basis==='before_credit'?'Before any credit is used. ':'')+'Available when your invoice is paid.</p><small>'+esc(b.registration)+' · '+esc(date(b.date))+'</small></section>').join('');
  const earned='<section class="rewardHero"><span class="loyaltyRate">UP TO 5% BACK</span><small>2.5% on tyres</small><div class="rewardScore">'+esc(money(data.redemption_enabled?data.available_pence:data.earned_bonus_pence))+'</div><p>'+(data.redemption_enabled?'Available to spend':'Total loyalty bonus earned')+'</p><p class="small">'+esc(loyaltyNote(data))+'</p><div class="loyaltySpend"><small>Paid spending included</small><strong>'+esc(money(data.paid_spend_pence))+'</strong></div></section>';
  $('rewardsContent').innerHTML=(pending.length&&!data.earned_bonus_pence&&!data.redemption_enabled?'':earned)+pendingCards+'<section class="panel"><h2>How your bonus adds up</h2><p>£100 on tyres earns £2.50. £100 on other eligible work earns £5.</p><p class="small">'+esc(data.terms)+'</p></section><section class="panel"><h2>Your bonus history</h2>'+(data.payments.length?data.payments.map(payment=>'<article class="loyaltyPayment"><div>'+plate(payment.registration)+'<p>'+esc(date(payment.paid_on))+' · Invoice '+esc(payment.invoice_number||'record')+'</p></div><div><strong>+'+esc(money(payment.bonus_pence))+'</strong><small>From '+esc(money(payment.spend_pence))+' paid</small></div></article>').join(''):'<p>Your paid bookings will appear here when they earn a bonus.</p>')+'</section>';
 }

 const rewardsLanding=new URLSearchParams(window.location?.search).get('tab')==='rewards';
 const registrationLanding=new URLSearchParams(window.location?.search).get('register')==='1';
 let creatingPortal=false,verifiedRegistration=false,portalRetry=null,accessGeneration=0;
 function showAccess(register){
  portalRetry=null;accessGeneration++;
  creatingPortal=register;
  $('emailForm').hidden=register;
  $('registerForm').hidden=!register;
  $('codeForm').hidden=true;
  $('accessTitle').textContent=register?'Create your customer portal':'Sign in to your portal';
  $('accessHelp').textContent=register?'Add your details and your car. You can make your first booking whenever you’re ready.':'Enter your email address to receive a six-digit sign-in code.';
  $('registerSubmit').textContent=verifiedRegistration?'Save details and open my portal':'Email my sign-in code';
  $('registerEmail').readOnly=verifiedRegistration;
  $('existingPortal').hidden=verifiedRegistration;
 }
 function resetAccess(){
  verifiedRegistration=false;
  $('registerForm').reset?.();
  showAccess(registrationLanding);
 }
 $('createPortal').onclick=()=>{showAccess(true);$('registerName').focus();};
 $('existingPortal').onclick=()=>{showAccess(false);$('email').focus();};
 async function sendCode(email){
  portalRetry=null;const generation=++accessGeneration;
  const result=await api('garage-sign-in',{email});
  if(generation!==accessGeneration)return;
  challenge=result.challenge;
  $('emailForm').hidden=true;
  $('registerForm').hidden=true;
  $('codeForm').hidden=false;
  $('accessTitle').textContent='Check your email';
  $('accessHelp').textContent='Enter the six-digit code sent to '+email+'.';
  $('code').value='';
  $('code').focus();
  message(result.message);
 }
 function registrationDetails(){
  const name=$('registerName').value.trim(),phone=$('registerPhone').value.trim();
  const registration=$('registerPlate').value.toUpperCase().replace(/\s/g,'');
  if(!name||!/^\+?[\d ()-]{7,40}$/.test(phone))throw Error('Enter your full name and telephone number.');
  if(!/^[A-Z0-9]{2,8}$/.test(registration))throw Error('Enter your vehicle registration, for example AB12 CDE.');
  return {name,phone,registration,contact_preference:$('registerContact').value};
 }
 async function enterPortal(){
  await refresh();await tab(rewardsLanding?'rewards':'current');
  window.scrollTo?.({top:0,behavior:'instant'});
  notificationState();
  portalRetry=null;
 }
 async function finishRegistration(){
  const {registration,...profile}=registrationDetails();
  await api('garage-profile-save',profile);
  try{await api('garage-add',{registration});}
  catch(error){if(error.status!==409||error.message!=='This vehicle is already in your garage.')throw error;}
  await enterPortal();
  resetAccess();
 }
 $('registerForm').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{
  if(verifiedRegistration){await finishRegistration();return;}
  registrationDetails();
  await sendCode($('registerEmail').value.trim());
 });};
 $('emailForm').onsubmit=e=>{e.preventDefault();run(e.submitter,()=>sendCode($('email').value.trim()));};
 $('codeForm').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{
  if(portalRetry&&!creatingPortal&&session&&portalRetry.session===session&&portalRetry.challenge===challenge){await enterPortal();return;}
  portalRetry=null;const generation=accessGeneration;
  const data=await api('garage-verify',{challenge,code:$('code').value});
  if(generation!==accessGeneration)return;
  session=data.session;
  try{localStorage.setItem(key,session);}catch{message('Your browser cannot remember this sign-in. Keep this page open for now.');}
  if(creatingPortal){
   verifiedRegistration=true;
   try{await finishRegistration();}
   catch(error){if(session){showAccess(true);$('accessHelp').textContent='Your email is verified. Check your details and save again.';}throw error;}
  }else{portalRetry={session,challenge};await enterPortal();}
 });};
 $('changeEmail').onclick=()=>{showAccess(creatingPortal);message('');};
 showAccess(registrationLanding);
 $('profileForm').onsubmit=e=>{e.preventDefault();run(e.submitter,async()=>{await api('garage-profile-save',{name:$('profileName').value,phone:$('profilePhone').value,contact_preference:$('profileContact')?.value});await refresh();message('Your details are saved for new bookings.');});};
 $('viewLoyalty').onclick=e=>{if(garage)run(e.currentTarget,()=>{const opened=tab('rewards');$('rewardsTitle')?.focus({preventScroll:true});return opened;});else{if($('signin').hidden)return;let target='email';if(!$('codeForm').hidden)target='code';else if(verifiedRegistration||$('registerSubmit').disabled)target='registerName';else if(creatingPortal)showAccess(false);const input=$(target),sticky=document.querySelector('.portalSticky');const offset=sticky?.offsetHeight||0;input.focus({preventScroll:true});window.scrollTo({top:Math.max(0,window.scrollY+input.getBoundingClientRect().top-offset-16),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}};
 $('addCar').onclick=()=>addCar();
 document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.carIndex!==undefined)scrollCar(Number(b.dataset.carIndex));if(b.dataset.tab)run(b,()=>tab(b.dataset.tab));if(b.dataset.add!==undefined)addCar();if(b.dataset.suggest)addCar(b.dataset.suggest);if(b.dataset.detail)details(b.dataset.detail,b.dataset.dueField);if(b.dataset.insuranceDate)editInsuranceDate(b.dataset.insuranceDate);if(b.dataset.book)run(b,()=>startBooking(b.dataset.book),{modal:$('modal').open});if(b.dataset.history)run(b,()=>history(b.dataset.history),{modal:true});if(b.dataset.document)run(b,()=>download(b),{modal:true});});
 function connectivity(){$('offline').hidden=navigator.onLine;}
 window.addEventListener('online',()=>{connectivity();if(session){if(standalone()&&garage)void passiveResume();else run(null,refresh);}});window.addEventListener('offline',connectivity);connectivity();
 const installLink=$('install'),installTile=$('garageInstallTile');
 if(installTile)installTile.hidden=standalone();
 if(installLink)installLink.hidden=standalone();
 window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
 window.addEventListener('appinstalled',()=>{if(installTile)installTile.hidden=true;if(installLink)installLink.hidden=true;installPrompt=null;});
 if(installLink)installLink.onclick=async event=>{
  if(!installPrompt)return;
  event.preventDefault();
  const prompt=installPrompt;installPrompt=null;
  await prompt.prompt();await prompt.userChoice;
 };
 async function registration(){if(!('serviceWorker' in navigator))throw Error('Phone alerts are not supported in this browser.');if(!worker)worker=navigator.serviceWorker.register('/app/service-worker.js',{scope:'/app/',updateViaCache:'none'}).then(async reg=>{if(reg.active)return reg;await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('App setup is taking a little longer. Reopen Vecta to try again.')),20000);const check=()=>{if(reg.active){clearTimeout(timer);resolve();}};reg.installing?.addEventListener('statechange',check);reg.waiting?.addEventListener('statechange',check);check();});return reg;}).catch(error=>{worker=null;throw error;});return worker;}
 async function notificationState(){if(!session)return;if(!('Notification' in window)||!('PushManager' in window)||ios&&!standalone()){$('alerts').disabled=true;$('alertsNote').textContent=phoneAlertSettings||'Phone alerts are unavailable in this browser. You can still view all dates here.';return;}try{const config=await api('garage-push-config');if(!config.enabled){$('alerts').disabled=true;$('alertsNote').textContent='Alerts are disabled on this preview.';return;}const sub=await (await registration()).pushManager.getSubscription();if(sub&&Notification.permission==='granted'){await api('garage-push-subscribe',{subscription:sub.toJSON()});$('alerts').textContent='Turn phone alerts off';$('alerts').dataset.enabled='true';$('alertsNote').textContent='Alerts are enabled on this phone. Each car’s reminder preference is in Manage car.';}else{$('alerts').dataset.enabled='false';$('alerts').textContent='Enable phone alerts';$('alertsNote').textContent=phoneAlertSettings||(Notification.permission==='denied'?'Notifications are blocked. Allow them in your phone’s settings to receive alerts.':'Your phone will ask for permission. Due dates remain available here either way.');}}catch(error){$('alertsNote').textContent=error.message;}}
 $('alerts').onclick=e=>run(e.currentTarget,async()=>{const permissionPromise=$('alerts').dataset.enabled==='true'?null:Notification.requestPermission();const reg=await registration(),existing=await reg.pushManager.getSubscription();if($('alerts').dataset.enabled==='true'&&existing){await api('garage-push-unsubscribe',{subscription:existing.toJSON()});await existing.unsubscribe();await notificationState();return;}const permission=await permissionPromise;if(permission!=='granted'){await notificationState();return;}const config=await api('garage-push-config');if(!config.enabled)throw Error('Alerts are disabled on this preview.');const bytes=Uint8Array.from(atob(config.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));const sub=existing||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});try{await api('garage-push-subscribe',{subscription:sub.toJSON()});}catch(error){if(!existing)await sub.unsubscribe();throw error;}await notificationState();});
 $('signout').onclick=e=>run(e.currentTarget,async()=>{try{const reg=await registration().catch(()=>null),sub=await reg?.pushManager.getSubscription();if(sub){await sub.unsubscribe();await api('garage-push-unsubscribe',{subscription:sub.toJSON()}).catch(()=>{});}}catch{}await api('garage-sign-out');{session='';try{localStorage.removeItem(key);localStorage.removeItem(bookingKey);}catch{}window.history?.replaceState(null,'','/app/home');showSignedOut();message('You have signed out on this device.');}});
 navigator.serviceWorker?.addEventListener('message',event=>{if(event.data?.type==='vecta-customer-update'&&session){if(standalone()&&garage&&!$('modal').open)resumeCurrentBooking();else run(null,refresh);}});
 async function openGarage(){
  const fragment=window.location?.hash?.slice(1);
  if(fragment && fragment!=='open-booking' && openBooking(fragment))return;
  let saved='';try{saved=localStorage.getItem(bookingKey)||'';}catch{}
  if(!session && !rewardsLanding && !registrationLanding && window.location && !standalone() && !new URLSearchParams(window.location.search).has('account') && openBooking(saved))return;
  if(!session && standalone()){
   try{await api('garage-resume');}catch(error){if(error.status!==401)message(error.message);return;}
   session='cookie';
   try{localStorage.setItem(key,session);}catch{}
  }
  if(session){await refresh();if(rewardsLanding)await tab('rewards');await notificationState();}
 }
 function resumeCurrentBooking(){
  if(!standalone()||!garage||$('modal').open)return;
  passiveRefreshPending=false;passiveRefreshGeneration++;
  selectTab('current');
  $('viewLoyalty').hidden=false;
  renderLoyalty();
  window.scrollTo?.({top:0,behavior:'instant'});
  run(null,refresh);
 }
 async function passiveResume(){
  if(!session||!standalone()||!garage)return;
  passiveRefreshPending=true;
  const generation=++passiveRefreshGeneration,expectedSession=session,expectedGarage=garage;
  try{
   const fresh=await api('garage-status');
   if(generation!==passiveRefreshGeneration||session!==expectedSession||garage!==expectedGarage)return;
   if(typeof fresh?.email!=='string'||fresh.email!==expectedGarage.email){
    session='';try{localStorage.removeItem(key);}catch{}showSignedOut();return;
   }
   // Do not replace an active non-Current view, open modal or its unsaved form.
   // A deliberate return to Current retries this deferred refresh.
   if(currentTab!=='current'||$('modal').open)return;
   garage=fresh;passiveRefreshPending=false;render();renderLoyalty();
   await refreshLoyalty().catch(()=>{if(!garage||loyalty)return;$('loyaltyAmount').textContent='—';$('loyaltyLabel').textContent='Balance unavailable';});
  }catch(error){
   if(error.status===401&&!session)message(error.message);
   else if(generation===passiveRefreshGeneration&&session===expectedSession&&garage===expectedGarage&&currentTab==='current'&&!$('modal').open)message(error.name==='TimeoutError'?'This is taking longer than expected. Please try again.':error.message);
  }
 }
 document.addEventListener('visibilitychange',()=>{
  if(document.visibilityState==='visible')void passiveResume();
 });
 run(null,openGarage);
 registration().catch(()=>{});
})();
