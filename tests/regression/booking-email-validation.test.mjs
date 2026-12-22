import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const files=['website/booking/index.html','public/booking.html','api/website-booking.js'];
const sources=files.map(path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8'));
const helpers=sources.map(source=>source.match(/^function bookingEmailValid\(value\)\{[^\n]+\}$/m)?.[0]);
test('booking entry points and API enforce the same email format',()=>{
 assert.equal(sources[0],sources[1]);
 assert.ok(helpers[0]);
 assert.equal(helpers[0],helpers[1]);
 assert.equal(helpers[0],helpers[2]);
 for (const helper of helpers) {
  const validate=runInNewContext(helper+';bookingEmailValid');
  for (const value of ['alex@example.test','alex+mot@example.test','A.B@EXAMPLE.co.uk',' alex@example.test ']) assert.equal(validate(value),true,value);
  for (const value of ['', '  ', 'alex.example.test','alex@','@example.test','a@@example.test','a b@example.test','a@-example.test','a@example..test','a@example.test,b@example.test','alex\n@example.test','a'.repeat(250)+'@example.test']) assert.equal(validate(value),false,value);
 }
});
test('details gate gives the approved error while keeping the blank email prompt',()=>{
 assert.match(sources[0],/if\(state\.step===4\)return f\.customer_name\.trim\(\)&&bookingEmailValid\(f\.email\)&&f\.phone\.trim\(\);/);
 assert.match(sources[0],/if\(!f\.email\.trim\(\)\)missing\.push\('Enter your email address\.'\);\s*else if\(!bookingEmailValid\(f\.email\)\)missing\.push\('Enter a valid email address\.'\);/);
 assert.match(sources[2],/if\(!bookingEmailValid\(b\.email\)\)return res\.status\(400\)\.json\(\{error:'Enter a valid email address\.'\}\);\s*const preferences=b\.customer_preferences/);
 assert.ok(sources[2].indexOf('if(!bookingEmailValid(b.email))')<sources[2].indexOf('const photos=bookingPhotos(b.work_photos)'));
});

test('booking tiles match the approved homepage captions and can wrap',()=>{
 for(const source of sources.slice(0,2)){
  assert.ok(source.includes("'MOT':['MOT','Carried out at another garage']"));
  assert.ok(source.includes("'Other':['Something else','Repairs and fault-finding.']"));
  assert.match(source,/<style id="booking-tile-caption-fit">[^<]*text-transform:uppercase[^<]*white-space:normal[^<]*overflow-wrap:anywhere/);
 }
});
