import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parseHTML} from 'linkedom';
const source=readFileSync(new URL('../../public/js/haynes-job-tools.js',import.meta.url),'utf8');
const module=source.slice(source.indexOf('/* Dashboard registration lookup:'));
function setup({stored=null,lookup=async()=>null}={}){
 const {window,document}=parseHTML('<html><body><header class="top"><div class="plannerGlobalSearchWrap"></div></header><div id="jobModal"></div></body></html>');let opened,openCount=0;
 window.VectaBookingVehicles={resolve:()=>stored,suggestions:()=>[{value:'RESCUE 2',label:'Nissan Navara · NMUK'}]};
 window.VectaHaynesJobTools={snapshot:()=>null,lookup,remember:v=>v};
 window.openJobModal=(_id,preset)=>{openCount++;opened=preset;const modal=document.getElementById('jobModal');modal.className='modal open';modal.innerHTML='<div class="jobModalCard"><header class="jobModalHead"><div class="jobModalHeadActions"><button id="printJobCard">Print Job Card</button><button data-close-modal>Close</button></div><div class="jobCardHeaderVehicle"></div><div class="jobCardHeaderDetails"><section class="jobVehicleSection"><div class="haynesJobTools"><span role="status"></span></div><div class="field"><label>Last MOT Mileage</label><input id="job_mileage" value="12345"></div><input id="job_registration"><input id="job_vehicle"><input id="job_make"><input id="job_model"></section><section class="jobContactSection"><input id="job_customer_account"><input id="job_customer_email"></section></div></header><main class="jobModalBody"><textarea id="job_work_required"></textarea><section class="jobBookingSection"><div class="jobSectionGrid"><input id="job_booking_date"></div></section></main><footer><button id="saveJob">Create Job</button></footer></div>';for(const id of ['registration','vehicle','make','model','customer_account','customer_email'])document.getElementById('job_'+id).value=preset[id]||'';};
 vm.runInNewContext(module,{window,document,AbortController,URLSearchParams,setTimeout,clearTimeout,Date});
 return {window,document,preset:()=>opened,openCount:()=>openCount};
}
test('saved internal and contractor vehicles open the real editor without any lookup',async()=>{
 for(const account of ['NMUK','NDS','Staff']){
  let lookups=0;const stored={registration:'RESCUE 2',vehicle:'Nissan Navara',customer_account:account,customer_email:'owner@example.test',lookup_local_only:true};
  const {window,document,preset}=setup({stored,lookup:()=>{lookups++;throw Error('Unexpected remote lookup');}});
  await window.VectaHaynesDashboardLookup.open('rescue 2');assert.equal(lookups,0);assert.equal(preset().customer_account,account);assert.equal(preset().customer_email,'owner@example.test');assert.equal(preset().status,'booked');assert.equal(document.querySelectorAll('#job_work_required').length,1);assert.equal(document.getElementById('job_mileage').value,'12345');assert.equal(document.querySelector('.bookingCurrentMileage'),null);assert.equal(document.querySelector('.jobBookingSection #job_mileage'),null);assert.equal(document.querySelector('.bookingLookupIdentity'),null);assert.equal(document.querySelector('.registrationBooking'),null);assert.equal(document.querySelector('#haynesLookupPage'),null);assert.ok(document.getElementById('saveJob'));assert.ok(document.getElementById('job_booking_date'));assert.deepEqual(Array.from(document.querySelector('.jobModalHeadActions').children).map(el=>el.textContent),['Print Job Card','Close']);
 }
});
test('new registration fills its vehicle without touching the booking fields',async()=>{
 const {window,document}=setup({lookup:async registration=>({registration,make:'Toyota',model:'Hilux',variant:'Diesel'})});
 await window.VectaHaynesDashboardLookup.open('AB12 CDE');assert.equal(document.getElementById('job_vehicle').value,'Toyota Hilux');assert.equal(document.querySelector('.bookingLookupIdentity'),null);assert.equal(document.querySelectorAll('#job_work_required').length,1);
});
test('late lookup cannot overwrite user vehicle edits or a closed/replaced form',async()=>{
 let resolve;const {window,document}=setup({lookup:()=>new Promise(r=>resolve=r)});
 const pending=window.VectaHaynesDashboardLookup.open('AB12 CDE');const input=document.getElementById('job_vehicle');input.value='Owner supplied model';input.dispatchEvent(new window.Event('input'));resolve({registration:'AB12CDE',make:'Toyota',model:'Hilux'});await pending;assert.equal(input.value,'Owner supplied model');
 let finish;window.VectaHaynesJobTools.lookup=()=>new Promise(r=>finish=r);const next=window.VectaHaynesDashboardLookup.open('XY12 ABC');document.getElementById('jobModal').classList.remove('open');finish({registration:'XY12ABC',make:'Nissan',model:'Micra'});await next;assert.equal(document.getElementById('job_vehicle').value,'');
});
test('failed unknown lookup leaves the existing form usable and unsaved',async()=>{
 const {window,document,preset}=setup({lookup:async()=>{throw Error('OFFLINE');}});await window.VectaHaynesDashboardLookup.open('AB12 CDE');assert.equal(preset().registration,'AB12CDE');assert.match(document.querySelector('.haynesJobTools [role="status"]').textContent,/enter the details and save/);assert.ok(document.getElementById('saveJob'));
});
test('phone focus does no fleet work; typing debounces and bounds saved suggestions',async()=>{
 const {window,document}=setup();let calls=0,received;
 window.VectaBookingVehicles.suggestions=(query,limit)=>{calls++;received=[query,limit];return Array.from({length:1000},(_,i)=>({value:'RESCUE '+i,label:'Nissan Navara'}));};
 window.VectaHaynesDashboardLookup.install();const input=document.getElementById('haynesDashboardRegistration');
 input.dispatchEvent(new window.Event('focus'));assert.equal(calls,0);assert.equal(document.querySelectorAll('#vectaPlateSuggestions [role=option]').length,0);
 input.setCustomValidity=()=>{};input.value='r';input.oninput({target:input});await new Promise(r=>setTimeout(r,170));assert.equal(calls,0);
 input.value='re';input.oninput({target:input});input.value='res';input.oninput({target:input});assert.equal(calls,0);
 await new Promise(r=>setTimeout(r,170));assert.equal(calls,1);assert.deepEqual(received,['RES',20]);assert.equal(document.querySelectorAll('#vectaPlateSuggestions [role=option]').length,20);
 input.value='';input.oninput({target:input});assert.equal(document.querySelectorAll('#vectaPlateSuggestions [role=option]').length,0);
});

