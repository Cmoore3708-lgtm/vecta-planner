import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const read=path=>parseHTML(readFileSync(path,'utf8')).document;
test('homepage loyalty copy is shorter while the portal retains the tyre rate',()=>{
 const home=read('website/index.html');
 const portal=read('public/app/home.html');
 const publicTile=home.querySelector('.vectaGarageTile--public'), portalTile=portal.querySelector('.vectaGarageTile--portal');
 const benefits=tile=>[...tile.querySelectorAll('li')].map(li=>li.textContent);
 assert.deepEqual(benefits(publicTile),[
  'Receive updates and live notifications about your booking',
  'Make bookings and request changes',
  'Earn up to 5% back on eligible paid work',
  'Upload insurance documents',
  'View invoices and service sheets',
  'Get MOT and tax reminders'
 ]);
 assert.deepEqual(benefits(portalTile),benefits(publicTile).map((text,i)=>i===2?text+', including 2.5% on tyres':text));
 assert.equal(portalTile.querySelector('h2').textContent,'Your Garage');
 assert.equal(portal.querySelectorAll('.installGuideLink').length,1);
 assert.equal(portalTile.nextElementSibling.id,'portalHero');
 assert.equal(portalTile.querySelector('img'),null);
 assert.equal(portalTile.querySelector('#garageInstallPreview').hidden,true);
 assert.equal(publicTile.querySelector('img').getAttribute('src'),'/assets/your-garage-qashqai.webp');
 assert.ok(existsSync('website/assets/your-garage-qashqai.webp'));
 assert.doesNotMatch(portalTile.textContent,/£15.50|Example balance/);
 assert.deepEqual(readFileSync('website/app/home.html'),readFileSync('public/app/home.html'));
 assert.deepEqual(readFileSync('website/js/vecta-your-garage.css'),readFileSync('public/js/vecta-your-garage.css'));
});
