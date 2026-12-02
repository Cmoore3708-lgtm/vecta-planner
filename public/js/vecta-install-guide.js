const installMarker='vecta.customer-app.installed.v1';
function vectaAppInstalled(){
 if(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone)return true;
 try{return localStorage.getItem(installMarker)==='yes';}catch{return false;}
}
function updateInstallDisplay(){
 document.documentElement.classList.toggle('vecta-installed',vectaAppInstalled());
}
function rememberVectaInstall(){
 try{localStorage.setItem(installMarker,'yes');}catch{}
 document.documentElement.classList.add('vecta-installed');
 document.querySelector('dialog#receiptInstallGuide[open]')?.close();
 document.querySelector('section#receiptInstallGuide')?.remove();
}
if(window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone)rememberVectaInstall();
else updateInstallDisplay();
window.addEventListener('appinstalled',rememberVectaInstall);
window.addEventListener('pageshow',updateInstallDisplay);
window.addEventListener('storage',event=>{if(event.key===installMarker)updateInstallDisplay();});
function renderVectaInstallGuide(container){
 const phone=/android/i.test(navigator.userAgent)?'android':'iphone';
 container.innerHTML=`<h1>How to install the app</h1>
 <img class="guide-photo" src="https://www.vectamotors.co.uk/assets/app-install/vecta-home-screen.jpg" alt="The Vecta app icon on a phone Home Screen">
 <h2>Add this page to your Home Screen</h2>
 <label>Your phone <select><option value="iphone">iPhone</option><option value="android">Android</option></select></label>
 <p data-install-steps></p>
 <img class="guide-photo" data-install-menu alt="Phone menu and Add to Home Screen instructions">
 <h2>After installing, turn on workshop alerts</h2>
 <p>Open VECTA from your Home Screen, tap <strong>Enable phone alerts</strong>, then tap <strong>Allow</strong> when asked.</p>
 <details><summary>Already blocked notifications?</summary><p data-alert-settings></p></details>
 <img class="guide-photo" src="https://www.vectamotors.co.uk/assets/app-install/notification-example.jpg" alt="Example of a VECTA workshop notification">`;
 const selector=container.querySelector('select');
 function update(){
  const android=selector.value==='android';
  container.querySelector('[data-install-steps]').textContent=android?'Tap the three dots in the bottom-right corner of this page. Choose Install app or Add to Home screen, then confirm. If your menu is at the top, tap the three dots there.':'In Safari, tap the three dots at the bottom of this page, then Share. If you see the Share button already, tap it directly. Choose Add to Home Screen, then Add.';
  container.querySelector('[data-alert-settings]').textContent=android?'In Chrome, open the VECTA portal. Tap the icon beside the web address → Permissions → Notifications → Allow. Then reopen VECTA and tap Enable phone alerts if shown.':'Open Settings → Notifications → VECTA and turn on Allow Notifications. Then reopen VECTA and tap Enable phone alerts if shown.';
  container.querySelector('[data-install-menu]').src='https://www.vectamotors.co.uk/assets/app-install/'+selector.value+'-install-steps.jpg';
 }
 selector.value=phone;selector.onchange=update;update();
}
const offer=document.querySelector('.installGuideLink');
if(offer && location.hash)offer.href='/app/booking?setup=1'+location.hash;
if(/^\/app\/(?:booking|home)(?:\.html)?\/?$/.test(location.pathname) && new URLSearchParams(location.search).get('setup')==='1' && !vectaAppInstalled()){
 const container=document.createElement('section');container.className='appPanel';container.id='receiptInstallGuide';
 const row=document.querySelector('.installGuideRow');
 row.after(container);
 row.hidden=true;
 renderVectaInstallGuide(container);
}