test('Return, mobile form submit and the search button use the same standard job editor',()=>{
 for(const method of ['Return','form submit']){
  let lookups=0;
  const {window,document,preset,openCount}=setup({stored:{registration:'AB12 CDE',vehicle:'Nissan Navara'},lookup:()=>{lookups++;}});
  window.VectaHaynesDashboardLookup.install();
  const input=document.getElementById('haynesDashboardRegistration'),form=document.getElementById('haynesDashboardLookup');
  input.setCustomValidity=()=>{};
  assert.equal(input.getAttribute('enterkeyhint'),'go');
  input.value='ab12 cde';
  if(method==='Return'){
   const press=extra=>{const event=new window.Event('keydown',{bubbles:true,cancelable:true});Object.assign(event,{key:'Enter',...extra});input.dispatchEvent(event);return event;};
   assert.equal(press({isComposing:true}).defaultPrevented,false);assert.equal(openCount(),0);
   assert.equal(press({}).defaultPrevented,true);assert.equal(press({repeat:true}).defaultPrevented,true);
  }else{
   const event=new window.Event('submit',{bubbles:true,cancelable:true});form.dispatchEvent(event);assert.equal(event.defaultPrevented,true);
   assert.equal(form.querySelector('button').type,'submit');
  }
  assert.equal(openCount(),1);assert.equal(preset().registration,'AB12 CDE');assert.equal(input.value,'');
  assert.ok(document.querySelector('#jobModal.open #saveJob'));assert.equal(document.querySelector('#haynesLookupPage'),null);
  assert.equal(lookups,0);
 }
});

test('Return with a new registration opens an unsaved card immediately and looks it up once',async()=>{
 let count=0;
 const {window,document,preset,openCount}=setup({lookup:async registration=>{count++;return {registration,make:'Toyota',model:'Hilux'};}});
 window.VectaHaynesDashboardLookup.install();
 const input=document.getElementById('haynesDashboardRegistration');
 input.setCustomValidity=()=>{};input.value='xy12 abc';
 const enter=new window.Event('keydown',{bubbles:true,cancelable:true});enter.key='Enter';input.dispatchEvent(enter);
 assert.equal(openCount(),1);assert.equal(preset().registration,'XY12ABC');assert.ok(document.querySelector('#jobModal.open #saveJob'));
 await new Promise(r=>setTimeout(r,0));
 assert.equal(count,1);assert.equal(document.querySelector('#job_vehicle').value,'Toyota Hilux');
});

