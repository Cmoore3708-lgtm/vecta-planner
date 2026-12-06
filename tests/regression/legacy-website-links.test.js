import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';

test('the retired Find Us link permanently redirects to the existing South Gate directions',()=>{
 const config=JSON.parse(readFileSync('website/vercel.json','utf8'));
 assert.deepEqual(config.redirects.filter(route=>route.source==='/find-us'),[{source:'/find-us',destination:'/directions',permanent:true}]);
 assert.match(readFileSync('website/directions.html','utf8'),/SOUTH GATE security entrance/);
});

test('the legacy confirmation page checks an existing booking, never starts a request',()=>{
 const {document}=parseHTML(readFileSync('website/confirm-your-booking.html','utf8'));
 assert.equal(document.querySelector('h1').textContent,'Check an existing booking');
 assert.match(document.querySelector('main').textContent,/don’t need to make another booking/);
 assert.match(document.querySelector('main').textContent,/No app needed/);
 assert.equal(document.querySelector('.cta').getAttribute('href'),'/track');
 assert.equal(document.querySelector('.cta').textContent,'Track today’s booking');
 assert.match(document.querySelector('main').textContent,/link in your confirmation email/);
 assert.ok(document.querySelector('a[href="tel:+447721722622"]'));
 assert.equal(document.querySelector('form, script, a[href="/booking"]'),null);
});
