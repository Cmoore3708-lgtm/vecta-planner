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
 <img class="guide-photo" src="https://www.vectamotors.co.uk/assets/app-install/notification-example.jpg" alt="Example of a VECTA workshop notification">`;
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
  container.querySelector('[data-install-steps]').textContent=android?'Tap the three dots in the bottom-right corner of this page. Choose Install app or Add to Home screen, then confirm. If your menu is at the top, tap the three dots there.':'In Safari, tap the three dots at the bottom of this page, then Share. If you see the Share button already, tap it directly. Choose Add to Home Screen, then Add.';
  menu.src='/app/'+selector.value+'-install-menu.webp';
 }
 selector.value=phone;selector.onchange=update;update();
}
const offer=document.querySelector('.installGuideLink');
if(offer && location.hash)offer.href='/app/home?setup=1'+location.hash;
if(offer && window===window.top && /^\/app\/(?:booking|home)(?:\.html)?\/?$/.test(location.pathname)){
 const preference='vecta.portal.install-guide.hidden.v1';
 const row=offer.closest('.installGuideRow');
 const toggle=document.createElement('button');
 toggle.type='button';
 toggle.className='installGuideToggle';
 const guide=document.createElement('section');
 guide.className='appPanel';
 guide.id='receiptInstallGuide';
 toggle.setAttribute('aria-controls',guide.id);
 const entry=document.getElementById('view-current');
 if(entry)entry.before(row);
 row.after(toggle,guide);
 const seen='vecta.portal.install-guide.seen.v1';
 let expanded=new URLSearchParams(location.search).get('setup')==='1';
 try{
  expanded ||= !localStorage.getItem(seen) && localStorage.getItem(preference)!=='yes';
 }catch{expanded=true;}
 function display(){
  const installed=vectaAppInstalled();
  const open=expanded && !installed;
  row.hidden=open || installed;
  toggle.hidden=installed;
  toggle.textContent=open?'Hide install instructions':'View install instructions';
  toggle.setAttribute('aria-expanded',String(open));
  guide.hidden=!open;
  if(open && !guide.hasChildNodes()){
   renderVectaInstallGuide(guide);
   try{localStorage.setItem(seen,'yes');}catch{}
  }
 }
 toggle.addEventListener('click',()=>{
  expanded=!expanded;
  try{if(expanded)localStorage.removeItem(preference);else localStorage.setItem(preference,'yes');}catch{}
  display();
 });
 window.addEventListener('pageshow',display);
 window.addEventListener('storage',event=>{
  if(event.key===preference)expanded=event.newValue!=='yes';
  display();
 });
 window.addEventListener('appinstalled',()=>{toggle.hidden=true;});
 display();
}
