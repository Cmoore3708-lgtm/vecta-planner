import test from 'node:test';
import assert from 'node:assert/strict';
import {parseHTML} from 'linkedom';
import {bookingBrakeFluid} from '../../lib/service-extras.js';
import {customerWork} from '../../lib/customer-portal.js';
import {confirmationContent} from '../../lib/portal-email.js';

const type='Interim Service';
const brake=bookingBrakeFluid({brake_fluid_choice:'check',service_choice:type},[type]);
const short='Brake fluid — Test moisture; replace only if above 2.5%. Estimated £60.00 including VAT.';
const internal='If the tester cannot determine whether the reading is above 2.5%, contact the customer before replacing.';
const next='Please check the tyre noise.';
const legacy=type+brake.snapshot+'\n'+next;
const job={registration:'DEMO01',vehicle:'Demo',booking_date:'2027-01-12',job_type:type,work_required:legacy};
const htmlSafe=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const description=work=>parseHTML(globalThis.VectaBookingRules.jobDescriptionSection({...job,work_required:work},null,true,()=>'',()=>'',htmlSafe)).document;

test('owner card edits and customer portal shorten the exact brake-fluid line only',()=>{
 for(const work of [legacy,legacy+'\n\nBooking guide total: £155 including VAT.']){
  const dom=description(work);
  for(const field of dom.querySelectorAll('textarea')){
   assert.ok(field.textContent.includes(short+'\n'+next));
   assert.doesNotMatch(field.textContent,/only if replaced|contact the customer before replacing/);
  }
 }
 assert.equal(customerWork(legacy),type+'\n\n'+short+'\n'+next);
 assert.equal(customerWork(type+'\n\n'+short+'\n'+next),type+'\n\n'+short+'\n'+next);
 assert.equal(customerWork('Tyres £69 including VAT. Notes for vehicle owner.'),'Tyres £69 including VAT. Notes for vehicle owner.');
 assert.equal(brake.addedPence,0);
 assert.ok(legacy.includes(internal));
 assert.equal(globalThis.VectaBookingRules.preserveBrakeFluidInstruction(type+'\n\n'+short+'\nEdited note',legacy),type+brake.snapshot+'\nEdited note');
 assert.equal(globalThis.VectaBookingRules.preserveBrakeFluidInstruction('Remove brake fluid from the job.',legacy),'Remove brake fluid from the job.');
});

test('confirmation email omits the extra wording in both HTML and plain text, including an old copied draft',()=>{
 for(const edit of [null,{work:legacy}]){
  const email=confirmationContent(job,'https://www.vectamotors.co.uk/track#synthetic',null,edit);
  const work=parseHTML(email.html).document.querySelector('[data-confirmation-field="work"]');
  assert.match(work.innerHTML,/including VAT\.<br>Please check the tyre noise\./);
  assert.ok(email.text.includes(short+'\n'+next));
  for(const body of [email.text,email.html])assert.doesNotMatch(body,/only if replaced|contact the customer before replacing/);
  assert.equal(job.work_required,legacy);
 }
});