test('tapping a saved suggestion or choosing it with arrows and Return opens its card once',async()=>{
 for(const method of ['tap','keyboard']){
  let lookups=0;
  const {window,document,preset,openCount}=setup({lookup:()=>{lookups++;}});
  window.VectaBookingVehicles.resolve=value=>value==='RESCUE 2'?{registration:value,vehicle:'Nissan Navara',customer_account:'NMUK'}:null;
  window.VectaHaynesDashboardLookup.install();window.VectaHaynesDashboardLookup.install();
  const input=document.getElementById('haynesDashboardRegistration');
  input.setCustomValidity=()=>{};input.value='res';input.dispatchEvent(new window.Event('input',{bubbles:true}));
  await new Promise(r=>setTimeout(r,180));
  const list=document.getElementById('vectaPlateSuggestions'),option=list.querySelector('[role=option]');
  assert.equal(openCount(),0);assert.equal(lookups,0);assert.equal(input.getAttribute('aria-expanded'),'true');
  assert.ok(option.textContent.includes('RESCUE 2'));
  if(method==='tap')option.querySelector('strong').dispatchEvent(new window.Event('click',{bubbles:true}));
  else{
   for(const key of ['ArrowDown','Enter']){const event=new window.Event('keydown',{bubbles:true,cancelable:true});event.key=key;input.dispatchEvent(event);assert.equal(event.defaultPrevented,true);}
  }
  assert.equal(openCount(),1);assert.equal(preset().registration,'RESCUE 2');assert.equal(preset().customer_account,'NMUK');
  assert.equal(input.getAttribute('aria-expanded'),'false');assert.equal(list.hidden,true);
  assert.ok(document.querySelector('#jobModal.open #saveJob'));assert.equal(lookups,0);
 }
});

const html=readFileSync(new URL('../../index.html',import.meta.url),'utf8');
const bridge=html.slice(html.indexOf('window.VectaBookingVehicles='),html.indexOf('\n\ninit();',html.indexOf('window.VectaBookingVehicles=')));
test('production resolver uses fleet identifiers and preserves contractor and pool contacts',()=>{
 const fleetVehicles=[{id:'f1',registration:'RESCUE 2',model:'Nissan Navara',fleetGroup:'Nissan Internal',contactEmail:'internal@example.test'},{id:'f2',registration:'AB12 CDE',model:'Ford Transit',fleetGroup:'Contractor Fleet',customer:'NDS',contactEmail:'fleet@nds.test'},{id:'f3',registration:'POOL 1',model:'Nissan Qashqai',fleetGroup:'Pool Cars'}];
 const normReg=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const window={};
 vm.runInNewContext(bridge,{window,fleetVehicles,app:{vehicles:[],jobs:[]},normReg,knownRegistrationDetails:()=>null,cleanStoredRegistration:s=>s.toUpperCase(),fleetDisplayModel:s=>s,fleetNormaliseCustomer:s=>s,vectaJobIsDeletedForLists:()=>false});
 const internal=window.VectaBookingVehicles.resolve('rescue2');assert.equal(internal.customer_account,'NMUK');assert.equal(internal.nmuk_vehicle_type,'INTERNAL');assert.equal(internal.customer_email,'internal@example.test');assert.equal(internal.lookup_local_only,true);
 const contractor=window.VectaBookingVehicles.resolve('AB12CDE');assert.equal(contractor.customer_account,'NDS');assert.equal(contractor.customer_email,'fleet@nds.test');assert.equal(contractor.mileage,'');
 assert.equal(window.VectaBookingVehicles.resolve('POOL 1').nmuk_vehicle_type,'POOL');assert.equal(window.VectaBookingVehicles.resolve('UNKNOWN PLATE'),null);
});


test('government MOT results cannot fill the current mileage field with a historical reading',async()=>{
 const {window,document}=setup({stored:{registration:'AB12 CDE',vehicle:'Toyota Hilux'}});
 await window.VectaHaynesDashboardLookup.open('AB12CDE');
 const current=document.createElement('input');current.id='job_current_mileage';current.value='';document.querySelector('.jobModalHead').append(current);
 const start=html.indexOf('async function lookupVehicleForJob('),end=html.indexOf('\nfunction ',start);
 const context={window,document,dvsaAutoLookupSequence:0,normReg:s=>String(s).replace(/[^A-Z0-9]/g,''),fetchDvsaVehicle:async()=>({vehicle:'Toyota Hilux',latestMileage:120000,advisories:[]}),dvsaIsoDate:()=>'',dvsaAdvisoryArray:v=>v||[],refreshServicePricingAdvisor(){},updateJobVehicleDuePanel(){}};
 vm.createContext(context);vm.runInContext(html.slice(start,end),context);await context.lookupVehicleForJob({});
 assert.equal(document.getElementById('job_current_mileage').value,'');
 assert.equal(document.querySelector('.jobBookingSection #job_mileage'),null);
});

