import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {parseHTML} from 'linkedom';
import {confirmationContent} from '../../lib/portal-email.js';
import {portalSnapshot} from '../../lib/customer-portal.js';
const names=['installProvisionalBookingActions','saveProvisionalBooking','saveJob','gatherJob','privatePricingItemsFromNote','stripPrivatePricingFromNote','noteWithPrivatePricing','privatePricingItemsForJob','privatePricingRowHtml','privatePricingSectionHtml','gatherPrivatePricingItems','syncPrivatePricingTotal','openWebsiteBookingConfirmationEmail'];
const html=fs.readFileSync(new URL('../../index.html', import.meta.url),'utf8'),src=names.map(n=>{const re=new RegExp('(?:async )?function '+n+'\\(');const start=html.search(re);assert(start>=0,n);const end=html.slice(start+1).search(/\n(?:async )?function /);assert(end>=0,n);return html.slice(start,start+1+end)}).join('\n');
const id='11111111-1111-4111-8111-111111111111',requestId='22222222-2222-4222-8222-222222222222',work='Interim Service\nFully fitted price: £64 per tyre; £64 total including VAT.';
const job={id,website_request_id:requestId,booking_source:'Website booking',status:'provisional',registration:'TEST123',customer_account:'Staff',customer_name:'Synthetic',customer_email:'example@example.invalid',job_type:'Interim Service || Tyres',work_required:work,amount_quoted:95,vat_mode:'inc_vat',booking_date:'2099-01-15',drop_time:'08:00',technician:'Alfie'};
const request={id:requestId,job_id:id,status:'awaiting_review',source:'website booking',registration:job.registration,job_types:['Interim Service','Tyres'],approximate_cost:95,work_required:work,gsf_parts:[{id:'tyre-booking',quantity:1,tyre_invoice:{size:'185/55R16 83V',positions:'Front driver',unit_pence:6400,base_pence:9500}}]};
// Only storage and unrelated planner effects are stubbed. The real editor,
// form serialization, confirmation workflow and customer-facing formatters run.
async function run({late=false,manualPrice=null,manualTouched=false}={}){
 const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>{throw Error('Network disabled in booking fixture');};
 try{
 let saved,preview;
 const no=()=>{}, empty=()=>[], falsey=()=>false, identity=x=>x, status={value:'provisional'};
 const c={console,app:{jobs:[{...job}],websiteRequests:late?[]:[request]},remoteClient:{},navigator:{onLine:true},PRIVATE_PRICING_PREFIX:'[[VECTA_PRIVATE_PRICING:',isWebsiteBookingJob:j=>!!j?.website_request_id,normaliseJobTypeKey:x=>x.toLowerCase(),jobTypeValues:x=>String(x.job_type||x).split(' || '),jobTypeStorageValue:identity,jobTypeLabels:j=>j.job_type.split(' || '),savedInvoiceForJobId:falsey,privatePricingWorkLines:x=>x.split('\n'),esc:x=>String(x??'').replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),servicePricingAdvisorHtml:()=>'',applyPoolMotPresetPrice:no,bindPrivatePricing:no,gatherJobPartsEditor:empty,normalisePartsStatus:identity,partsStatusNote:identity,calculatedPartsStatus:()=>'',noteWithJobParts:identity,dvsaAdvisoryArray:empty,fleetNormaliseCustomer:identity,fleetIsContractorIncome:falsey,isVehicleTaxJob:falsey,hasMotJobType:falsey,setMotTimeOnNote:identity,carryOverMeta:()=>null,isUnallocatedJob:falsey,isUuid:()=>true,isUnresolvedWebsiteService:falsey,markWebsiteConfirmationPrepared:no,plannerJobTimeLocked:falsey,shouldAutoAllocateJobSlot:falsey,vectaConfirmDuplicateBooking:()=>true,prepareLinkedCustomerVehicleLocal:()=>null,syncTaskFromMiniJob:no,plannerCompactLane:empty,plannerTechnicianLane:identity,ensureContractorSavedFromJob:no,invalidateFinanceDashboardCache:no,saveLocal:no,reconcileWebsiteProvisionalInbox:no,closeModals:no,render:no,alert(message){throw Error(message)},syncSavedJobBundleInBackground:async (data,linked,previous,opts)=>{assert.equal(previous.status,'provisional');assert.equal(opts.requireCloud,true);saved=JSON.parse(JSON.stringify(data));return true;},
 VectaPortalWorkshop:{confirmation:async job=>{assert.deepEqual(JSON.parse(JSON.stringify(job)),saved);preview=confirmationContent(job,'https://example.invalid/track');}}
 };
 c.window=c;vm.createContext(c);vm.runInContext(fs.readFileSync(new URL('../../public/js/vecta-booking-rules.js', import.meta.url),'utf8'),c);vm.runInContext(fs.readFileSync(new URL('../../public/js/vecta-job-pricing.js', import.meta.url),'utf8'),c);c.applyPoolMotPresetPrice=no;vm.runInContext(src,c);
 const {document}=parseHTML('<html><body><div id="jobModal" class="open"><div class="modalFoot"></div>'+c.privatePricingSectionHtml(job)+'</div></body></html>');
 const wrapped={getElementById:n=>n==='job_status'?status:document.getElementById(n),querySelectorAll:(...a)=>document.querySelectorAll(...a)};
 c.document=wrapped;
 if(manualPrice!==null)document.querySelector('.privatePriceAmount').value=String(manualPrice);
 if(manualTouched)document.getElementById('privatePricingRows').dataset.userEditedPrice='true';
 c.syncPrivatePricingTotal(false);
 if(late)c.app.websiteRequests=[request];
 c.installProvisionalBookingActions(document.getElementById('jobModal'),job,id,false);
 assert.equal(await document.getElementById('confirmProvisionalBooking').onclick(),true);
 const storedRows=c.privatePricingItemsFromNote(saved.customer_note);
 const portal=await portalSnapshot(async()=>[],{request:{...request,status:'booked'},job:saved});
 const email=preview.text.match(/Estimated cost: ([^\n]+)/)[1];
 return {prices:Array.from(storedRows,row=>row.price),amount:saved.amount_quoted,portal:portal.booking.estimate,email};
 }finally{globalThis.fetch=originalFetch;}
}
for(const late of [false,true])test('confirming a combined quote keeps the invoice, portal and unsent email in sync (late request: '+late+')',async()=>{
 assert.deepEqual(await run({late}),{prices:[95,64],amount:159,portal:'£159.00 including VAT',email:'£159.00 including VAT'});
});
test('late tyre metadata does not overwrite a real pricing edit or an explicitly re-entered subtotal',async()=>{
 const revised=await run({late:true,manualPrice:105});assert.deepEqual(revised.prices,[105]);assert.equal(revised.email,'£105.00 including VAT');
 const deliberate=await run({late:true,manualTouched:true});assert.deepEqual(deliberate.prices,[95]);assert.equal(deliberate.email,'£95.00 including VAT');
});
