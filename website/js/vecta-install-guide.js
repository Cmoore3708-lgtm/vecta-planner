const installMarker='vecta.customer-app.installed.v1';
function vectaAppInstalled(){
 if(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone)return true;
 try{return localStorage.getItem(installMarker)==='yes';}catch{return false;}
}
function updateInstallDisplay(installed=vectaAppInstalled()){
 document.documentElement.classList.toggle('vecta-installed',installed);
 if(installed){
  document.querySelector('dialog#receiptInstallGuide[open]')?.close();
  document.querySelector('section#receiptInstallGuide')?.remove();
 }
}
function rememberVectaInstall(){
 try{localStorage.setItem(installMarker,'yes');}catch{}
 updateInstallDisplay(true);
}
if(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone)rememberVectaInstall();
else updateInstallDisplay();
window.addEventListener('appinstalled',rememberVectaInstall);
window.addEventListener('pageshow',()=>updateInstallDisplay());
window.addEventListener('storage',event=>{if(event.key===installMarker)updateInstallDisplay();});
function renderVectaInstallGuide(container){
 const phone=/android/i.test(navigator.userAgent)?'android':'iphone';
 container.innerHTML=`<h1>How to install the app</h1>
 <img class="guide-photo" src="https://www.vectamotors.co.uk/assets/app-install/vecta-home-screen.jpg" alt="The Vecta app icon on a phone Home Screen">
 <label class="guide-phone">Your phone <select><option value="iphone">iPhone</option><option value="android">Android</option></select></label>
 <p data-install-steps></p>
 <img class="guide-photo" data-install-menu alt="Phone menu and Add to Home Screen instructions">
 <h2><a href="/assets/app-install/vecta-alert-instructions.svg">After installing turn on Vecta alerts</a></h2>
 <p>Open VECTA from your Home Screen, tap <strong>Enable phone alerts</strong>, then tap <strong>Allow</strong> when asked.</p>
 <img class="guide-photo" data-alert-example width="840" height="1050" alt="Example of a VECTA workshop notification">`;
 const example=container.querySelector('[data-alert-example]');
 example.addEventListener('error',()=>{
  example.src='https://www.vectamotors.co.uk/assets/app-install/notification-example.jpg';
 },{once:true});
 example.src='/app/notification-example.webp';
 const alertsLink=container.querySelector('h2 a');
 const dialog=document.createElement('dialog');
 dialog.className='vectaAlertsGuide';
 dialog.setAttribute('aria-label','Turn on Vecta alerts');
 dialog.innerHTML='<form method="dialog"><button type="submit">Close</button></form><img alt="Open VECTA from your Home Screen, tap Enable phone alerts, then tap Allow.">';
 alertsLink.addEventListener('click',event=>{
  if(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || typeof dialog.showModal!=='function')return;
  event.preventDefault();
  if(!dialog.isConnected)document.body.append(dialog);
  dialog.querySelector('img').src=alertsLink.href;
  dialog.showModal();
 });
 const selector=container.querySelector('select');
 const menu=container.querySelector('[data-install-menu]');
 menu.onerror=()=>{
  if(menu.src.endsWith('.webp'))menu.src='https://www.vectamotors.co.uk/assets/app-install/'+selector.value+'-install-steps.jpg';
 };
 function update(){
  const android=selector.value==='android';
  container.querySelector('[data-install-steps]').textContent=android?'Tap the three dots in the bottom-right corner of this page. Choose Install app or Add to Home screen, then confirm. If your menu is at the top, tap the three dots there.':'In Safari, tap the three dots at the bottom of this page, then Share. If you see the Share button already, tap it directly. Choose Add to Home Screen. If you see Open as Web App, make sure it’s turned on, then tap Add.';
  menu.src='/app/'+selector.value+'-install-menu.webp';
 }
 selector.value=phone;selector.onchange=update;update();
}
const offer=document.querySelector('.installGuideLink');
if(offer){
 const portal=new URL('/app/home',location.href);
 portal.hash=location.hash;
 const params=new URLSearchParams(location.search);
 const homepageSignup=params.get('register')==='1' && !location.hash;
 if(homepageSignup)portal.searchParams.set('register','1');
 const setup=new URL(portal);
 setup.searchParams.set('setup','1');
 offer.href=setup.href;
 offer.target='_top';
 // Follow the guide link even on devices offering a native install prompt.
 offer.addEventListener('click',event=>event.stopImmediatePropagation(),true);
 // The account portal has one install tile. Do not duplicate it inside its booking frame.
 if(window!==window.top && offer.id==='appInstall'){
  const embeddedRow=offer.closest('.installGuideRow');
  if(embeddedRow)embeddedRow.hidden=true;
 }
 if(window===window.top && /^\/app\/(?:booking|home)(?:\.html)?\/?$/.test(location.pathname)){
  const row=offer.closest('.installGuideRow');
  const entry=document.getElementById('view-current');
  if(entry&&row)entry.before(row);

  const seen='vecta.portal.install-guide.seen.v1';
  const explicit=params.get('setup')==='1';
  const browserChosen=params.get('browser')==='1';
  let firstVisit=false;
  try{
   firstVisit=!localStorage.getItem(seen) && localStorage.getItem('vecta.portal.install-guide.hidden.v1')!=='yes';
  }catch{}
  if(!vectaAppInstalled() && (explicit || (!offer.hasAttribute('data-install-tile') && firstVisit && !browserChosen))){
   const guide=document.createElement('main');
   guide.className='vectaGuidePage';
   guide.id='receiptInstallGuide';
   renderVectaInstallGuide(guide);
   const back=document.createElement('a');
   back.className='guidePortalButton';
   const browserPortal=new URL(portal);
   browserPortal.searchParams.set('browser','1');
   back.href=homepageSignup?'/':browserPortal.href;
   back.textContent=homepageSignup?'Back to the Vecta homepage':'Continue in browser (no app needed)';
   if(homepageSignup){
    const register=document.createElement('a');
    register.className='guidePortalButton';
    register.href=portal.href;
    register.textContent='Register or sign in';
    guide.append(register);
   }
   const portalButtons=[back];
   if(!homepageSignup){
    const top=back.cloneNode(true);
    guide.prepend(top);
    portalButtons.push(top);
   }
   guide.append(back);
   document.body.append(guide);
   document.body.classList.add('showInstallGuide');
   document.title='How to install VECTA';
   try{localStorage.setItem(seen,'yes');}catch{}
   function closeGuide(){
    document.body.classList.remove('showInstallGuide');
    guide.remove();
    document.title='Customer Portal | Vecta Motors';
   }
   if(!explicit && !homepageSignup){
    for(const button of portalButtons)button.addEventListener('click',event=>{
     event.preventDefault();
     closeGuide();
    });
   }
   window.addEventListener('appinstalled',closeGuide,{once:true});
   window.addEventListener('pageshow',()=>{if(vectaAppInstalled())closeGuide();});
  }
 }
}
