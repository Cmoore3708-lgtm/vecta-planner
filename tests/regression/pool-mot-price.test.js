import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';

const index=fs.readFileSync('index.html','utf8');
const pricing=fs.readFileSync('public/js/vecta-job-pricing.js','utf8');
const helper=pricing.slice(pricing.indexOf('window.applyPoolMotPresetPrice ='));
const start=index.indexOf('function privatePricingRowHtml(');
const renderers=index.slice(start,index.indexOf('function validatePrivatePricingForFinalStatus(',start));

function render({tariff,account='NMUK',type='Pool',combined=false,saved=null}){
  const {document,window}=parseHTML('<html><body><input id="job_customer_account"><input id="job_nmuk_vehicle_type"><main></main></body></html>');
  const values=types=>String(types||'').split(' + ').filter(Boolean);
  const presets={MOT:{work_required:'MOT',amount_quoted:tariff},Brakes:{work_required:'Rear brake pads',amount_quoted:120}};
  const context=vm.createContext({window,document,esc:String,templates:presets,jobTypeValues:values,normaliseJobTypeKey:t=>t.toLowerCase(),
    templateDataForType:t=>presets[t],isWebsiteBookingJob:j=>j.website,privatePricingItemsForJob:()=>saved||[],isBatteryElectricService:()=>false,jobTypeLabel:j=>j.job_type});
  vm.runInContext(helper+renderers,context);
  document.getElementById('job_customer_account').value=account;
  document.getElementById('job_nmuk_vehicle_type').value=type;
  // Fleet Manager can supply an MOT whose wording is identical to the preset.
  const job={job_type:combined?'MOT + Brakes':'MOT',work_required:combined?'MOT\nRear brake pads':'MOT'};
  document.querySelector('main').innerHTML=context.privatePricingSectionHtml(job);
  return {
    sync:()=>JSON.parse(JSON.stringify(context.syncPrivatePricingTotal(false))).map(row=>[row.description,row.price]),
    amount:()=>document.getElementById('job_amount_quoted').value,
    changeType:t=>document.getElementById('job_nmuk_vehicle_type').value=t
  };
}

test('new NMUK Pool MOTs default to zero no matter the preset tariff',()=>{
  for(const tariff of [65,69,72.50,'']){
    const job=render({tariff});
    assert.deepEqual(job.sync(),[['MOT',0]]);
    assert.equal(job.amount(),'0.00');
  }
});

test('only the separate MOT row is zero, without changing other work or account prices',()=>{
  const job=render({tariff:69,combined:true});
  assert.deepEqual(job.sync(),[['MOT',0],['Rear brake pads',120]]);
  assert.equal(job.amount(),'120.00');
  job.changeType('Internal');
  assert.deepEqual(job.sync(),[['MOT',69],['Rear brake pads',120]]);
  job.changeType('Pool');
  assert.deepEqual(job.sync(),[['MOT',0],['Rear brake pads',120]]);
  assert.deepEqual(render({tariff:69,account:'Staff'}).sync(),[['MOT',69]]);
});

test('opening an already saved non-preset price does not rewrite it',()=>{
  assert.deepEqual(render({tariff:69,saved:[{description:'MOT',price:42}]}).sync(),[['MOT',42]]);
});
