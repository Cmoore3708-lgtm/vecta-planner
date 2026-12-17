(function(root){
'use strict';
const palette={White:'#f5f5f2',Black:'#191b20',Silver:'#bfc3c8',Grey:'#626970',Blue:'#235b9a',Red:'#ac1727',Green:'#296145',Yellow:'#e5ba20',Orange:'#d56b22',Brown:'#77513b',Beige:'#c1ac88',Gold:'#b59a50',Purple:'#654282'};
const esc=v=>String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function kind(model){const s=String(model||'').toLowerCase();return /buggy|golf|elec.*cart/.test(s)?'cart':/pick.?up|ranger|navara|hilux/.test(s)?'pickup':/nv\s?200|ev\s?200|nv\s?400|interstar|primastar|transit|van|vito|sprinter|master|trafic|partner|berlingo/.test(s)?'van':/qashqai|juke|ariya|pathfinder|x.?trail|suv|defender/.test(s)?'suv':'car';}
function artwork(model,colour){const type=kind(model),paint=palette[Object.keys(palette).find(c=>c.toLowerCase()===String(colour||'').toLowerCase())]||'#bfc3c8';const body={car:'M24 72 L40 48 Q45 41 58 41 H115 L148 66 L181 73 Q190 77 190 88 V99 H18 V82 Z',suv:'M22 71 L40 34 H129 L155 65 L185 72 V103 H18 V82 Z',van:'M20 30 H134 L157 61 L182 69 V103 H18 Z',pickup:'M22 68 L41 35 H97 L123 68 H184 V103 H18 Z',cart:'M30 76 H132 L161 86 V103 H25 Z'}[type];const windows=type==='cart'?'<path d="M40 76 V29 H124 V76 M29 27 H136" fill="none" stroke="#475569" stroke-width="6"/><path d="M60 76 V60 H88 V76" fill="#475569"/>':type==='van'?'<path d="M104 38 H129 L148 64 H104 Z" fill="#b8d5e6"/>':type==='pickup'?'<path d="M47 43 H91 L109 65 H38 Z" fill="#b8d5e6"/>':'<path d="M48 49 H113 L136 66 H36 Z" fill="#b8d5e6"/>';
return '<svg viewBox="0 0 210 130" role="img" aria-label="Generic '+esc(model||type)+' illustration" xmlns="http://www.w3.org/2000/svg"><g transform="translate(210 0) scale(-1 1)"><ellipse cx="104" cy="113" rx="91" ry="7" fill="#0f172a" opacity=".10"/><path d="'+body+'" fill="'+paint+'" stroke="#475569" stroke-width="2"/>'+windows+'<path d="M20 94 H188" stroke="#64748b" stroke-width="3"/><rect x="170" y="77" width="14" height="8" rx="2" fill="#fff2bd"/>'+[49,154].map(x=>'<circle cx="'+x+'" cy="101" r="16" fill="#20252c"/><circle cx="'+x+'" cy="101" r="9" fill="#b5bcc4"/><circle cx="'+x+'" cy="101" r="3" fill="#475569"/>').join('')+'</g></svg>';}

const cacheKey='vecta_fleet_haynes_artwork_v2',catalog=new Map();
// Model/asset pairs already verified by the drawing audit. The usual permanent
// source cache serves these too; displaying one never opens the Haynes worker.
const nissanCatalogue=[['Qashqai (J11)','319004648'],['Qashqai (J12)','319106279'],['Pulsar','319004637'],['Juke','319004664'],['Leaf','319004630']].map(([model,asset])=>({make:'Nissan',model,imageUrl:'https://www.haynespro-assets.com/workshop/images/'+asset+'.svgz'}));
const modelKey=v=>String(v||'').toUpperCase().replace(/\b(NISSAN|FORD|MERCEDES(?: BENZ)?|INFINITI|CITROEN|RENAULT)\b/g,'').replace(/[^A-Z0-9]/g,'');
try{for(const entry of JSON.parse(root.localStorage?.getItem(cacheKey)||'[]'))if(entry.model&&/^https:\/\/www\.haynespro-assets\.com\/workshop\/images\/\d+\.(svgz?|png|jpe?g|webp)$/.test(entry.imageUrl))catalog.set(modelKey(entry.model),entry);}catch{}
function compatible(v,drawing){
 if(root.VectaHaynesJobTools?.compatibleArtwork)return root.VectaHaynesJobTools.compatibleArtwork(drawing,{make:v.make,model:v.model});
 if(!drawing)return false;
 const expected=modelKey(v.model),actual=modelKey(String(drawing.model||'').split(/[(/]/)[0]);
 if(expected&&actual&&expected!==actual&&!(/^[A-Z]+\d+$/.test(expected)&&actual.startsWith(expected)&&!/^\d/.test(actual.slice(expected.length))))return false;
 return !v.make||!drawing.make||String(v.make).toUpperCase().replace(/[^A-Z0-9]/g,'')===String(drawing.make).toUpperCase().replace(/[^A-Z0-9]/g,'');
}
function remember(v,drawing){if(drawing?.manual)return;if(!compatible(v,drawing))return;if(!root.VectaHaynesJobTools?.safeImage(drawing?.imageUrl))return;const key=modelKey(v.model);if(catalog.get(key)?.imageUrl===drawing.imageUrl)return;catalog.set(key,{model:v.model,imageUrl:drawing.imageUrl,make:drawing.make||'',source:'HaynesPro'});try{root.localStorage?.setItem(cacheKey,JSON.stringify([...catalog.values()]));}catch{}}
function modelArtwork(model){return catalog.get(modelKey(model))||null;}
// Internal fleet references are not road registrations. Match their description
// against saved Nissan drawings. Chris permits a representative variant when
// the model is known; a per-vehicle manual choice always wins.
function nissanDescription(model){
 const text=String(model||'').toUpperCase().replace(/\bNISSAN\b/g,'').replace(/\b(E|NV|NT)\s*-?\s*(\d+)/g,'$1$2').replace(/\bX\s*-?\s*TRAIL\b/g,'XTRAIL').replace(/[^A-Z0-9]+/g,' ').trim();
 const family=text.match(/\b(QASHQAI|JUKE|LEAF|MICRA|NOTE|PULSAR|ALMERA|PRIMERA|ARIYA|NAVARA|PATHFINDER|XTRAIL|NV200|E\s?NV200|NV300|NV400|NT400|PRIMASTAR|INTERSTAR|TOWNSTAR|350Z|370Z|GTR)\b/)?.[0];
 const codes=text.match(/\b(?:J1[012]|F1[056]|K1[0-4]|E1[12]|ZE[01]|D2[23]|T3[0-3]|M20|C13|P12)\b/g)||[];
 return {text,family:family?.replace(/\s/g,''),codes};
}
function internalMatch(v){
 const expected=nissanDescription(v.model);if(!expected.family)return {drawing:null,status:'missing'};
 const tools=root.VectaHaynesJobTools,safe=x=>tools?.safeImage(x?.imageUrl),nissan=x=>/^NISSAN$/i.test(String(x?.make||'').trim());
 // Reuse confirmed model choices, but never let a different model contaminate
 // the defaults. Variant uncertainty must not replace a known car with a cartoon.
 const chosen=(state().vehicles||[]).filter(x=>x.fleetGroup==='Nissan Internal'&&modelKey(x.model)===modelKey(v.model)&&safe(x.artwork)).map(x=>x.artwork);
 const exact=tools?.artworkSnapshot?.(v.registration,'Nissan',v.model);
 const distinct=items=>[...new Map(items.map(x=>[x.imageUrl,x])).values()];
 const familyMatch=x=>safe(x)&&nissan(x)&&nissanDescription(x.model).family===expected.family;
 const templates=distinct(chosen.filter(familyMatch));
 const candidates=distinct([...storedChoices(),...chosen,...(safe(exact)?[exact]:[])].filter(familyMatch));
 const precise=candidates.filter(x=>expected.codes.length&&expected.codes.every(code=>nissanDescription(x.model).codes.includes(code)));
 // Stable catalogue order keeps the representative consistent across devices;
 // a sole saved template retains the existing shared choice.
 const representative=nissanCatalogue.find(x=>familyMatch(x)&&candidates.some(c=>c.imageUrl===x.imageUrl));
 const drawing=precise.length?precise.sort((a,b)=>a.imageUrl.localeCompare(b.imageUrl))[0]:templates.length===1?templates[0]:representative||candidates.sort((a,b)=>a.imageUrl.localeCompare(b.imageUrl))[0]||null;
 return {drawing,status:drawing?'matched':'missing'};
}
function drawingFor(v){if(root.VectaHaynesJobTools?.safeImage(v.artwork?.imageUrl))return {...v.artwork,manual:true};if(v.fleetGroup==='Nissan Internal'){if(root.VectaHaynesJobTools?.safeImage(v.artwork?.imageUrl))return v.artwork;return internalMatch(v).drawing;}const tools=root.VectaHaynesJobTools,hit=tools?.artworkSnapshot?.(v.registration,v.make,v.model)||tools?.snapshot?.(v.registration,v.make,v.model);if(hit?.imageUrl&&(hit.manual||compatible(v,hit))){remember(v,hit);return hit;}const saved=catalog.get(modelKey(v.model));return (saved&&compatible(v,saved)?saved:null)||tools?.genericImage?.({make:v.make,model:v.model})||null;}
function displayColour(v){return v.colour||v.color||(v.fleetGroup==='Nissan Internal'?'White':root.VectaHaynesJobTools?.dashboardColour?.({registration:v.registration})||'');}
function paint(cell,v,drawing){const colour=displayColour(v);if(cell.matches?.('button[data-fleet-image]')&&v.fleetGroup==='Nissan Internal'){cell.setAttribute('aria-label','Choose image and colour for '+(v.registration||v.model||'internal vehicle'));cell.title=drawing?.imageUrl?'Click to change image or colour':'Choose image once — description needs a saved Nissan image';}const key=[v.model,colour,drawing?.imageUrl].join('|');if(cell.dataset.imageKey===key)return;cell.dataset.imageKey=key;cell.replaceChildren();const fallback=()=>{cell.innerHTML=artwork(v.model,colour);};if(!drawing?.imageUrl){fallback();return;}
 const img=document.createElement('img');img.alt='HaynesPro '+(v.model||'vehicle');img.dataset.vehicleSource=drawing.imageUrl;img.src=root.VectaVehicleImage&&root.VectaHaynesJobTools?.artworkUrl?root.VectaHaynesJobTools.artworkUrl(drawing.imageUrl):drawing.imageUrl;img.loading='lazy';img.dataset.vehicleImage='';img.dataset.vehicleCrop='tight';img.dataset.vehicleLogo='separate';img.dataset.registration=v.registration||'';img.dataset.colour=colour;img.dataset.vehicleName=[drawing.make||v.make,drawing.model||v.model].filter(Boolean).join(' ');let retries=0;img.onerror=()=>{if(retries>=2){img.title='Saved vehicle image is temporarily unavailable; its stored choice has been retained.';return;}setTimeout(()=>{if(!img.isConnected||img.dataset.personalised)return;if(!root.VectaVehicleImage)img.src=drawing.imageUrl;delete img.dataset.personalising;root.VectaVehicleImage?.mount(cell);},++retries===1?1500:5000);};cell.appendChild(img);root.VectaVehicleImage?.mount(cell);
}
function state(){return root.__vectaFleetState?.()||{vehicles:root.fleetVehicles||[],save:root.saveFleet,render:root.render};}
const jobArtworkPickers=new WeakMap();
function bindJobArtwork(node,context){
 if(!context){if(jobArtworkPickers.delete(node)){node.removeAttribute('role');node.removeAttribute('aria-label');node.removeAttribute('tabindex');}return;}
 jobArtworkPickers.set(node,context);node.tabIndex=0;node.setAttribute('role','button');node.setAttribute('aria-label','Choose a vehicle image');
}
const contexts=new Map(),normalReg=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function vehicle(id){return (state().vehicles||[]).find(v=>String(v.id)===String(id))||contexts.get(String(id));}
function imageVehicle(node){
 const fleetId=node.closest?.('[data-fleet-image]')?.dataset.fleetImage||node.closest?.('[data-fleet-artwork-id]')?.dataset.fleetArtworkId;
 if(fleetId&&vehicle(fleetId))return vehicle(fleetId);
 const registration=normalReg(node.dataset.registration);if(!registration)return null;
 const matches=(state().vehicles||[]).filter(v=>normalReg(v.registration)===registration);
 if(matches.length===1)return matches[0];if(matches.length>1)return null;
 const drawing=root.VectaHaynesJobTools?.artworkSnapshot?.(registration)||root.VectaHaynesJobTools?.snapshot?.(registration);
 const id='registration:'+registration,v={id,registration,make:drawing?.make||node.dataset.vehicleMake||'',model:drawing?.model||node.dataset.vehicleName||'Vehicle',colour:root.VectaHaynesJobTools?.dashboardColour?.({registration})||node.dataset.colour||'',transient:true};contexts.set(id,v);return v;
}
async function persistChoice(v,changes){
 const choice={...v,...changes},fleet=state();
 if(!v.transient&&fleet.saveImageFields){
  await fleet.saveImageFields({...v},changes);
  Object.assign(v,changes);
 }
 const drawing=choice.artwork||drawingFor(choice);
 if(v.transient||v.fleetGroup!=='Nissan Internal'&&normalReg(v.registration)&&choice.artwork?.imageUrl){
  if(!drawing?.imageUrl)throw Error('Select a stored image before saving.');
  if(v.transient||root.VectaHaynesJobTools?.saveManualArtwork)await root.VectaHaynesJobTools.saveManualArtwork({registration:v.registration,make:v.make||drawing.make,model:v.model||drawing.model,imageUrl:drawing.imageUrl,colour:choice.colour});
 }
 if(v.transient||!fleet.saveImageFields){
  Object.assign(v,changes,{updated_at:new Date().toISOString()});
  if(!v.transient&&await fleet.save()===false)throw Error('The image and colour have not synced yet. Please retry.');
 }
}
function refreshImages(v){
 const drawing=drawingFor(v);if(!drawing?.imageUrl)return;
 for(const wrapper of document.querySelectorAll('[data-vehicle-picker]')){if(wrapper.querySelector('img')||wrapper.closest('.fleetColourPicker'))continue;const target=imageVehicle(wrapper);if(target?.id!==v.id)continue;const img=document.createElement('img');img.dataset.registration=v.registration||'';if(!v.transient)img.dataset.fleetArtworkId=v.id;img.alt='Saved vehicle image';wrapper.replaceChildren(img);}
 for(const previous of document.querySelectorAll('img[data-registration],img[data-fleet-artwork-id]')){
  let img=previous;
  if(img.closest('.fleetColourPicker'))continue;
  const match=img.dataset.fleetArtworkId?String(img.dataset.fleetArtworkId)===String(v.id):normalReg(v.registration)&&normalReg(img.dataset.registration)===normalReg(v.registration);
  if(!match)continue;
  // Detach pending old renders so a late supplier response cannot undo this choice.
  img=previous.cloneNode(false);previous.replaceWith(img);
  img.dataset.vehicleSource=drawing.imageUrl;img.dataset.haynesSource=drawing.imageUrl;img.dataset.colour=v.colour;img.setAttribute('data-vehicle-image','');delete img.dataset.personalised;delete img.dataset.personalising;img.src=root.VectaHaynesJobTools?.artworkUrl?.(drawing.imageUrl)||drawing.imageUrl;root.VectaHaynesJobTools?.trackTimedArtwork?.(img.closest('.job'),img);root.VectaVehicleImage?.mount(img.parentElement);
 }
}

function visible(cell){if(!cell.isConnected||document.hidden)return false;if(!cell.getBoundingClientRect)return true;const box=cell.getBoundingClientRect();return box.width>0&&box.height>0&&box.bottom>=0&&box.top<root.innerHeight;}
let mountGeneration=0;
function mount(){
 accessibleImages();
 const generation=++mountGeneration;
 // Read geometry before painting: alternating reads and writes forces layout
 // once per vehicle. Yield between small batches so controls stay responsive.
 const cells=Array.from(document.querySelectorAll('[data-fleet-image]')).filter(visible);
 if(!cells.length)return;
 const loading=root.VectaHaynesJobTools?.hydrateSharedArtwork?.();if(loading)loading.then(ok=>{if(ok)mount();});
 const vehicles=new Map((state().vehicles||[]).map(v=>[String(v.id),v]));
 let offset=0;
 function batch(){if(generation!==mountGeneration)return;const end=Math.min(offset+3,cells.length);
  for(;offset<end;offset++){const cell=cells[offset];if(!cell.isConnected)continue;const v=vehicles.get(cell.dataset.fleetImage);if(!v)continue;const drawing=drawingFor(v);paint(cell,v,drawing);}
  if(offset<cells.length)setTimeout(batch,16);
 }
 batch();
}
async function saveColour(id,colour){const v=vehicle(id);if(!v||!palette[colour])throw Error('Choose a valid vehicle colour.');await persistChoice(v,{colour});refreshImages(v);return v;}
function forJob(job){const all=(state().vehicles||[]).filter(v=>v.fleetGroup==='Nissan Internal'||v.artwork),id=job.fleet_vehicle_id||job.vehicle_id,registration=String(job.registration||'').toUpperCase().replace(/[^A-Z0-9]/g,'');const ids=id?all.filter(v=>String(v.id)===String(id)):[],matches=ids.length?ids:all.filter(v=>registration&&String(v.registration||'').toUpperCase().replace(/[^A-Z0-9]/g,'')===registration);if(matches.length!==1)return null;const v=matches[0];return {vehicle:{...v,colour:displayColour(v)},drawing:v.artwork?{...v.artwork,manual:true}:drawingFor(v)};}
const registrationKey=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
function siteOnly(registration){
 const key=registrationKey(registration);
 if(!key)return null;
 const matches=(state().vehicles||[]).filter(v=>registrationKey(v.registration)===key);
 return matches.length===1&&matches[0].fleetGroup==='Nissan Internal'&&matches[0].roadGoing===false?matches[0]:null;
}
function siteOnlyJob(job,fleet=siteOnly(job.registration)){
 if(!fleet||job.no_vehicle)return job;
 const model=String(fleet.model||'').trim(),drawing=drawingFor(fleet);
 const make=String(fleet.make||(model&&drawing?.model&&registrationKey(drawing.model).includes(registrationKey(model))?drawing.make:'')||'').trim();
 const vehicle=[make&&!(model.toUpperCase()===make.toUpperCase()||model.toUpperCase().startsWith(make.toUpperCase()+' '))?make:'',model].filter(Boolean).join(' ');
 const sameModel=!!model&&registrationKey(job.model||job.vehicle).includes(registrationKey(model))&&(!make||!job.make||registrationKey(job.make)===registrationKey(make));
 return {...job,registration:fleet.registration,vehicle,make,model,customer_account:'NMUK',nmuk_vehicle_type:'Internal',colour:fleet.colour||fleet.color||'',
  fuel_type:sameModel?job.fuel_type||'':'',engine_size:sameModel?job.engine_size||'':'',
  mileage:sameModel?job.mileage||'':'',mot_due:'',mot_status:'',mot_advisories:[],dvsa_mot_tests:[],dvsa_last_checked:''};
}
function applySiteOnlyFields(found){
 for(const key of ['vehicle','make','model','fuel_type','engine_size','colour','mileage','mot_due','mot_status','mot_advisories','dvsa_mot_tests','dvsa_last_checked']){
  const field=document.getElementById('job_'+key);
  if(field)field.value=Array.isArray(found[key])?JSON.stringify(found[key]):found[key]||'';
 }
}
function autofillKnownRegistration(regValue,found,fleetIsContractorIncome){if(!found)return false;var site=siteOnly(regValue);if(site)applySiteOnlyFields(found);var reg=document.getElementById('job_registration');if(reg&&found.registration)reg.value=found.registration;[['vehicle',found.vehicle],['customer_id',found.customer_id],['customer_name',found.customer_name],['customer_phone',found.customer_phone],['customer_email',found.customer_email],['mileage',found.mileage],['nmuk_vehicle_type',found.nmuk_vehicle_type]].forEach(function(pair){var el=document.getElementById('job_'+pair[0]);if(el&&pair[1]!==null&&pair[1]!==undefined&&String(pair[1]).trim()!=='')el.value=pair[1]});var account=document.getElementById('job_customer_account');if(account&&found.customer_account){var wanted=String(found.customer_account||'').trim(),options=Array.from(account.options||[]),exact=options.find(function(o){return String(o.value||'').toUpperCase()===wanted.toUpperCase()});if(exact)account.value=exact.value;else if(wanted.toUpperCase()==='STAFF')account.value='Staff';else if(wanted.toUpperCase()==='NMUK')account.value='NMUK';else if(wanted.toUpperCase()==='CONTRACTOR'||fleetIsContractorIncome(wanted))account.value='CONTRACTOR';account.dispatchEvent(new Event('change',{bubbles:true}))}var email=document.getElementById('job_customer_email');if(email)email.dispatchEvent(new Event('change',{bubbles:true}));if(site)document.getElementById('job_vehicle')?.dispatchEvent(new Event('change'));return true}
function storedChoices(includeModelLibrary=false){const entries=[...(root.VectaHaynesJobTools?.storedArtwork?.({includeModelLibrary})||[]),...catalog.values(),...nissanCatalogue,{make:'Nissan',model:'LEAF (new generation, turquoise)',imageUrl:'/assets/vehicles/nissan-leaf-new-turquoise.webp'}];const unique=new Map();for(const entry of entries)if(root.VectaHaynesJobTools?.safeImage(entry.imageUrl))unique.set(entry.imageUrl,entry);return [...unique.values()];}
async function saveArtwork(id,drawing,colour){
 const v=vehicle(id);if(!v||!palette[colour]||!root.VectaHaynesJobTools?.safeImage(drawing?.imageUrl))throw Error('Choose a stored vehicle image and colour.');
 if(!storedChoices().some(x=>x.imageUrl===drawing.imageUrl)&&v.artwork?.imageUrl!==drawing.imageUrl)throw Error('This image is no longer in the stored catalogue.');
 const artwork={make:String(drawing.make||''),model:String(drawing.model||''),imageUrl:drawing.imageUrl};
 await persistChoice(v,{artwork,colour});refreshImages(v);
 // Internal IDs can be blank/shared. Keep the choice on this fleet record only.
 return v;
}
async function openArtwork(id,job=null,trigger=null){
 const v=job?{model:job.name,colour:job.colour}:vehicle(id);if(!v)return;
 document.getElementById('fleetColourPicker')?.remove();const dialog=document.createElement('dialog');dialog.id='fleetColourPicker';dialog.className='fleetColourPicker';
 dialog.innerHTML='<header><div><small>VEHICLE IMAGE & COLOUR</small><h2>'+esc(v.registration||v.model||'Internal vehicle')+'</h2></div><button type="button" data-close aria-label="Close image picker">×</button></header><div class="fleetColourPreview"></div><label>Find a stored vehicle<input type="search" data-image-search placeholder="Search make or model"></label><div class="fleetStoredImages" role="group" aria-label="Stored vehicle images"></div><div class="fleetColourChoices">'+Object.entries(palette).map(([name,hex])=>'<button type="button" data-colour="'+name+'"><i style="background:'+hex+'"></i>'+name+'</button>').join('')+'</div><p role="status">Loading stored images…</p><button class="primary" type="button" data-save-image>Save image & colour</button>';
 document.body.appendChild(dialog);dialog.showModal();let selected=job?job.drawing:drawingFor(v),colour=Object.keys(palette).find(c=>c.toLowerCase()===String(displayColour(v)).toLowerCase())||'Silver',choices=[];
 const preview=()=>{const cell=dialog.querySelector('.fleetColourPreview');delete cell.dataset.imageKey;paint(cell,{...v,colour,color:colour},selected);dialog.querySelectorAll('[data-colour]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.colour===colour)));dialog.querySelector('[data-save-image]').textContent=job?'Use this image':selected?.imageUrl?'Save image & colour':'Save colour';if(job)dialog.querySelector('[data-save-image]').disabled=!selected?.imageUrl;};
 const paintChoices=()=>{const text=dialog.querySelector('[data-image-search]').value.toLowerCase();const list=dialog.querySelector('.fleetStoredImages');list.innerHTML='';for(const drawing of choices.filter(x=>[x.make,x.model].join(' ').toLowerCase().includes(text)).slice(0,24)){const button=document.createElement('button');button.type='button';button.className='fleetStoredImageChoice';button.setAttribute('aria-label',[drawing.make,drawing.model].join(' '));button.setAttribute('aria-pressed',String(selected?.imageUrl===drawing.imageUrl));const picture=document.createElement('span');button.appendChild(picture);paint(picture,{...v,colour},drawing);const label=document.createElement('span');label.textContent=[drawing.make,drawing.model].join(' ');button.appendChild(label);button.onclick=()=>{selected=drawing;preview();paintChoices();};list.appendChild(button);} };
 const close=()=>{dialog.remove();if(trigger){trigger.focus();return;}document.querySelector('[data-fleet-image="'+CSS.escape(String(id))+'"]')?.focus();};dialog.querySelector('[data-close]').onclick=close;dialog.addEventListener('cancel',e=>{e.preventDefault();close();});dialog.querySelector('[data-image-search]').oninput=paintChoices;dialog.querySelectorAll('[data-colour]').forEach(b=>b.onclick=()=>{colour=b.dataset.colour;preview();});
 dialog.querySelector('[data-save-image]').onclick=async()=>{const save=dialog.querySelector('[data-save-image]');save.disabled=true;try{if(job){if(!job.active()||!selected?.imageUrl){close();return;}job.apply({...selected,colour});close();return;}if(selected?.imageUrl)await saveArtwork(id,selected,colour);else await saveColour(id,colour);state().render?.();close();}catch(error){dialog.querySelector('[role="status"]').textContent=error.message;save.disabled=false;}};
 function loadChoices(){
  choices=storedChoices(!!job);if(v.fleetGroup==='Nissan Internal')choices=choices.filter(x=>/^NISSAN$/i.test(String(x.make||'').trim()));
  const family=nissanDescription(v.model).family;choices.sort((a,b)=>Number(nissanDescription(b.model).family===family)-Number(nissanDescription(a.model).family===family));
  if(!job)selected=selected||drawingFor(v);
  preview();paintChoices();
  dialog.querySelector('[role="status"]').textContent=job?(choices.length?'Choose an illustration for this job card.':'No stored images are available on this device yet.'):selected?.imageUrl?'Image matched. Choose a colour or select a different image.':internalMatch(v).status==='ambiguous'?'Several images match. Choose the correct model once; matching descriptions will reuse it.':choices.length?'Choose a stored vehicle image and colour.':'No stored image matches yet. Search for another model.';
 }
 loadChoices();try{await root.VectaHaynesJobTools?.hydrateSharedArtwork?.({refresh:true});if(dialog.isConnected)loadChoices();}catch{}
}
function open(id){return openArtwork(id);}
function activateImage(e){
 if(e.target.closest?.('.fleetColourPicker,.mechanicQueueCard'))return;
 const node=e.target.closest?.('[data-fleet-image],[data-vehicle-picker],img[data-registration],img[data-fleet-artwork-id]');if(!node)return;
 const jobTrigger=node.closest?.('[data-vehicle-picker]'),getJob=jobArtworkPickers.get(jobTrigger),job=getJob?.();
 if(job?.active()){e.preventDefault();e.stopImmediatePropagation();openArtwork(null,job,jobTrigger);return;}
 const v=imageVehicle(node);if(!v)return;e.preventDefault();e.stopImmediatePropagation();openArtwork(v.id);
}
document.addEventListener('click',activateImage,true);
document.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches?.('[data-vehicle-picker],img[data-registration],img[data-fleet-artwork-id]'))activateImage(e);},true);
function accessibleImages(){for(const img of document.querySelectorAll('[data-vehicle-picker],img[data-registration],img[data-fleet-artwork-id]')){if(jobArtworkPickers.has(img.closest?.('[data-vehicle-picker]'))||img.closest('.fleetColourPicker,.mechanicQueueCard')||img.matches('[data-vehicle-picker]')&&img.querySelector('img')||(!img.dataset.registration&&!img.dataset.fleetArtworkId))continue;img.tabIndex=0;img.setAttribute('role','button');img.setAttribute('aria-label','Change vehicle image and colour '+(img.dataset.registration||''));img.title='Click to change vehicle image and colour';}}
let scheduled=false;function schedule(){if(scheduled)return;scheduled=true;setTimeout(()=>{scheduled=false;mount();},100);}
new MutationObserver(records=>{if(records.some(record=>!record.target.closest?.('[data-fleet-image],.fleetColourPreview')&&Array.from(record.addedNodes||[]).some(node=>node.nodeType===1&&(node.matches?.('[data-fleet-image],[data-vehicle-picker],img[data-registration],img[data-fleet-artwork-id]')||node.querySelector?.('[data-fleet-image],[data-vehicle-picker],img[data-registration],img[data-fleet-artwork-id]')))))schedule();}).observe(document.body,{childList:true,subtree:true});
document.addEventListener('scroll',schedule,{capture:true,passive:true});root.addEventListener?.('resize',schedule,{passive:true});document.addEventListener('visibilitychange',schedule);mount();
root.VectaFleetImages={siteOnly,siteOnlyJob,autofillKnownRegistration,bindJobArtwork,imageVehicle,refreshImages,forJob,storedChoices,saveArtwork,openArtwork,kind,artwork,modelKey,modelArtwork,drawingFor,saveColour,mount};
})(window);
