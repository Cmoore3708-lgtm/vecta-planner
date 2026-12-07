import test from 'node:test';
import assert from 'node:assert/strict';
import '../../public/js/vecta-booking-rules.js';
const {serviceCardDescription:format}=globalThis.VectaBookingRules;
const offer='MOT + Service offer: £5 discount.';
const quote='Service price agreed: £130.00 including VAT.\nQuote: sample · Policy: sample\nOil specification: GSF vehicle-applied oil recommendation\nComma SYNER-Z 5W-30 - 5L [SYZ5L] · Required 5L; charged 5L\nDriveTec Oil Filter - Insert Filter [L11.0221] × 1';

test('interim card shows the agreed five lines and uses required oil quantity',()=>{
  const work=[offer,'Interim Service',quote].join('\n\n');
  const result=format(work,'MOT || Oil & Filter Change',false);
  assert.equal(result,[offer,'Interim Service','5W-30','Required 5L','Oil Filter - Insert Filter'].join('\n'));
  assert.equal(format(work.replace('Required 5L','Required 4.3L'),'Interim Service',true),result.replace(offer,'MOT').replace('Required 5L','Required 4.3L'));
});
test('full service lists quoted filters and preserves customer work and real oil specifications',()=>{
  const work=['Investigate a knock on turns','Full Service',quote.replace('GSF vehicle-applied oil recommendation','VW 507 00')+'\nMann Cabin Filter [C1] × 1\nBosch Air Filter [A1] × 1','Check fuel filter history before ordering'].join('\n\n');
  assert.equal(format(work,'Full Service',false),'Investigate a knock on turns\nFull Service\nOil specification: VW 507 00\n5W-30\nRequired 5L\nOil Filter - Insert Filter\nCabin Filter\nAir Filter\nCheck fuel filter history before ordering');
  assert.equal(format('Investigate a knock','Full Service',false),null);
});

test('an engine-size estimate lists the booked full-service filters without inventing a grade or fill',()=>{
  const work='Full Service\n\nBooking guide total: £180.00 including VAT.\nGuide price based on engine size.';
  assert.equal(format(work,'Full Service',false),'Full Service\nOil Filter\nAir Filter\nCabin Filter');
});
