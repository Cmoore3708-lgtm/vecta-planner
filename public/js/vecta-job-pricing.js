(function(root){
 'use strict';
 let editor=null,generation=0,abort=null,debounce=null,tyreDialog=null,tyreController=null;
 const el=id=>document.getElementById(id),value=id=>el(id)?.value||'',money=p=>'£'+(p/100).toLocaleString('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const partNames={oil:'Engine oil',oil_filter:'Oil filter',air_filter:'Air filter',cabin_filter:'Cabin filter'};
 const serviceScope=p=>/^(gsf-|service-estimate-)/.test(p.id)||((p.cost_price===null||p.cost_price===''||p.cost_price===undefined)&&/^(?:Engine oil|Oil|Oil filter|Air filter|Cabin filter|Pollen filter)(?: — cost to confirm)?$/i.test(p.description));
function jobPartDisplayName(p){
  var description=String(p.description||'').trim();
  // Keep manual descriptions intact; shorten only the supplier-generated format.
  if(!/^(?:GSF\s*[·:]|ESTIMATED COST\b)/i.test(description))return description;
  var kind=(String(p.id||'').match(/-(oil_filter|air_filter|cabin_filter|fuel_filter|spark_plugs|oil)$/)||[])[1];
  var names={oil_filter:'Oil filter',air_filter:'Air filter',cabin_filter:'Cabin filter',fuel_filter:'Fuel filter',spark_plugs:'Spark plugs',oil:'Engine oil'};
  var name=names[kind]||'';
  if(!name){
    if(/\boil filter\b/i.test(description))name='Oil filter';
    else if(/\b(?:cabin|pollen) filter\b/i.test(description))name='Cabin filter';
    else if(/\bair filter\b/i.test(description))name='Air filter';
    else if(/\bfuel filter\b/i.test(description))name='Fuel filter';
    else if(/\bspark plugs?\b/i.test(description))name='Spark plugs';
    else if(/\b(?:engine|motor) oil\b/i.test(description))name='Engine oil';
  }
  if(!name)return description;
  if(name==='Oil filter'&&/\bspin[\s-]*on\b/i.test(description))name+=' – spin on';
  if(name==='Engine oil'){
    var grade=description.match(/\b\d{1,2}W\s*[-–]?\s*\d{2}\b/i),pack=description.match(/\bGSF\s+(\d+(?:\.\d+)?)L pack\b/i);
    if(grade)name+=' '+grade[0].toUpperCase().replace(/\s+/g,'').replace(/^(\d+W)[–-]?(\d+)$/,'$1-$2');
    if(pack)name+=' · '+pack[1]+'L';
  }
  if(/^ESTIMATED COST\b/i.test(description))name+=' (est.)';
  else if(/\b(?:cost unavailable|availability unconfirmed)\b/i.test(description))name+=' (check)';
  return name;
}
function jobPartRowHtml(p,uid){
  p=p||{};
  var description=String(p.description||''),name=jobPartDisplayName(p),panelId='job-part-details-'+uid();
  return '<div class="jobPartRow" data-job-part data-part-id="'+esc(p.id||uid())+'" data-part-original-description="'+esc(description)+'" data-part-display-description="'+esc(name)+'"'+(Number.isSafeInteger(p.oil_estimate_pence)?' data-oil-estimate="'+p.oil_estimate_pence+'"':'')+(p.tyre_selection?' data-tyre-selection="'+esc(JSON.stringify(p.tyre_selection))+'"':'')+'>'+
    '<input type="text" data-part-description aria-label="Part description" placeholder="Part description" title="'+esc(description)+'" value="'+esc(name)+'">'+
    '<label class="jobPartCost"><span aria-hidden="true">£</span><input type="number" data-part-cost-price aria-label="Unit cost excluding VAT (£)" placeholder="Cost" min="0" step="0.01" value="'+esc(p.cost_price==null?'':Number(p.cost_price).toFixed(2))+'"></label>'+
    '<button type="button" class="jobPartDetailsToggle" data-toggle-part-details aria-label="Details, quantity and ordering for '+esc(name||'this part')+'" aria-expanded="false" aria-controls="'+esc(panelId)+'" title="Part details">⋯</button>'+
    (Number.isSafeInteger(p.oil_estimate_pence)&&!window.VECTA_MECHANIC_DEPLOYMENT?'<small style="grid-column:1/-1">Oil estimate · £'+(p.oil_estimate_pence/100).toFixed(2)+' inc VAT · '+(/^ESTIMATED COST/i.test(description)?'Guide allowance':'GSF pricing')+' · included in service estimate</small>':'')+
    '<div class="jobPartDetailPanel" id="'+esc(panelId)+'" data-part-detail-panel hidden><label class="jobPartQuantity">Qty <input type="number" data-part-quantity aria-label="Part quantity" min="1" step="1" value="'+esc(p.quantity||1)+'"></label>'+
    '<label class="jobPartCheck"><input type="checkbox" data-part-ordered-edit '+(p.ordered?'checked':'')+'>Ordered</label><label class="jobPartCheck"><input type="checkbox" data-part-arrived-edit '+(p.arrived?'checked':'')+'>Arrived</label>'+
    '<button type="button" class="jobPartRemove" data-remove-job-part aria-label="Remove part" title="Remove part">×</button>'+
    (description!==name?'<p class="jobPartSupplierDetail">'+esc(description)+'</p>':'')+'</div></div>';
}
 function types(){return editor.api.jobTypeValues(value('job_job_type'));}
 function registration(){return value('job_registration').toUpperCase().replace(/\s/g,'');}
 function input(){if(root.isBatteryElectricFuel?.(root.jobEditorFuel?.()))return null;const service=types().find(t=>/^(Interim|Full) Service$/i.test(t));return service?{registration:registration(),service,mileage:null,range:editor.api.jobPartsRangeDisplay(editor?.job)||'Mid Range'}:null;}
 function fingerprint(){return JSON.stringify([editor.api.gatherJobPartsEditor().filter(serviceScope),editor.api.gatherPrivatePricingItems().filter(p=>/^(Interim|Full) Service\b/i.test(p.description)),value('job_vat_mode')]);}
 function styles(){for(const name of ['vecta-tyre-booking','vecta-tyre-positions','vecta-job-pricing']){if(document.querySelector('link[data-job-pricing="'+name+'"]'))continue;const link=document.createElement('link');link.rel='stylesheet';link.href='/js/'+name+'.css';link.dataset.jobPricing=name;document.head.appendChild(link);}}
 function showActivity(busy){document.querySelectorAll('.templateBtns [data-template]').forEach(b=>{if(/^(Interim|Full) Service$/i.test(b.dataset.template))b.setAttribute('aria-busy',String(busy&&b.classList.contains('selected')));});}
 function status(text,busy=false){showActivity(busy);if(!editor?.node.isConnected)return;editor.status.textContent=text;editor.panel.classList.toggle('is-checking',busy);editor.panel.setAttribute('aria-busy',String(busy));editor.retry.disabled=busy;editor.retry.textContent=busy?'Looking up prices…':'Refresh service prices';}
 function renderAdvisor(box=el('servicePricingAdvisor')){
  if(!box||!editor?.node.isConnected||editor.node!==el('job_registration'))return false;
  // Remove the previous loading/offer view even when no priced invoice row exists.
  if(box.querySelector('.job-service-loading,[data-service-offer]')){box.innerHTML='';box.style.display='none';}
  const request=input();if(!request)return false;
  if(editor.lookupKey===JSON.stringify(request)&&editor.busy){box.innerHTML='<div class="job-service-loading" role="status"><span class="job-price-spinner" aria-hidden="true"></span><div><strong>Looking up oil and filter prices…</strong><p>'+esc(request.service==='Full Service'?'Engine oil, oil filter, air filter and cabin filter':'Engine oil and oil filter')+'</p></div></div>';box.style.display='';return true;}
  if(editor.lookupKey===JSON.stringify(request)&&editor.pending){
   const pending=editor.pending,vat=value('job_vat_mode'),amount=vat==='ex_vat'?Math.round(pending.totalPence/1.2):pending.totalPence;
   box.style.display='';box.innerHTML='<div data-service-offer role="status"><div class="servicePricingActions"><div><strong>'+esc(request.service)+' price ready</strong><div class="servicePricingNote">The service details changed during lookup. Use this price to replace the service invoice lines.</div></div><div class="servicePricingPrice">'+money(amount)+'<small class="job-price-vat">'+(vat==='ex_vat'?'ex VAT':vat==='no_vat'?'No VAT':'inc VAT')+'</small></div></div><p class="servicePricingNote">'+esc(pending.label)+'</p><button type="button" class="btn dark" data-use-service-price>Use service price</button></div>';
   box.querySelector('[data-use-service-price]').onclick=editor.apply.onclick;return true;
  }
  if(editor.lookupKey===JSON.stringify(request)&&editor.notice){
   box.style.display='';box.innerHTML='<div data-service-offer role="status"><strong>Service price needs checking</strong><p class="servicePricingNote">'+esc(editor.notice)+'</p><button type="button" class="btn" data-retry-service-price>Refresh service prices</button></div>';
   box.querySelector('[data-retry-service-price]').onclick=serviceLookup;return true;
  }
  const row=Array.from(el('privatePricingRows')?.children||[]).find(row=>row.querySelector('.privatePriceDescription')?.value.startsWith(request.service+' — ')&&/ — (GSF|guide price|estimate)\b/.test(row.querySelector('.privatePriceDescription').value));
  if(!row)return false;
  const description=row.querySelector('.privatePriceDescription').value,amount=Number(row.querySelector('.privatePriceAmount').value);if(!Number.isFinite(amount))return false;
  const estimated=/ — (guide price|estimate)\b/.test(description),vat=value('job_vat_mode');
  box.style.display='';box.innerHTML='<div class="servicePricingActions"><div><strong>'+esc(request.service)+(estimated?' estimate':' price')+'</strong><div class="servicePricingNote">'+(estimated?'Estimated total · supplier prices incomplete':'Calculated from GSF parts and your saved pricing rules')+'</div></div><div class="servicePricingPrice">'+money(Math.round(amount*100))+'<small class="job-price-vat">'+(vat==='ex_vat'?'ex VAT':vat==='no_vat'?'No VAT':'inc VAT')+'</small></div></div>';
  return true;
 }
 async function post(body,signal){const response=await fetch('/api/service-price',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Vecta-Workshop':'1'},body:JSON.stringify({...body,workshop:true}),signal,cache:'no-store'});const data=await response.json().catch(()=>{throw Error('Supplier prices are unavailable.');});if(!response.ok)throw Error(data.status==='UNAUTHORISED'?'Workshop manager sign-in required.':'The supplier quote could not be added. Refresh prices and retry.');return data;}
 function parts(rows,scope){
  const existing=editor.api.gatherJobPartsEditor(),retained=existing.filter(p=>!scope(p)||p.ordered||p.arrived);
  const kind=p=>p.id?.match(/(?:gsf-.+|service-estimate)-(oil_filter|air_filter|cabin_filter|oil)$/)?.[1]||p.description.toLowerCase().replace(/^engine oil$/,'oil').replaceAll(' ','_');
  const protectedKinds=new Set(retained.filter(scope).map(kind));
  const next=retained.concat(rows.filter(p=>!protectedKinds.has(kind(p))));
  const holder=document.createElement('div');holder.innerHTML=editor.api.jobPartsEditorHtml({customer_note:'[[JOB_PARTS_URI:'+encodeURIComponent(JSON.stringify(next))+']]'});
  el('jobPartsEditor').innerHTML=holder.querySelector('#jobPartsEditor').innerHTML;
  editor.api.bindJobPartsEditor();
  const select=el('job_parts_status');if(select&&next.some(p=>!p.arrived))select.value=next.every(p=>p.ordered)?'Awaiting parts':'Parts need ordering';
 }
 const bookedTyreRow=row=>root.VectaBookingRules?.bookedTyreLine?.(row.dataset.workDescription)!=null;
 function price(description,pence,kind){
  const rows=el('privatePricingRows'),all=Array.from(rows.children);
  const matches=all.filter(row=>kind==='service'?/^(?:Interim|Full) Service\b/i.test(row.querySelector('.privatePriceDescription').value):(!bookedTyreRow(row)&&(row.dataset.supplierKey===kind||row.querySelector('.privatePriceDescription').value.startsWith('Tyres · '+kind.slice(5)+' · ')||/^Tyres$/i.test(row.querySelector('.privatePriceDescription').value))));
  let row=matches[0];
  if(!row){const holder=document.createElement('div');holder.innerHTML=editor.api.privatePricingRowHtml({description,price:0},rows.children.length);row=holder.firstElementChild;rows.appendChild(row);}
  matches.slice(1).forEach(r=>r.remove());row.dataset.supplierKey=kind;
  row.querySelector('.privatePriceDescription').value=description;
  row.querySelector('.privatePriceAmount').value=(pence/(value('job_vat_mode')==='ex_vat'?120:100)).toFixed(2);
  editor.api.bindPrivatePricing();editor.api.syncPrivatePricingTotal(true);renderAdvisor();
 }
 function isWaitingForFuel(active){return typeof root.jobEditorFuel==='function'&&!root.jobEditorFuel()&&(active.isNewJob||registration()!==String(active.job?.registration||'').toUpperCase().replace(/\s/g,''));}
 function serviceLookup(){
  clearTimeout(debounce);abort?.abort();const current=++generation,active=editor;if(!active?.node.isConnected)return;
  const request=input();
  active.apply.hidden=true;active.pending=null;active.notice='';active.busy=false;active.lookupKey=request&&JSON.stringify(request);
  active.panel.hidden=!request;if(!request){status('Select a service to look up prices.');renderAdvisor();return;}
  if(!/^[A-Z0-9]{5,8}$/.test(request.registration)){status('Enter a registration to look up oil and filter prices.');renderAdvisor();return;}
  if(isWaitingForFuel(active)){active.waitingForFuel=true;status('Waiting for the vehicle fuel type.');renderAdvisor();return;}
  active.waitingForFuel=false;
  const key=JSON.stringify(request),before=fingerprint();abort=new AbortController();const signal=abort.signal;
  const valid=()=>current===generation&&editor===active&&active.node.isConnected&&JSON.stringify(input())===key;
  const finish=()=>{showActivity(false);active.busy=false;active.retry.disabled=false;active.retry.textContent='Refresh service prices';active.panel.classList.remove('is-checking');active.panel.setAttribute('aria-busy','false');};
  const offer=(label,totalPence,apply,expiresAt)=>{
   finish();
   const accept=()=>{
    if(!valid())return;
    active.pending=null;active.apply.hidden=true;
    if(expiresAt&&expiresAt<=Date.now()){active.notice='This service price has expired. Refresh service prices to try again.';status(active.notice);renderAdvisor();return;}
    apply();renderAdvisor();
   };
   if(fingerprint()===before)accept();
   else{active.pending={label,totalPence};status(label+' Your edits were kept. Select Use service price to apply.');active.apply.hidden=false;active.apply.onclick=accept;renderAdvisor();}
  };
  const useEstimate=(data,reason)=>{
   if(!valid())return;
   if(JSON.stringify(data.request)!==key||!Number.isSafeInteger(data.totalPence)||data.totalPence<=0||!Array.isArray(data.parts)||!Array.isArray(data.missingKinds))throw Error('The service estimate could not be read.');
   const label=reason+' Estimated costs: '+data.missingKinds.map(k=>partNames[k]||k).join(', ')+'. The service total includes these estimates.';
   offer(label,data.totalPence,()=>{parts(data.parts,serviceScope);price(request.service+' — estimate',data.totalPence,'service');status(label);});
  };
  const fallback=async reason=>{
   if(!valid())return;
   // A timed-out worker can still have recent costs for this registration.
   try{const data=await post({...request,action:'estimate'},AbortSignal.any([signal,AbortSignal.timeout(5000)]));if(data.status==='ESTIMATED'){useEstimate(data,reason);return;}}catch{/* Workshop connection unavailable. */}
   if(!valid())return;
   try{if(root.vectaOfflineServiceEstimate){useEstimate(root.vectaOfflineServiceEstimate(request),reason);return;}}catch{/* Keep the job editable even if no usable estimate can be made. */}
   finish();active.notice=reason+' Select Refresh service prices to try again.';status(active.notice);renderAdvisor();
  };
  active.busy=true;status('Looking up oil and filter prices… '+(request.service==='Full Service'?'Engine oil, oil filter, air filter and cabin filter.':'Engine oil and oil filter.'),true);renderAdvisor();
  const started=Date.now();
  void(async()=>{try{
   while(valid()&&Date.now()-started<165000){
    const data=await post(request,AbortSignal.any([signal,AbortSignal.timeout(12000)]));
    if(!valid())return;
    if(data.status==='PENDING'){await new Promise(r=>setTimeout(r,2000));continue;}
    if(data.status==='ESTIMATED'){useEstimate(data,'GSF could not price every required part.');return;}
    if(data.status!=='MATCHED'||!data.quote||!Array.isArray(data.parts)){await fallback('GSF prices are unavailable.');return;}
    const quote=data.quote;
    if(quote.expiresAt<=Date.now()||JSON.stringify(quote.request)!==key)throw Error('Quote expired. Refresh prices to retry.');
    const missing=(data.missingKinds||quote.items?.filter(p=>p.estimated).map(p=>p.kind)||[]).map(k=>partNames[k]||k);
    const label=quote.guidePrice?'Estimated service price ready. '+(missing.length?'Missing GSF prices: '+missing.join(', ')+'. These costs are clearly marked as estimated.':'Some supplier availability is unconfirmed.'):'Calculated from the oil and filter prices returned by GSF.';
    offer(label,quote.totalPence,()=>{parts(data.parts,serviceScope);price(request.service+(quote.guidePrice?' — guide price':' — GSF'),quote.totalPence,'service');status(label);},quote.expiresAt);return;
   }
   await fallback('GSF lookup timed out.');
  }catch(error){if(valid()&&!signal.aborted)await fallback(error.message||'GSF lookup unavailable.');}
  finally{if(current===generation&&editor===active){finish();renderAdvisor();}}})();
 }
 function closeTyres(){const dialog=tyreDialog;tyreDialog=null;tyreController?.dispose();tyreController=null;if(dialog){dialog.close();dialog.remove();}}
 function removeTyres(){
  if(!editor)return true;
  const tyre=p=>p.tyre_selection||/^tyre-/.test(p.id);
  if(editor.api.gatherJobPartsEditor().some(p=>tyre(p)&&(p.ordered||p.arrived))){
   const message='These tyres are already ordered or received. Update their ordering status before removing them.';
   if(tyreDialog)tyreDialog.querySelector('[data-status]').textContent=message;else root.alert(message);
   return false;
  }
  parts([],tyre);closeTyres();return true;
 }
 function tyreName(choice){return choice.brand+' '+choice.model+(choice.allSeason===true?' (All season)':'');}
 function openTyres(active){
  closeTyres();styles();
  const existing=active?.api.gatherJobPartsEditor().find(p=>p.tyre_selection||p.id==='tyre-booking'),saved=existing?.tyre_selection;
  const form={registration:active?value('job_registration'):'',vehicle:active?value('job_vehicle'):'',vehicle_colour:active?value('job_colour'):'',tyre_size:saved?.size||'',tyre_positions:saved?.positions?.slice()||[],tyre_brand:saved?.brand||'',tyre_choice:saved?.category||'',tyre_prices_checked:false};
  root.VectaTyrePositions.initialise(form);
  const vehicle=active&&root.VectaHaynesJobTools?.storedDrawing({registration:form.registration,make:value('job_make'),model:value('job_model'),vehicle:form.vehicle})||null;
  const dialog=document.createElement('dialog');tyreDialog=dialog;dialog.className='job-tyre-dialog';dialog.setAttribute('aria-label','Tyre sizes, prices and wheels');
  const digits=form.tyre_size.match(/^(\d{3})\/(\d{2})R(\d{2})$/)?.slice(1)||['','',''];
  dialog.innerHTML='<div class="job-tyre-head"><div><small>'+esc(form.registration)+'</small><h2>Select your tyres</h2></div><button type="button" class="btn" data-close>Close</button></div><div class="tyre-picker tyre-position-picker"><div class="tyre-size-field"><span id="jobTyreSizeLabel">Enter your tyre size</span><div class="tyre-search-row"><div class="tyre-size-parts" role="group" aria-labelledby="jobTyreSizeLabel">'+['width','profile','rim'].map((p,i)=>(i?'<span aria-hidden="true">'+(i===1?'/':'R')+'</span>':'')+'<input data-tyre-part="'+p+'" aria-label="Tyre '+p+'" placeholder="'+['205','55','16'][i]+'" value="'+esc(digits[i])+'" inputmode="numeric" maxlength="'+(i===0?3:2)+'" autocomplete="off">').join('')+'</div><button type="button" class="tyre-check-button" data-check>Check Live<br>Prices</button></div></div><p data-status class="tyre-guide-status" role="status" aria-live="polite">Enter the three numbers, then press Check Live Prices.</p><div data-options class="tyre-options"></div>'+root.VectaTyrePositions.html(form,vehicle)+'</div><div class="job-tyre-foot"><span data-summary>Select a tyre and the wheels to replace.</span><button type="button" class="btn green" data-save disabled>Use selected tyres</button></div><button type="button" class="job-tyre-remove" data-remove>Remove Tyres from this job</button>';
  document.body.appendChild(dialog);dialog.showModal();dialog.addEventListener('close',()=>{if(tyreDialog===dialog)closeTyres();});dialog.querySelector('[data-close]').onclick=closeTyres;
  const remove=dialog.querySelector('[data-remove]');
  if(active)remove.onclick=()=>active.api.applyTemplate('Tyres');
  else remove.remove();
  const fields=Array.from(dialog.querySelectorAll('[data-tyre-part]')),message=dialog.querySelector('[data-status]'),options=dialog.querySelector('[data-options]'),save=dialog.querySelector('[data-save]'),check=dialog.querySelector('[data-check]');
  if(!active)save.remove();
  let state={status:'idle',result:null},saving=false;
  const currentChoice=()=>state.status==='matched'&&state.result?.size===root.VectaTyreBooking.sizeKey(form.tyre_size)&&state.result.quantity===(form.tyre_quantity||1)&&Date.now()-root.VectaTyreBooking.priceTime(state.result)<300000?state.result.options.find(g=>g.category===form.tyre_choice)?.choices.find(c=>c.brand===form.tyre_brand):null;
  function draw(){
   const selected=currentChoice(),busy=['waiting','loading'].includes(state.status),q=form.tyre_quantity;
   message.textContent=({idle:'Enter the three numbers, then press Check Live Prices.',waiting:'Checking live database for availability & prices…',loading:'Checking live database for availability & prices…',unavailable:'Live prices unavailable. Check the worker connection and retry.',stale:'Prices could not be refreshed. Check live prices again.',matched:root.VectaTyreBooking.priceNote(state.result)})[state.status]||'';
   message.classList.toggle('is-checking',busy);check.disabled=busy||saving;check.textContent=busy?'Checking…':'Check Live Prices';
   options.innerHTML=[['Budget','budget'],['Mid-range','midrange'],['Premium','premium']].map(([label,category])=>{
    const group=state.status==='matched'?state.result?.options.find(g=>g.category===category):null,choices=group?.choices||[],chosen=selected?.category===category;
    return '<div class="tyre-guide-card '+(chosen?'selected':'')+'"><div class="tyre-option"><picture class="tyre-roll-picture"><source media="(prefers-reduced-motion: reduce)" srcset="/assets/tyre-axle-still.webp"><img class="tyre-cutout" src="/assets/tyre-axle-'+(chosen?'rolling':'still')+'.webp" alt="" width="240" height="240"></picture><strong>'+label+'</strong></div><div class="tyre-brand-choices"><span class="tyre-brand-label">Choose your brand</span>'+(choices.map((c,i)=>'<button type="button" class="tyre-brand-choice '+(chosen&&c.brand===selected.brand?'selected':'')+'" data-category="'+category+'" data-choice="'+i+'" aria-pressed="'+Boolean(chosen&&c.brand===selected.brand)+'" aria-label="'+esc(tyreName(c)+', '+money(c.unitPence)+' per tyre')+'" '+(saving?'disabled':'')+'>'+root.VectaTyreBooking.brandLogo(c.brand)+'<span class="tyre-guide-price">'+money(c.unitPence)+(c.allSeason===true?'<small class="job-tyre-season">All season</small>':'')+'</span></button>').join('')||'<span class="tyre-brand-empty">'+(busy?'Checking prices…':state.status==='matched'?'No stock for this quantity':'£TBC')+'</span>')+'<small class="tyre-guide-unit">per tyre · fully fitted</small></div><span class="tyre-guide-total">'+(chosen?q+' tyre'+(q===1?'':'s')+': '+money(selected.unitPence*q):'Choose a brand')+'</span></div>';
   }).join('');
   options.querySelectorAll('[data-choice]').forEach(button=>button.onclick=()=>{form.tyre_choice=button.dataset.category;form.tyre_brand=state.result.options.find(g=>g.category===form.tyre_choice).choices[Number(button.dataset.choice)].brand;draw();});
   const selector=dialog.querySelector('#tyrePositions');if(selector&&selector.hidden===form.tyre_prices_checked)selector.outerHTML=root.VectaTyrePositions.html(form,vehicle);
   root.VectaTyrePositions.mount(form,()=>{tyreController.update(form.tyre_size,form.tyre_quantity||1);draw();});
   dialog.querySelectorAll('[data-tyre-position]').forEach(button=>button.disabled=saving);
   save.disabled=saving||!selected||!q;save.textContent=saving?'Adding tyres…':'Use selected tyres';
   dialog.querySelector('[data-summary]').textContent=selected&&q?tyreName(selected)+' · '+form.tyre_positions.join(', ')+' · '+money(selected.unitPence*q)+' inc VAT':'Select a tyre and the wheels to replace.';
  }
  tyreController=root.VectaTyreBooking.createController({delay:0,onChange(next){state=next;if(dialog.isConnected)draw();}});
  function invalidate(){form.tyre_size=fields[0].value+'/'+fields[1].value+'R'+fields[2].value;form.tyre_prices_checked=false;form.tyre_brand='';tyreController.update('',1);}
  function search(){if(!root.VectaTyreBooking.sizeKey(form.tyre_size)){message.textContent='Enter all three numbers, for example 205 / 55 R 16.';fields.find(f=>f.value.length!==Number(f.maxLength||f.getAttribute('maxlength')))?.focus();return;}form.tyre_prices_checked=true;tyreController.update(form.tyre_size,form.tyre_quantity||1,{refresh:true});}
  fields.forEach((field,index)=>{field.oninput=()=>{field.value=field.value.replace(/\D/g,'').slice(0,index?2:3);invalidate();if(field.value.length===(index?2:3)&&index<2)fields[index+1].focus();};field.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();search();}};field.onpaste=event=>{const raw=event.clipboardData?.getData('text')||'',digits=raw.replace(/\D/g,'');if(!root.VectaTyreBooking.sizeKey(raw)&&digits.length!==7)return;event.preventDefault();[digits.slice(0,3),digits.slice(3,5),digits.slice(5,7)].forEach((v,i)=>fields[i].value=v);invalidate();fields[2].focus();};});check.onclick=search;
  save.onclick=async()=>{
   const choice=currentChoice();if(!choice||!form.tyre_quantity||saving)return;
   const bookedLines=active.api.gatherPrivatePricingItems().filter(line=>root.VectaBookingRules?.bookedTyreLine?.(line.work_description)!=null);
   if(bookedLines.some(line=>root.VectaBookingRules.bookedTyreOverlap(line,form.tyre_positions))){
    message.textContent='The booking already has a tyre invoice line for these wheels, or its wheel positions are unknown. Edit or remove that line first.';return;
   }
   // Disjoint wheels are separate work, even when the tyre size matches.
   const replacingId=existing?.id==='tyre-booking'&&bookedLines.length?null:existing?.id;
   const selection={size:state.result.size,quantity:form.tyre_quantity,category:choice.category,brand:choice.brand,model:choice.model,positions:form.tyre_positions.slice()},key='tyre-'+selection.size;
   if(active.api.gatherJobPartsEditor().some(p=>(p.id===key||p.id===replacingId)&&(p.ordered||p.arrived))){message.textContent='These tyres are already ordered or received. Update their ordering status before replacing the selection.';return;}
   const before=JSON.stringify([active.api.gatherJobPartsEditor(),active.api.gatherPrivatePricingItems()]);saving=true;fields.forEach(f=>f.disabled=true);draw();
   try{
    const data=await post({action:'tyreParts',tyre_size:selection.size,tyre_quantity:selection.quantity,tyre_positions:selection.positions,tyre_choice:choice.category,tyre_brand:choice.brand,tyre_guide:{...choice,size:selection.size,quantity:selection.quantity}},AbortSignal.timeout(12000));
    if(editor!==active||!active.node.isConnected||tyreDialog!==dialog||value('job_registration')!==form.registration||!types().some(t=>/^tyres$/i.test(t)))return;
    if(before!==JSON.stringify([active.api.gatherJobPartsEditor(),active.api.gatherPrivatePricingItems()]))throw Error('This job changed while prices were checked. Select Use selected tyres again.');
    if(data.status!=='MATCHED'||!data.parts?.length||!Number.isSafeInteger(data.totalPence))throw Error('Tyre prices could not be verified. Refresh prices and retry.');
    const oldKey=replacingId;
    parts(data.parts.map(p=>({...p,id:key,tyre_selection:selection})),p=>p.id===key||p.id===oldKey||(!p.cost_price&&/^Tyres$/i.test(p.description)));
    if(saved?.size&&oldKey&&oldKey!==key){Array.from(el('privatePricingRows').children).filter(r=>!bookedTyreRow(r)&&r.querySelector('.privatePriceDescription')?.value.startsWith('Tyres · '+saved.size+' · ')).forEach(r=>r.remove());}
    price('Tyres · '+selection.size+' · '+tyreName(choice)+' × '+selection.quantity+' · '+selection.positions.join(', '),data.totalPence,key);closeTyres();
   }catch(error){if(tyreDialog===dialog){saving=false;fields.forEach(f=>f.disabled=false);draw();message.textContent=error.message;}}
  };
  draw();fields[0].focus();
 }
 function install(job,api,isNewJob=false){
  generation++;abort?.abort();clearTimeout(debounce);closeTyres();styles();
  const node=el('job_registration');if(!node)return;
  const panel=document.createElement('div');panel.className='jobFormSection job-live-pricing';
  panel.innerHTML='<div class="job-live-heading"><span class="job-price-spinner" aria-hidden="true"></span><b>Service parts &amp; price</b></div><p role="status" aria-live="polite">Select Refresh service prices to check GSF.</p><button type="button" class="btn" data-service>Refresh service prices</button> <button type="button" class="btn" data-apply hidden>Use service price</button>';
  const choices=document.querySelector('.jobModalCard .templateBtns');if(choices)choices.after(panel);else el('jobPartsEditor').closest('section').before(panel);
  editor={node,job,api,panel,isNewJob,status:panel.querySelector('p'),retry:panel.querySelector('[data-service]'),apply:panel.querySelector('[data-apply]'),busy:false};
  panel.hidden=!input();editor.retry.onclick=serviceLookup;if(renderAdvisor())status('Saved service price and parts are shown below.');
  const active=editor;
  installRetailLabour(active);
  let lastPlate=registration();
  node.addEventListener('input',()=>{
   if(editor!==active||!node.isConnected)return;
   const plate=registration();
   if(plate===lastPlate)return;
   lastPlate=plate;
   generation++;abort?.abort();clearTimeout(debounce);active.busy=false;active.pending=null;active.notice='';active.apply.hidden=true;status('Registration changed. Refresh service prices for this vehicle.');renderAdvisor();closeTyres();
   // Restoring a saved card must never initiate pricing. A deliberate service
   // selection or refresh can still wait for the user to finish entering a plate.
   if((isNewJob||active.lookupKey)&&input())debounce=setTimeout(serviceLookup,600);
  });
  el('job_fuel_type')?.addEventListener('change',()=>{
   if(editor!==active||!node.isConnected)return;
   if(root.isBatteryElectricFuel?.(root.jobEditorFuel?.())){
    generation++;abort?.abort();clearTimeout(debounce);active.pending=null;active.busy=false;active.lookupKey=null;active.apply.hidden=true;panel.hidden=true;status('');renderAdvisor();
   }else if(active.waitingForFuel)serviceLookup();
  });
  el('privatePricingRows')?.addEventListener('input',()=>renderAdvisor());
  el('job_vat_mode')?.addEventListener('change',()=>renderAdvisor());
 }
 function installRetailLabour(active){
  const add=el('addPrivatePriceItem'),account=el('job_customer_account'),vat=el('job_vat_mode');
  const isRetail=account=>/^Staff$/i.test(account)||active.api.fleetIsContractorIncome?.(account);
  if(!add||!account||!vat||root.VECTA_MECHANIC_DEPLOYMENT||el('privatePricingRows')?.dataset.websiteBooking==='true')return;
  const tool=document.createElement('div'),hours=document.createElement('input'),button=document.createElement('button');
  hours.type='number';hours.min='0.25';hours.max='100';hours.step='0.25';hours.placeholder='Billable hours';hours.setAttribute('aria-label','Billable labour hours');
  button.type='button';button.className='btn';button.textContent='Add labour at £60/hr inc VAT';
  tool.append(hours,button);add.after(tool);
  const sync=()=>{tool.hidden=!isRetail(account.value)||vat.value==='no_vat';};
  account.addEventListener('change',sync);account.addEventListener('input',sync);vat.addEventListener('change',sync);sync();
  button.onclick=()=>{
   sync();if(tool.hidden)return;
   const quantity=Number(hours.value);
   if(!quantity||!hours.reportValidity()){hours.focus();return;}
   const rows=el('privatePricingRows'),wrap=document.createElement('div');
   if(!root.vectaReviewFittingOverlap(rows,'manual'))return;
   const rates=root.VectaRetailRates;
   const price=rates.amount(Math.round(quantity*rates.labourGrossPence),vat.value);
   wrap.innerHTML=active.api.privatePricingRowHtml({description:'Labour · '+quantity+' '+(quantity===1?'hour':'hours'),price},rows.children.length);
   rows.appendChild(wrap.firstElementChild);active.api.bindPrivatePricing();active.api.syncPrivatePricingTotal(true);hours.value='';
  };
 }
 function selected(name,added){
  if(!editor)return;
  if(/^(interim|full) service$/i.test(name))serviceLookup();
  if(/^tyres$/i.test(name)&&added)openTyres(editor);
 }
 function addDesktopTyreTab(nav){
  const previous=nav.querySelector('[data-tyre-lookup]');
  const settings=nav.querySelector('[data-view="settings"]');
  if(!settings){previous?.remove();return;}
  if(previous)return;
  const button=document.createElement('button');
  button.type='button';
  button.dataset.tyreLookup='';
  button.textContent='TYRES';
  button.setAttribute('aria-haspopup','dialog');
  button.onclick=()=>openTyres(null);
  settings.after(button);
 }
 root.VectaJobPricing={addDesktopTyreTab,install,selected,removeTyres,renderAdvisor,partDisplayName:jobPartDisplayName,partRowHtml:jobPartRowHtml};
})(window);

window.applyPoolMotPresetPrice = function applyPoolMotPresetPrice(){
  const value=id=>String(document.getElementById(id)?.value||'').trim().toUpperCase();
  const pool=value('job_customer_account')==='NMUK'&&value('job_nmuk_vehicle_type')==='POOL';
  document.querySelectorAll('#privatePricingRows [data-mot-preset]').forEach(row=>{
    const amount=row.querySelector('.privatePriceAmount');
    if(!amount||!row.querySelector('.privatePriceDescription')?.value.trim())return;
    if(pool&&row.dataset.poolMotPrice===undefined){
      // The row is a generated MOT preset, regardless of the configured tariff.
      row.dataset.poolMotPrice=amount.value;
      amount.value='0';
    }else if(!pool&&row.dataset.poolMotPrice!==undefined){
      if(amount.value==='0')amount.value=row.dataset.poolMotPrice;
      delete row.dataset.poolMotPrice;
    }
  });
};

(function(){
function privatePricingRepairScope(registration,work){
  return {registration:String(registration||'').toUpperCase().replace(/\s/g,''),work:String(work||'').trim().replace(/\s+/g,' ').toLowerCase()};
}
window.vectaPrivatePricingRowHtml=function(item,index,esc){item=item||{};var rawPrice=item.price,priceValue=(rawPrice===undefined||rawPrice===null||String(rawPrice).trim()==='')?'':Number(rawPrice);return '<div class="privatePricingRow" data-price-row="'+index+'"'+(item.motPreset?' data-mot-preset="true"':'')+(typeof item.work_description==='string'?' data-work-description="'+esc(item.work_description)+'"':'')+(item.repair_quote?' data-repair-quote="'+esc(JSON.stringify(item.repair_quote))+'"':'')+(item.repair_scope?' data-repair-scope="'+esc(JSON.stringify(item.repair_scope))+'"':'')+'><div class="field privatePricingDescriptionField"><textarea aria-label="Invoice description" class="privatePriceDescription" rows="1" placeholder="e.g. Front brake pads">'+esc(item.description||'')+'</textarea></div><div class="field"><label>Price (£)</label><input class="privatePriceAmount" aria-label="Price (£)" type="number" min="0" step="5" value="'+(priceValue===''?'':esc(priceValue))+'" placeholder="0.00"></div><button type="button" class="btn danger privatePricingRemove" title="Remove item" aria-label="Remove item">×</button></div>'};
window.vectaDetachRepairQuote=function(row){
  if(!row.dataset.repairQuote)return;
  try{if(!row.dataset.repairScope)row.dataset.repairScope=JSON.stringify(JSON.parse(row.dataset.repairQuote).request)}
  catch(e){row.dataset.repairScope='{}'}
  delete row.dataset.repairQuote;
};
window.vectaStaleRepairPriceRows=function(){
  var rows=document.getElementById('privatePricingRows'),reg=document.getElementById('job_registration'),work=document.getElementById('job_work_required');
  if(!rows||!reg||!work)return [];
  var current=privatePricingRepairScope(reg.value,work.value);
  return Array.from(rows.children).filter(function(row){
    if(!row.dataset.repairScope&&!row.dataset.repairQuote)return false;
    try{var request=row.dataset.repairScope?JSON.parse(row.dataset.repairScope):JSON.parse(row.dataset.repairQuote).request;
      var bound=privatePricingRepairScope(request.registration,request.work);
      return !bound.registration||!bound.work||bound.registration!==current.registration||bound.work!==current.work;
    }catch(e){return true}
  });
};
window.vectaReviewFittingOverlap=function(rows,adding){
  const scope=row=>{
    try{return JSON.parse(row.dataset.repairScope||'null');}catch{return null;}
  };
  const hasOverlap=Array.from(rows.children).some(row=>{
    if(!(Number(row.querySelector('.privatePriceAmount')?.value)>0))return false;
    const text=String(row.querySelector('.privatePriceDescription')?.value||'').trim();
    const managed=!!(row.dataset.repairScope||row.dataset.repairQuote);
    if(adding==='repair')return !managed&&/^Labour · \d+(?:\.\d+)? hours?$/i.test(text);
    return managed&&(scope(row)?.kind==='fitting'||/^(?:TEST REPLAY — )?Fit .+ — \d+(?:\.\d+)? hours at £50\/hour/i.test(text));
  });
  return !hasOverlap||window.confirm('This quote would include both automatic fitting and a separate labour line. Add both only if the extra labour is for separate work.');
};
window.vectaCanSaveRepairPrices=function(){
  if(!window.vectaStaleRepairPriceRows().length)return true;
  window.alert('The parts and labour prices are for different work or a different vehicle. Restore the original details, replace the breakdown, or remove the old repair prices before saving.');
  return false;
};
})();
