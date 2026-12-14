import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {bookingConfirmation} from '../../lib/portal-email.js';
import {claimMatchesJob,progressSecret,verifyProgressToken} from '../../lib/job-progress.js';

const job={id:'11111111-1111-4111-8111-111111111111',registration:'DEMO01',vehicle:'Synthetic car',status:'booked',booking_date:new Date().toISOString().slice(0,10),customer_email:'driver@example.invalid',work_required:'Please check the tyres.'};
const benefits=[
 'Receive updates and live notifications about your booking',
 'Make bookings and request changes',
 'Keep track of your Vecta loyalty bonus',
 'Upload insurance documents',
 'View invoices and service sheets',
 'Get MOT and tax reminders'
];
function syntheticEnvironment(t){
 const vars={VERCEL_ENV:'preview',VERCEL_PROJECT_NAME:'vecta-synthetic-test',VECTA_TEST_SUPABASE_URL:'https://garage-mail-test.invalid',VECTA_TEST_SUPABASE_SERVICE_ROLE_KEY:'test-only-secret'};
 const original=Object.fromEntries(Object.keys(vars).map(key=>[key,process.env[key]]));
 Object.assign(process.env,vars);
 t.after(()=>{for(const [key,value] of Object.entries(original)){if(value===undefined)delete process.env[key];else process.env[key]=value;}});
 t.mock.method(globalThis,'fetch',async()=>{throw new Error('The email preview must not send mail or fetch production data.');});
}

test('confirmed-booking preview has a readable garage tile with one signed install link below the sign-off',async t=>{
 syntheticEnvironment(t);
 const reads=[];
 const preview=await bookingConfirmation(async(path,options)=>{assert.equal(options,undefined);reads.push(path);return [];},job);
 assert.equal(preview.status,'unsent');assert.equal(preview.test,true);assert.equal(preview.editable,true);assert.equal(reads.length,2);
 const {document}=parseHTML(preview.html),tile=document.querySelector('[data-vecta-garage-email]');
 assert.ok(tile);assert.equal(tile.querySelector('h2').textContent,'Your Garage');
 assert.match(tile.textContent,/Example balance\s*£15\.50/);
 assert.equal(tile.querySelectorAll('img').length,1);
 assert.equal(tile.querySelector('img').getAttribute('src'),'https://www.vectamotors.co.uk/assets/your-garage-email-qashqai.png');
 assert.match(tile.querySelector('img').getAttribute('alt'),/Example.*green Nissan Qashqai/);
 assert.doesNotMatch(tile.outerHTML,/cid:|CM\s*14\s*KEL/i);
 for(const item of benefits){assert.ok(tile.textContent.includes(item));assert.ok(preview.text.includes(item));}
 const buttons=[...document.querySelectorAll('a')],browser=document.querySelector('[data-confirmation-field=portal_button]'),app=tile.querySelector('a');
 assert.equal(app.textContent,'Install the Vecta App');
 assert.equal(tile.querySelectorAll('a').length,1);
 assert.equal(buttons.filter(a=>new URL(a.href).searchParams.has('setup')).length,1);
 assert.ok(buttons.indexOf(browser)<buttons.indexOf(app));
 assert.equal(browser.textContent,'View my booking in browser');
 const url=new URL(app.href),browserUrl=new URL(browser.href);
 assert.equal(url.searchParams.get('setup'),'1');
 assert.equal(browserUrl.searchParams.get('browser'),'1');
 assert.equal(url.hash,browserUrl.hash);
 assert.ok(claimMatchesJob(verifyProgressToken(url.hash.slice(1),progressSecret()),job));
 assert.ok(preview.text.includes('View my booking in browser: '+browser.href));
 assert.ok(preview.text.endsWith('Install the Vecta App: '+app.href));
 assert.doesNotMatch(preview.text+preview.html,/Install the app \(optional\)/i);
 assert.ok(preview.html.indexOf('data-vecta-garage-email')>preview.html.indexOf('Outside Vecta Workshop at NMUK'));
});

test('a previously submitted durable confirmation is still shown without altering its original payload',async t=>{
 syntheticEnvironment(t);
 const old={subject:'Original confirmation',text:'Original reserved text',html:'<p>Original reserved layout</p>'};
 const preview=await bookingConfirmation(async()=>[{status:'pending',message_payload:old}],job);
 assert.equal(preview.editable,false);assert.equal(preview.status,'pending');
 assert.equal(preview.html,old.html);assert.equal(preview.text,old.text);
});
