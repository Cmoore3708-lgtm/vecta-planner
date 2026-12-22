import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const home=fs.readFileSync('website/index.html','utf8');
const tracking=fs.readFileSync('website/track.html','utf8');

test('homepage registration error is attached to the relevant input only while invalid',()=>{
 const forms=[...home.matchAll(/<form class="regBox bookingRegForm"[^>]*>([\s\S]*?)<\/form>/g)];
 assert.equal(forms.length,2);
 assert.equal((home.match(/<label for="(?:hero|footer)Registration">Enter your registration number<\/label>/g)||[]).length,2);
 assert.doesNotMatch(home,/Enter your reg to book or track/);
 for(const [,form] of forms){
  const id=form.match(/<input id="([^"]+)" class="bookingRegInput"/)[1];
  const err=form.match(/<p id="([^"]+)" class="regValidation" role="status" hidden>Please enter your vehicle registration number\.<\/p>/)[1];
  assert.equal(err,id.replace('Registration','RegError'));
  assert.doesNotMatch(form,/<input[^>]*aria-describedby/);
 }
 assert.match(home,/if\(!goToBooking\(input.value\)\)\{const error=form.querySelector\('\.regValidation'\);input.setAttribute\('aria-invalid','true'\);input.setAttribute\('aria-describedby',error.id\);error.hidden=false;input.focus\(\);\}/);
 assert.match(home,/input.removeAttribute\('aria-invalid'\); input.removeAttribute\('aria-describedby'\); input.closest\('form'\).querySelector\('\.regValidation'\).hidden=true;/);
});

test('registration placeholder achieves sufficient contrast without changing registration text',()=>{
 assert.match(home,/\.plate input::placeholder\{color:#54471a;opacity:1;/);
 assert.equal((home.match(/placeholder="YOUR REG"/g)||[]).length,2);
 const linear=c=>{const v=c/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};
 const lum=rgb=>rgb.map(linear).reduce((acc,v,i)=>acc+v*[.2126,.7152,.0722][i],0);
 assert.ok((lum([245,207,32])+.05)/(lum([84,71,26])+.05)>4.5);
});
test('every homepage service tile has a decorative check, without replacing its accessible label or selection logic',()=>{
 const cards=[...home.matchAll(/<div class="card bookingWorkCard"[^>]*>([\s\S]*?)<\/div>/g)];
 assert.equal(cards.length,4);
 assert.ok(cards.every(([,card])=>card.includes('<span class="home-tile-check" aria-hidden="true">✓</span>')));
 assert.match(home,/\.bookingWorkCard \.home-tile-check\{display:none;/);
 assert.match(home,/\.bookingWorkCard.selected \.home-tile-check\{display:grid\}/);
 assert.match(home,/card\.setAttribute\('aria-pressed',selectedWorkTypes\.has\(type\)\?'true':'false'\)/);
 assert.match(home,/e\.key==='Enter'\|\|e\.key===' '/);
});

test('only plain tracking reserves room for its deferred registration form, including malformed blank-like queries',()=>{
 assert.equal(tracking,fs.readFileSync('public/track.html','utf8'));
 const script=[...tracking.matchAll(/<script>([\s\S]*?)<\/script>/g)].find(([,s])=>s.includes("classList.add('plain-registration-track')"))?.[1];
 assert.ok(script);
 function reserves(route){
  const added=[];
  vm.runInNewContext(script,{location:new URL(route,'https://vecta.test'),URLSearchParams,document:{documentElement:{classList:{add:name=>added.push(name)}}}});
  return added.includes('plain-registration-track');
 }
 for(const route of ['/track','/track?reg=','/track?reg=--','/track?reg=INVALID%21','/track?reg=A'])assert.equal(reserves(route),true,route);
 for(const route of ['/track?reg=AB12CDE','/track?reg=AB12%20CDE','/track#request.fake.fake','/track#approval.fake.fake','/track?reg=--A','/track#anything','/app/booking','/app/booking?reg=--','/app/booking.html'])assert.equal(reserves(route),false,route);
 assert.match(tracking,/\.plain-registration-track main>#registrationForm\[hidden\]\{display:block!important;visibility:hidden;pointer-events:none;margin-top:6px;margin-bottom:22px\}/);
});
