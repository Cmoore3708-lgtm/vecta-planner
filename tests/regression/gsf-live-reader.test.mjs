import test from 'node:test';
import assert from 'node:assert/strict';
import {readLiveGSFAlternator,confirmExpandedGSF} from '../../workers/repair-quotes/gsf-live-reader.mjs';
import {cleanRepairEvidence,repairRequest} from '../../lib/repair-quote.js';
const request=repairRequest({registration:'FV65JTY',work:'Supply and fit alternator'}),stamp='2026-10-26T10:39:43.830Z';
const mapping={registration:request.registration,variant:'Reviewed synthetic variant',gsfIdentity:'FV65JTY Clear',gsfPart:{searchTerm:'DREA8828',sku:'A8828',brand:'DriveTec',description:'Alternator - 150 Amp'}};
function fixture(){
 const rows=[['194.74','Local Branch','drivetec'],['156.74','Out Of Stock','wai']];
 const snapshot={registration:request.registration,identities:[{text:'FV65JTY Clear'}],candidateCount:2,candidates:rows.map(([cost,stock,brand])=>({ancestors:[{depth:1,text:`£${cost} Silver Alternator - 150 Amp ${stock}`,images:[{src:`https://gsfappstorage.blob.core.windows.net/catalogue-assets/Brands/${brand}.svg`}]},{depth:5,text:'SKU: DREA8828',images:[]}]}))};
 const selected={sku:'A8828',brand:'DriveTec',description:'Alternator - 150 Amp',unitNetPence:19474,vatBasis:'EX_VAT',inStock:true,imageUrl:'https://example.com/part.jpg',gsfUrl:'https://trade.gsfcarparts.com/enhancedSearch/DREA8828',checkedAt:stamp,priceMatchesCatalogue:true};
 const nav={status:'AUTOMATIC_CATEGORY_REACHED',registrationSubmitted:true,observed:{selectedRegistration:true,categoryPathMatched:true}};
 const count={count:async()=>1,isVisible:async()=>true,innerText:async()=> '2'};
 let reads=0;
 return {snapshot,selected,nav,count,page:{locator:()=>count},options:{navigate:async()=>nav,expand:async()=>snapshot,verify:async()=>{reads++;return selected;},now:()=>Date.parse(stamp)},reads:()=>reads};
}
test('live reader supplies relay-valid evidence only after fresh vehicle, explicit count and selected SKU checks',async()=>{
 const f=fixture(),result=await readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.reviewed-count'},f.options);
 assert.equal(result.alternativesChecked,2);assert.equal(result.parts[0].sku,'A8828');assert.equal(result.parts[0].costPence,19474);assert.equal(f.reads(),1);
 const evidence=cleanRepairEvidence({...result,request,variant:mapping.variant,fitmentEvidence:'Synthetic approved mapping',checkedAt:stamp,labour:{source:'HAYNES_PRO',registration:request.registration,variant:mapping.variant,operation:request.operation,operationId:'synthetic-job',operationLabel:'Renew alternator',hoursMilli:700,unit:'hours',scopeConfirmed:true,checkedAt:stamp}},request,{now:Date.parse(stamp)});
 assert.equal(evidence.parts[0].gsfUrl,f.selected.gsfUrl);
 assert.deepEqual(evidence.unavailableOptions,[{brand:'WAI',description:'Alternator - 150 Amp',costPence:15674}]);
});
test('missing or ambiguous count, partial catalogue, wrong vehicle and unsubmitted registration stop before SKU verification',async()=>{
 for(const mutate of [f=>f.count.count=async()=>0,f=>f.count.count=async()=>2,f=>f.count.isVisible=async()=>false,f=>f.count.innerText=async()=> '3',f=>f.count.innerText=async()=> '2 products',f=>f.snapshot.candidateCount=3,f=>f.snapshot.identities.push({text:'FV65JTY Clear'}),f=>f.snapshot.identities[0].text='WRONG Clear',f=>f.snapshot.registration='WRONG',f=>f.nav.registrationSubmitted=false,f=>f.nav.observed.selectedRegistration=false]){
  const f=fixture();mutate(f);await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.count'},f.options),/REVIEW_REQUIRED/);assert.equal(f.reads(),0);
 }
 const f=fixture();await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{},f.options),/SETTINGS_REQUIRED/);assert.equal(f.reads(),0);
});
test('changed cheapest part must be remapped and reviewed rather than substituting its SKU',async()=>{
 for(const change of [{unitNetPence:19000},{sku:'OTHER'},{brand:'Lucas'},{priceMatchesCatalogue:false}]){const f=fixture();Object.assign(f.selected,change);await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.count'},f.options),/REVIEW_REQUIRED/);}
});
test('identity comparison ignores display spacing but reports and rejects a different or duplicate vehicle',async()=>{
 const f=fixture();f.snapshot.identities[0].text='  FV65 JTY\n Clear ';
 assert.equal((await readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.count'},f.options)).parts[0].registration,'FV65JTY');
 f.snapshot.identities[0].text='XY99ZZZ Clear';
 await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.count'},f.options),error=>error.detail==='VEHICLE_IDENTITY_MISMATCH'&&error.identityCheck.observed[0]==='XY99ZZZCLEAR'&&error.identityCheck.expected==='FV65JTYCLEAR');
 f.snapshot.identities=[{text:'FV65JTY Clear'},{text:'FV65 JTY Clear'}];
 await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.count'},f.options),error=>error.identityCheck.identityCount===2);
});
test('single expanded group rejects pending loading, further pages, other groups and unparsed options',async()=>{
 function complete(){const f=fixture();f.snapshot.boundary={version:1,groupSkus:['DREA8828'],unparsedSkuLabels:0,showMore:0,showLess:1,paginationControls:[],loading:false,truncated:false};const text=f.snapshot.candidates.map(c=>c.ancestors[0].text).join(' ')+' £0.00 Bronze Out Of Stock Show Less';for(const c of f.snapshot.candidates)c.ancestors.push({depth:2,text,images:[]});return f;}
 const good=complete(),result=await readLiveGSFAlternator(good.page,request,mapping,{completionMode:'single-expanded-group'},good.options);assert.equal(result.alternativesChecked,3);
 for(const mutate of [f=>f.snapshot.boundary.loading=true,f=>f.snapshot.boundary.truncated=true,f=>f.snapshot.boundary.groupSkus.push('OTHER'),f=>f.snapshot.boundary.groupSkus=['OTHER'],f=>f.snapshot.boundary.unparsedSkuLabels=1,f=>f.snapshot.boundary.showMore=1,f=>f.snapshot.boundary.showLess=0,f=>f.snapshot.boundary.showLess=2,f=>f.snapshot.boundary.paginationControls=['Next'],f=>delete f.snapshot.boundary,f=>f.snapshot.candidates[0].ancestors.pop()]){const f=complete();mutate(f);await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{completionMode:'single-expanded-group'},f.options),/REVIEW_REQUIRED/);assert.equal(f.reads(),0);}
 assert.throws(()=>confirmExpandedGSF({}, {expandedGroupOptionsCount:10,displayedOptionCount:10},'DREA8828'),/REVIEW_REQUIRED/);
});

test('cheaper branch network price is neither selected nor listed out of stock',async()=>{const f=fixture();f.snapshot.candidates[1].ancestors[0].text='£156.74 Silver Alternator - 150 Amp Branch Network';const result=await readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.reviewed-count'},f.options);assert.equal(result.parts[0].costPence,19474);assert.deepEqual(result.unavailableOptions,[]);});
test('branch network-only catalogue requires review rather than promising stock or reporting out of stock',async()=>{const f=fixture();f.snapshot.candidates[0].ancestors[0].text='£194.74 Silver Alternator - 150 Amp Branch Network';await assert.rejects(readLiveGSFAlternator(f.page,request,mapping,{totalCount:'.reviewed-count'},f.options),error=>error.code==='REVIEW_REQUIRED'&&error.detail==='STOCK_CONFIRMATION_REQUIRED');assert.equal(f.reads(),0);});
