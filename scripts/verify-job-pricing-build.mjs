import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const dependencies=['jobTypeValues','jobPartsRangeDisplay','gatherJobPartsEditor','gatherPrivatePricingItems','jobPartsEditorHtml','bindJobPartsEditor','privatePricingRowHtml','bindPrivatePricing','syncPrivatePricingTotal','applyTemplate','fleetIsContractorIncome'];
export function verifyJobPricingBridge(source){
 const call=source.match(/window\.VectaJobPricing\.install\(j,\{[^}]+\},!id\)/)?.[0];
 assert.ok(call,'Job pricing must receive helpers from the private job-editor scope.');
 const functions=Object.fromEntries(dependencies.map(name=>[name,()=>name]));
 let supplied,isNewJob;
 const context={window:{VectaJobPricing:{install(job,api,isNew){supplied=api;isNewJob=isNew;}}},j:{},...functions};
 // Functions exist only in the closure, never as properties of window.
 for(const id of ['booked-job',null]){
  context.id=id;
  vm.runInNewContext('(function(){'+call+';})()',context);
  assert.equal(isNewJob,!id);
 }
 assert.deepEqual(Object.keys(supplied).sort(),dependencies.slice().sort());
 for(const name of dependencies){assert.equal(supplied[name],functions[name]);assert.equal(context.window[name],undefined);}
}
export function verifyBuiltJobPricing(directory='dist'){
 for(const entry of ['index.html','mechanic.html']){
  const html=readFileSync(resolve(directory,entry),'utf8');
  const paths=[...html.matchAll(/<script[^>]+src="(\/assets\/vecta-inline-[^"]+)"/g)].map(m=>m[1]);
  const source=paths.map(path=>readFileSync(resolve(directory,'.'+path),'utf8')).join('\n');
  verifyJobPricingBridge(source);
  // Planner internals are private in both production entry points. An external
  // quick-save helper cannot read app or render off window, even if source runs unbundled.
  const quickRulePath=html.match(/src="(\/assets\/vecta-job-rules-[a-f0-9]{10}\.js)"/)?.[1];
  assert.ok(quickRulePath,entry+' needs a release-pinned quick-save helper');
  const quickBridge=source.match(/var updateJobQuick=window\.VectaJobRules\.createQuickJobSaver\(\{[^}]+\}\)/)?.[0];
  assert.ok(quickBridge,entry+' must pass the private planner dependencies');
  const quickContext={window:{},app:{jobs:[]},...Object.fromEntries(['vectaRecordWorkCompleted','syncSavedJobBundleInBackground','showPlannerAvailabilityNotice','syncTaskFromMiniJob','syncFleetMaintenanceFromJob','showTowbarRemovalReminder','saveLocal','render'].map(name=>[name,()=>name]))};
  vm.runInNewContext(readFileSync(resolve(directory,'.'+quickRulePath),'utf8'),quickContext);
  const quickSave=vm.runInNewContext('(function(){'+quickBridge+';return updateJobQuick;})()',quickContext);
  assert.equal(typeof quickSave,'function');
  assert.equal(quickContext.window.app,undefined);

  // Opening a card falls back to the estimate markup before live pricing is
  // installed. Execute it as shipped: browser globals and private planner
  // bindings are deliberately separate, just as they are on the deployed page.
  const advisor=source.match(/function servicePricingAdvisorHtml\(j\)\{[^}]+\}/)?.[0];
  assert.ok(advisor,entry+' must have the advisor in the job editor scope');
  assert.ok(source.includes('servicePricingAdvisorHtml(j)'),entry+' must retain the job-card fallback');
  const sandbox=vm.createContext({});
  vm.runInContext(readFileSync(resolve(directory,'js/vecta-ev-service.js'),'utf8'),sandbox);
  const openFallback=vm.runInContext(`(function(){
    ${advisor}
    return servicePricingAdvisorHtml;
  })()`,sandbox);
  assert.equal(sandbox.servicePricingQuote,undefined,'pricing must remain private to the job editor');
  assert.match(openFallback({job_type:'MOT || Full Service',fuel_type:'Diesel',engine_size:'1600'}),/style="display:none"/);
  assert.match(openFallback({job_type:'Full Service',fuel_type:'Petrol Hybrid',engine_size:'1600'}),/style="display:none"/);
  assert.match(openFallback({job_type:'Full Service'}),/style="display:none"/);
  assert.match(openFallback({job_type:'MOT || Full Service',fuel_type:'Electric'}),/id="servicePricingAdvisor" hidden/);
  // Both job editors load the oil panel outside the planner's private scope.
  const oilBridge=source.match(/Object\.assign\(window,\{isRoadGoingServiceJob,openJobServiceSheet,latestSavedServiceSheet,vectaHydratePaperwork\}\)/)?.[0];
  assert.ok(oilBridge,entry+' must expose the oil panel helpers');
  const helpers={isRoadGoingServiceJob(){},openJobServiceSheet(){},latestSavedServiceSheet(){},vectaHydratePaperwork(){}};
  const context={window:{},...helpers};
  vm.runInNewContext(oilBridge,context);
  assert.deepEqual(context.window,helpers);
 }
 const helper=readFileSync(resolve(directory,'js/vecta-job-pricing.js'),'utf8');
 for(const name of dependencies)assert.ok(!helper.includes('root.'+name),'Pricing must not read private '+name+' from window.');
 console.log('Built Main and mechanics pricing bridges verified with private editor helpers.');
}
if(process.argv[1]&&resolve(process.argv[1])===resolve(new URL(import.meta.url).pathname))verifyBuiltJobPricing();