test('new booking repaints when colour arrives after the Haynes drawing',async()=>{
 const {window,document}=setup({lookup:async()=>({registration:'OE75NXX',make:'NISSAN',model:'Qashqai (J12)'})});
 let finish,requests=0,paints=0,colour='';
 window.VectaHaynesJobTools.lookupDashboardColour=()=>{requests++;return new Promise(r=>{finish=()=>{colour='Blue';r();};});};
 const opened=window.VectaHaynesDashboardLookup.open('OE75 NXX');
 document.getElementById('job_vehicle').addEventListener('change',()=>{if(colour==='Blue')paints++;});
 await opened;await new Promise(r=>setTimeout(r,0));assert.equal(requests,1);assert.equal(paints,0);
 finish();await new Promise(r=>setTimeout(r,0));assert.equal(paints,1);
});
test('late booking colour cannot repaint a replacement vehicle editor',async()=>{
 const {window,document}=setup({lookup:async()=>null});let finish,paints=0;
 window.VectaHaynesJobTools.lookupDashboardColour=()=>new Promise(r=>finish=r);
 await window.VectaHaynesDashboardLookup.open('OE75NXX');await new Promise(r=>setTimeout(r,0));
 document.getElementById('job_vehicle').addEventListener('change',()=>paints++);
 document.getElementById('job_registration').value='AB12CDE';finish();await new Promise(r=>setTimeout(r,0));assert.equal(paints,0);
});

test('registration lookup preserves the standard job card structure and actions',async()=>{
 const {window,document}=setup({lookup:async()=>({registration:'OE75NXX',make:'NISSAN',model:'Qashqai'})});
 const originalOpen=window.openJobModal;let originalElements;
 window.openJobModal=(...args)=>{originalOpen(...args);originalElements=Array.from(document.querySelector('#jobModal').querySelectorAll('*')).map(el=>[el,el.parentElement,el.className]);};
 await window.VectaHaynesDashboardLookup.open('OE75NXX');
 assert.equal(document.querySelectorAll('#jobModal *').length,originalElements.length);
 for(const [el,parent,classes] of originalElements){assert.equal(el.parentElement,parent);assert.equal(el.className,classes);}
 assert.equal(document.querySelector('.registrationBooking,.bookingLookupIdentity,.bookingVehicleEditor'),null);
 assert.deepEqual(Array.from(document.querySelector('.jobModalHeadActions').children).map(el=>el.textContent),['Print Job Card','Close']);
});

test('large saved history reads deletion tombstones once and excludes deleted suggestions',()=>{
 const window={};vm.runInNewContext(readFileSync(new URL('../../public/js/vecta-job-rules.js',import.meta.url),'utf8'),{window});
 let reads=0;const jobs=Array.from({length:10000},(_,i)=>({id:String(i),registration:'AB'+String(i).padStart(5,'0'),vehicle:'Ford Transit'}));
 jobs[0].status='deleted';
 vm.runInNewContext(bridge,{window,app:{vehicles:[],jobs},fleetVehicles:[],normReg:s=>String(s).toUpperCase().replace(/[^A-Z0-9]/g,''),vectaDeletedJobTombstones:()=>{reads++;return {'1':{deleted_at:'today'}};},vectaTerminalJobState:id=>id==='2'?{state:'deleted'}:null});
 assert.equal(window.VectaBookingVehicles.suggestions('').length,0);assert.equal(reads,0);
 const hits=window.VectaBookingVehicles.suggestions('AB',20);assert.equal(hits.length,20);assert.equal(reads,1);assert.equal(hits[0].value,'AB00003');
 assert.equal(window.VectaBookingVehicles.suggestions('Transit').length,20);
});


test('registration booking keeps the original contact fields and handlers in the pinned header',async()=>{
 const {window,document}=setup({stored:{registration:'AB12CDE',vehicle:'Toyota Hilux',customer_account:'NDS',customer_email:'contact@example.test',lookup_local_only:true}});
 const originalOpen=window.openJobModal;let emailInput,events=0;
 window.openJobModal=(...args)=>{originalOpen(...args);emailInput=document.getElementById('job_customer_email');emailInput.addEventListener('input',()=>events++);};
 await window.VectaHaynesDashboardLookup.open('AB12 CDE');
 assert.equal(document.getElementById('job_customer_email'),emailInput);
 assert.equal(document.querySelectorAll('#job_customer_email').length,1);
 assert.equal(emailInput.value,'contact@example.test');
 assert.equal(emailInput.closest('.jobModalHead'),document.querySelector('.jobModalHead'));
 assert.equal(document.querySelector('.bookingLookupIdentity'),null);
 assert.equal(document.querySelector('.jobContactSection').parentElement,document.querySelector('.jobCardHeaderDetails'));
 emailInput.value='updated@example.test';emailInput.dispatchEvent(new window.Event('input'));assert.equal(events,1);
 assert.ok(document.querySelector('.jobCardHeaderDetails .jobVehicleSection'));assert.equal(document.querySelector('.bookingVehicleEditor'),null);
});
