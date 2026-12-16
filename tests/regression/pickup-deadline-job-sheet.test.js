import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const main=readFileSync('index.html','utf8');
const scripts=['vecta-booking-rules.js','vecta-pickup-deadline.js'].map(file=>readFileSync('public/js/'+file,'utf8'));
const note=(value)=>'Website request ID: req1 || Website customer notes: Tyres || Completion deadline: '+value+' || Contact preference: Email';

function fixture(requests=[]){
  const {document}=parseHTML('<div id="printSheet"></div>');
  const sandbox=vm.createContext({document,app:{websiteRequests:requests},BRAND_LOGO_SRC:'/logo.png',jobVehicleLabel:()=> 'AB12CDE',jobPartsRangeWorkHtml:()=> '',printWhenImagesReady:()=>true});
  sandbox.window=sandbox;
  for(const script of scripts)vm.runInContext(script,sandbox);
  for(const name of ['esc','jobPickupDeadlineHtml','printJob']){
    const expression=new RegExp('^function '+name+'\\([^\\n]+','m');
    vm.runInContext(main.match(expression)[0],sandbox);
  }
  return sandbox;
}

test('pickup deadlines use exact linked requests and prefer explicit current values to archived values',()=>{
  const current={id:'current',job_id:'123',completion_deadline:'2:30pm sharp'};
  const wrong={id:'wrong',job_id:'456',registration:'AB12CDE',completion_deadline:'13:00'};
  const ctx=fixture([wrong,current]);
  assert.equal(ctx.VectaPickupDeadline.read({id:'123',registration:'AB12CDE',customer_note:note('15:00')},ctx.app.websiteRequests),'2:30pm sharp');
  assert.equal(ctx.VectaPickupDeadline.read({id:'789',registration:'AB12CDE',customer_note:note('Before school pickup')},ctx.app.websiteRequests),'Before school pickup');
  assert.equal(ctx.VectaPickupDeadline.read({id:'789',registration:'AB12CDE'},ctx.app.websiteRequests),'');
  assert.equal(ctx.VectaPickupDeadline.read({id:'123',customer_note:note('15:00')},[{...current,completion_deadline:''}]),'');
});

test('pickup prompt is absent with a placeholder or an unrelated internal note',()=>{
  const ctx=fixture();
  for(const value of ['', 'Not provided', 'No preference', 'Any time']){
    assert.equal(ctx.jobPickupDeadlineHtml({customer_note:note(value)}),'');
  }
  assert.equal(ctx.jobPickupDeadlineHtml({customer_note:'Completion deadline: by lunch'}),'');
});

test('existing cards and printed job cards keep the escaped pickup box',()=>{
  const ctx=fixture();
  const printSheet=ctx.document.getElementById('printSheet');
  assert.match(main,/\(websiteSummary\?'':jobPickupDeadlineHtml\(j\)\)\+\n'<details class="jobTypesDisclosure"/);
  const manual={vehicle:'Manual vehicle',work_required:'Test work'};
  assert.equal(ctx.printJob(manual),true);
  assert.equal(printSheet.querySelector('[data-job-pickup-by]'),null);

  const website={...manual,customer_note:note('14:30 <img src=x onerror=alert(1)> & customer note')};
  assert.equal(ctx.printJob(website),true);
  const pickupBox=printSheet.querySelector('[data-job-pickup-by]');
  assert.equal(pickupBox.textContent,'Requested pickup by: 14:30 <img src=x onerror=alert(1)> & customer note');
  assert.equal(pickupBox.querySelector('img'),null);
  assert.equal(pickupBox.previousElementSibling.className,'printHead');
  assert.equal(pickupBox.nextElementSibling.className,'printGrid');
  assert.equal(pickupBox.outerHTML,ctx.jobPickupDeadlineHtml(website));
});
