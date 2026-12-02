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
 <h2>After installing, turn on workshop alerts</h2>
 <p>Open VECTA from your Home Screen, tap <strong>Enable phone alerts</strong>, then tap <strong>Allow</strong> when asked.</p>
 <img class="guide-photo" src="https://www.vectamotors.co.uk/assets/app-install/notification-example.jpg" alt="Example of a VECTA workshop notification">`;
 const selector=container.querySelector('select');
 function update(){
  const android=selector.value==='android';
  container.querySelector('[data-install-steps]').textContent=android?'Tap the three dots in the bottom-right corner of this page. Choose Install app or Add to Home screen, then confirm. If your menu is at the top, tap the three dots there.':'In Safari, tap the three dots at the bottom of this page, then Share. If you see the Share button already, tap it directly. Choose Add to Home Screen, then Add.';
  container.querySelector('[data-install-menu]').src='https://www.vectamotors.co.uk/assets/app-install/'+selector.value+'-install-steps.jpg';
 }
 selector.value=phone;selector.onchange=update;update();
}
const offer=document.querySelector('.installGuideLink');
if(offer && location.hash)offer.href='/app/home?setup=1'+location.hash;
if(offer && /^\/app\/(?:booking|home)(?:\.html)?\/?$/.test(location.pathname)){
 const preference='vecta.portal.install-guide.hidden.v1';
 const row=offer.closest('.installGuideRow');
 const toggle=document.createElement('button');
 toggle.type='button';
 toggle.className='installGuideToggle';
 const guide=document.createElement('section');
 guide.className='appPanel';
 guide.id='receiptInstallGuide';
 toggle.setAttribute('aria-controls',guide.id);
 row.after(toggle,guide);
 let expanded=new URLSearchParams(location.search).get('setup')==='1';
 let dismissed=false;
 function refreshPreference(){
  try{dismissed=localStorage.getItem(preference)==='yes';}catch{}
  display();
 }
 function display(){
  const installed=vectaAppInstalled();
  const open=expanded && !dismissed && !installed;
  row.hidden=dismissed || open || installed;
  toggle.hidden=installed;
  toggle.textContent=dismissed?'View install instructions':'Hide install instructions';
  toggle.setAttribute('aria-expanded',String(open));
  guide.hidden=!open;
  if(open && !guide.hasChildNodes())renderVectaInstallGuide(guide);
 }
 toggle.addEventListener('click',()=>{
  dismissed=!dismissed;
  expanded=!dismissed;
  try{if(dismissed)localStorage.setItem(preference,'yes');else localStorage.removeItem(preference);}catch{}
  display();
 });
 window.addEventListener('pageshow',refreshPreference);
 window.addEventListener('storage',event=>{
  if(event.key===preference || event.key===installMarker || event.key===null)refreshPreference();
 });
 window.addEventListener('appinstalled',()=>{toggle.hidden=true;});
 refreshPreference();
}
