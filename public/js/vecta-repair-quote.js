(function(){
 'use strict';
 var messages={SETUP_REQUIRED:'Automatic parts and labour lookup needs its PC setup completing.',SETTINGS_REQUIRED:'The GSF and Haynes repair lookup needs calibrating on the PC.',OFFLINE:'The repair lookup worker is offline. Start it on the workshop PC, then try again.',LOGIN_REQUIRED:'Sign in to GSF or Haynes in the repair worker’s browser on the workshop PC.',REVIEW_REQUIRED:'The vehicle variant or compatible parts need checking. No automatic price has been added.',LABOUR_REVIEW_REQUIRED:'The Haynes replacement operation or labour time needs checking. No fitting time has been assumed.',OUT_OF_STOCK:'No confirmed compatible part is currently in stock.',UNSUPPORTED_OPERATION:'This work does not have a confirmed automatic lookup. Price it manually; no estimate was added.',BUSY:'The PC is checking other quotes. Please try again shortly.',DAILY_LIMIT:'The lookup limit has been reached. Please price this quote manually.',INVALID_REQUEST:'Enter the registration and one specific replacement job.',UNAVAILABLE:'The lookup could not be completed. Please try again or price the quote manually.'};
 var money=function(p){return '£'+(p/100).toFixed(2);};
 var esc=function(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});};
 function mount(job,pricing){
  if(window.VECTA_MECHANIC_DEPLOYMENT===true||typeof window.vectaStaleRepairPriceRows!=='function'||typeof window.vectaReviewFittingOverlap!=='function')return;
  if(!pricing||['rowHtml','bind','syncTotal','itemsFromNote'].some(function(name){return typeof pricing[name]!=='function';}))return;
  var modal=document.getElementById('jobModal'),work=document.getElementById('job_work_required'),status=document.getElementById('job_status');
  if(!modal||!work||!status||!['quote','booked','in_progress'].includes(status.value)||job?.archived===true||!document.getElementById('privatePricingRows')||document.getElementById('vectaRepairQuote'))return;
  var panel=document.createElement('section');panel.id='vectaRepairQuote';
  panel.innerHTML='<button type="button" class="btn primary rqOpen" aria-haspopup="dialog" data-rq-open>Parts &amp; labour</button><div data-rq-stale hidden><p role="status">The old parts and labour are for different work or a different vehicle. Restore the original details, replace the breakdown, or remove the old repair prices before saving.</p><button type="button" class="btn" data-rq-remove-stale>Remove old repair prices</button></div><dialog class="rqDialog" aria-labelledby="rqTitle"><header class="rqDialogHead"><h3 id="rqTitle">Parts &amp; labour</h3><button type="button" class="btn rqClose" data-rq-close aria-label="Close parts and labour">×</button></header><div class="rqVehicle"><strong data-rq-registration class="rqPlate"></strong><span data-rq-vehicle></span></div><label class="rqPartLabel" for="rqPartRequired">Part required (supply &amp; fit)</label><input id="rqPartRequired" data-rq-part-input type="text" maxlength="120" placeholder="e.g. Front brake pads" autocomplete="off"><div class="rqActions"><button type="button" class="primary" data-rq-find>Find price</button><button type="button" class="btn" data-rq-replay hidden>Test captured FV65 JTY quote</button><button type="button" class="btn" data-rq-cancel hidden>Cancel lookup</button></div><p class="rqStatus" role="status" aria-live="polite">Enter the part you would like supplied and fitted.</p><div data-rq-result></div></dialog>';
  var sections=modal.querySelector('.jobCardSections');if(sections)sections.prepend(panel);else work.closest('.jobWorkSection').appendChild(panel);
  var dialog=panel.querySelector('dialog'),openButton=panel.querySelector('[data-rq-open]'),partInput=panel.querySelector('[data-rq-part-input]'),partTouched=false;
  var find=panel.querySelector('[data-rq-find]'),cancel=panel.querySelector('[data-rq-cancel]'),message=panel.querySelector('.rqStatus'),result=panel.querySelector('[data-rq-result]'),generation=0,controller=null,timer=null,quote=null,lastKey='',appliedKey='',additionalDrafts=[],additionalKey='',originalHours=null;
  function normalWork(value){return String(value||'').trim().replace(/\s+/g,' ');}
  function existingRepair(){var raw=String(work.value||'');return !/[\r\n]/.test(raw)&&/^(?:supply\s*(?:and|&)\s*fit|replace|fit|renew|change)\s+/i.test(raw.trim())?normalWork(raw):'';}
  function suppliedWork(value){var v=normalWork(value);return !v||/^(?:supply\s*(?:and|&)\s*fit|replace|fit|renew|change)\s+/i.test(v)?v:'Supply and fit '+v;}
  var read=function(){return {registration:String((document.getElementById('job_registration')||{}).value||'').toUpperCase().replace(/\s/g,''),work:partTouched?suppliedWork(partInput.value):existingRepair()};};
  function syncVehicle(){panel.querySelector('[data-rq-registration]').textContent=read().registration||'NO REG';var vehicle=(document.getElementById('job_vehicle')||{}).value||job?.vehicle||'';panel.querySelector('[data-rq-vehicle]').textContent=String(vehicle);}
  function syncPart(){if(!partTouched)partInput.value=existingRepair().replace(/^(?:supply\s*(?:and|&)\s*fit|replace|fit|renew|change)\s+/i,'');}
  function closeDialog(){stop();if(typeof dialog.close==='function'&&dialog.open)dialog.close();else dialog.removeAttribute('open');openButton.focus?.();}
  openButton.onclick=function(){syncVehicle();syncPart();if(quote&&Date.parse(quote.expiresAt)<=Date.now()){invalidate();message.textContent='Lookup price expired. Refresh before reusing it.';}if(!dialog.open){if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');}partInput.focus?.();};
  panel.querySelector('[data-rq-close]').onclick=closeDialog;
  dialog.addEventListener('cancel',function(e){e.preventDefault();closeDialog();});
  partInput.addEventListener('input',function(){partTouched=true;invalidate();});
  partInput.addEventListener('keydown',function(e){if(e.key==='Enter'){e.preventDefault();if(!find.disabled)lookup(false);}});
  syncVehicle();syncPart();
  var key=function(){return JSON.stringify(read());};
  function stop(){generation++;if(controller)controller.abort();controller=null;clearTimeout(timer);timer=null;find.disabled=false;cancel.hidden=true;}
  var staleNotice=panel.querySelector('[data-rq-stale]');
  function updateStale(){staleNotice.hidden=!window.vectaStaleRepairPriceRows().length;}
  function managed(row){return row.dataset.repairQuote||row.dataset.repairScope;}
  function requestMatches(request){
   return request&&read().registration===String(request.registration||'').toUpperCase().replace(/\s/g,'')&&read().work.toLowerCase()===String(request.work||'').trim().replace(/\s+/g,' ').toLowerCase();
  }
  function invalidate(){syncVehicle();syncPart();if(key()!==additionalKey)additionalDrafts=[];stop();quote=null;result.replaceChildren();updateStale();message.textContent='Vehicle or work changed. Run a new lookup.';}
  panel.querySelector('[data-rq-remove-stale]').onclick=function(){
   var stale=window.vectaStaleRepairPriceRows(),rows=document.getElementById('privatePricingRows'),hours=document.getElementById('job_estimated_hours');
   if(!stale.length)return;
   var oldHours=stale.map(function(row){try{var m=JSON.parse(row.dataset.repairQuote);return m.planningEstimateSeeded===true?Number(m.planningHoursMilli)/1000:NaN;}catch(e){return NaN;}});
   stale.forEach(function(row){row.remove();});
   if(hours&&!Array.from(rows.children).some(managed)&&oldHours.indexOf(Number(hours.value))>=0)hours.value=originalHours===null?'':originalHours;
   if(!rows.children.length)rows.innerHTML=pricing.rowHtml({description:read().work,work_description:read().work},0);
   var amount=document.getElementById('job_amount_quoted');
   if(amount&&!Array.from(rows.children).some(function(row){return row.querySelector('.privatePriceAmount').value!=='';}))amount.value='';
   pricing.bind();pricing.syncTotal(false);appliedKey='';originalHours=null;updateStale();
   message.textContent='Old repair prices removed from this draft. Other invoice lines were kept.';
  };
  modal.addEventListener('input',function(event){if(event.target.closest('#privatePricingRows'))updateStale();});
  modal.addEventListener('click',function(event){if(event.target.closest('.privatePricingRemove'))updateStale();});
  function unavailableSection(options){
   if(!Array.isArray(options)||!options.length)return '';
   var rows=options.map(function(part){
    return '<li><strong>'+money(part.sellingIncVatPence)+' inc VAT</strong> · '+esc(part.brand+' '+part.description+(part.sku?' · '+part.sku:''))+
     '<small>Trade cost '+money(part.costPence)+' ex VAT</small></li>';
   });
   return '<section class="rqUnavailable"><h4>Cheaper parts currently out of stock</h4><p>Check fitment and delivery with the supplier before offering these for a later booking.</p><ul>'+rows.join('')+'</ul></section>';
  }
  function show(q,restored){
   quote=q;additionalKey=key();var items=[{description:q.part.description+' — '+q.part.brand+' '+q.part.sku,costPence:q.part.costPence,salePence:q.partsPence,hoursMilli:q.labour.hoursMilli,source:true}].concat(additionalDrafts),revision=0,labourMode=['hour','plus20'].includes(q.labourAdjustment)?q.labourAdjustment:'standard';if(Array.isArray(restored)&&restored.length)items=restored.map(function(item){return Object.assign({},item)});
   message.textContent='GSF part found. Selling prices include VAT.';
   var partLink=typeof q.part.gsfUrl==='string'&&/^https:\/\/trade\.gsfcarparts\.com\/(?:enhancedSearch|partdetails)\/[A-Za-z0-9._-]{1,100}$/.test(q.part.gsfUrl)?q.part.gsfUrl:'';
   result.innerHTML='<div class="rqSummary"><div><small>Suggested parts selling price (inc VAT)</small><strong data-rq-parts-summary></strong><small data-rq-trade-cost></small><small data-rq-actual-sale hidden></small></div><div><small>Labour (inc VAT)</small><strong data-rq-labour-summary></strong><small data-rq-time-summary></small></div></div><div class="rqAdjustments" role="group" aria-label="Adjust labour"><button type="button" class="btn" data-rq-adjust="hour" aria-pressed="false">Round labour up to next hour</button><button type="button" class="btn" data-rq-adjust="plus20" aria-pressed="false">Increase labour by 20%</button><button type="button" class="btn" data-rq-adjust="standard" aria-pressed="true">Reset labour</button></div><div class="rqGrandTotal"><span>Total price (inc VAT)</span><strong data-rq-total></strong></div><small data-rq-rounding></small><small data-rq-tax></small><small data-rq-exact-time></small>'+unavailableSection(q.cheaperUnavailable)+'<details class="rqBreakdown"><summary>Part details &amp; edit breakdown</summary><div class="rqPart">'+(q.part.imageUrl?(partLink?'<a href="'+esc(partLink)+'" target="_blank" rel="noopener noreferrer" aria-label="Open GSF part '+esc(q.part.sku)+' in a new tab">':'')+'<img src="'+esc(q.part.imageUrl)+'" alt="'+esc(q.part.brand+' '+q.part.description)+'" referrerpolicy="no-referrer">'+(partLink?'</a>':''):'<span>Part photo unavailable</span>')+'<div><strong>'+esc(q.part.brand+' '+q.part.description)+'</strong><p>Part '+esc(q.part.sku)+'</p>'+(partLink?'<small>Click photo to open GSF. Quote vehicle: '+esc(q.request.registration)+'. Check the selected vehicle in GSF.</small>':'')+'<small>'+esc(q.variant)+'</small></div></div><div class="rqTableWrap" tabindex="0" role="region" aria-label="Parts and labour prices"><table class="rqTable"><thead><tr><th scope="col">Part</th><th scope="col">Parts cost price (ex VAT)</th><th scope="col">Sale price (ex VAT)</th><th scope="col">Labour hours</th><th scope="col">Labour cost</th><th scope="col">Final price (inc VAT)</th><th scope="col"><span class="rqRemoveLabel">Remove</span></th></tr></thead><tbody data-rq-items></tbody></table></div><div class="rqActions rqAddActions"><button type="button" class="btn" data-rq-add>Add part</button></div><small>Editable cost, sale and labour prices exclude VAT. Suggested selling prices use the standard parts markup and include VAT. Labour rounds up to 30 minutes at £50/hour ex VAT. Add labour only for extra parts.</small><small>Haynes: '+esc(q.labour.operationLabel)+' · '+esc(q.labour.operationId)+'</small><small>'+(q.previewOnly?'Evidence captured ':'Checked ')+esc(new Date(q.checkedAt).toLocaleString('en-GB'))+(q.previewOnly?' · test session ends ':' · refresh before ')+esc(new Date(q.expiresAt).toLocaleTimeString('en-GB'))+'</small></details><div class="rqActions"><button type="button" class="primary" data-rq-apply>Add to quote</button></div>';
   if(q.previewOnly){message.textContent='TEST REPLAY — captured 26 October 2026. Fitment and catalogue completeness remain unapproved. Save only as a test quote.';var notice=document.createElement('p');notice.className='rqIntro';notice.textContent='Captured supplier evidence, not a fresh live price. '+q.reviewReasons.join(' ');result.prepend(notice);}
   var body=result.querySelector('[data-rq-items]'),apply=result.querySelector('[data-rq-apply]');
   function applyLabel(){return window.vectaStaleRepairPriceRows().length?'Replace old repair prices':'Add to quote';}
   apply.textContent=applyLabel();apply.hidden=status.value!=='quote';
   var image=result.querySelector('img');if(image)image.onerror=function(){var label=document.createElement('span');label.textContent='Part photo unavailable';image.replaceWith(label);};
   const roundQuotePence=gross=>{
    if(gross===0)return 0;
    const tens=Math.floor(gross/1000)*1000;
    return tens+(gross-tens<=500?500:gross-tens<=900?900:1500);
   };
   function saleFor(cost){return cost+Math.round((Math.min(cost,5000)*50+Math.min(Math.max(cost-5000,0),10000)*20+Math.max(cost-15000,0)*10)/100);}
   function parseInput(value,scale){if(!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;var n=Math.round(Number(value)*scale);return Number.isSafeInteger(n)&&n>=0&&n<=10000000?n:null;}
   function totals(){
    var net=0,hours=0,valid=true;
    var base=items.map(item=>item.hoursMilli===null?null:Math.ceil(item.hoursMilli/500)*500);
    var baseHours=base.reduce((n,h)=>n+(h||0),0);
    // Adjust the labour total only, not parts markup or source hours.
    // Whole-hour uplift is applied once, not to every extra part.
    var charge=base.slice();
    if(labourMode==='plus20')charge=base.map(h=>h===null?null:Math.round(h*1.2));
    if(labourMode==='hour'&&baseHours>0){var pos=charge.findIndex(h=>h>0);charge[pos]+=Math.ceil(baseHours/1000)*1000-baseHours;}
    items.forEach(function(item,i){
     var row=body.children[i],charged=charge[i];
     item.chargedHoursMilli=charged;item.labourPence=charged===null?null:charged*5;
     item.netPence=item.salePence===null||item.labourPence===null?null:item.salePence+item.labourPence;
     if(!item.description.trim()||item.costPence===null||item.netPence===null||charged>100000)valid=false;
     row.querySelector('[data-rq-labour]').textContent=item.labourPence===null?'—':money(item.labourPence);
     row.querySelector('[data-rq-final]').textContent=item.netPence===null?'—':money(Math.round(item.netPence*1.2));
     row.querySelector('[data-rq-charged]').textContent=charged===null?'':String(charged/1000)+' hrs charged';
     row.querySelector('[data-rq-suggested]').textContent=Number.isSafeInteger(item.costPence)&&item.costPence>=0?'Suggested (inc VAT): '+money(Math.round(saleFor(item.costPence)*1.2)):'';

     net+=item.netPence||0;hours+=charged||0;
    });
    // VAT is calculated once on the combined net amount, matching the invoice.
    var vat=Math.round(net*0.2),gross=net+vat,cumulative=0;items.forEach(function(item,i){var before=Math.round(cumulative*0.2);cumulative+=item.netPence||0;item.grossPence=item.netPence===null?null:item.netPence+Math.round(cumulative*0.2)-before;body.children[i].querySelector('[data-rq-final]').textContent=item.grossPence===null?'—':money(item.grossPence);});additionalDrafts=items.filter(function(item){return !item.source;});
    var baseNet=net;
    // Reopening an existing quote must preserve the recorded customer price.
    var keepSaved=restored&&Number.isSafeInteger(q.grossPence)&&q.netPence+q.vatPence===q.grossPence&&q.netPence-q.roundingNetPence===baseNet;
    gross=keepSaved?q.grossPence:roundQuotePence(gross);net=Math.round(gross/1.2);vat=gross-net;var roundingNet=net-baseNet;
    var summaryParts=items.reduce((n,x)=>n+(x.salePence||0),0),summaryLabour=items.reduce((n,x)=>n+(x.labourPence||0),0);
    // Keep the suggested retail price distinct from an intentionally edited sale price.
    // Apply the same marginal markup to each part as the repair pricing policy.
    var partsKnown=items.every(x=>Number.isSafeInteger(x.costPence)&&x.costPence>=0);
    var actualKnown=items.every(x=>Number.isSafeInteger(x.salePence)&&x.salePence>=0);
    var tradeTotal=items.reduce((n,x)=>n+(x.costPence||0),0);
    var suggestedNet=partsKnown?items.reduce((n,x)=>n+saleFor(x.costPence),0):null;
    result.querySelector('[data-rq-parts-summary]').textContent=partsKnown?money(Math.round(suggestedNet*1.2)):'—';
    result.querySelector('[data-rq-trade-cost]').textContent=partsKnown?'Trade cost (ex VAT): '+money(tradeTotal):'';
    var actualSale=result.querySelector('[data-rq-actual-sale]');
    actualSale.hidden=!partsKnown||!actualKnown||summaryParts===suggestedNet;
    actualSale.textContent=actualSale.hidden?'':'Edited selling price (inc VAT): '+money(Math.round(summaryParts*1.2));

    result.querySelector('[data-rq-labour-summary]').textContent=valid?money(Math.round(summaryLabour*1.2)):'—';
    result.querySelector('[data-rq-time-summary]').textContent=valid?(hours/1000)+' hours charged':'—';
    result.querySelector('[data-rq-exact-time]').textContent='Haynes time: '+(q.labour.hoursMilli/1000)+' hours · Charged time: '+(hours/1000)+' hours'+(labourMode==='standard'?' (rounded up to 30 minutes)':labourMode==='hour'?' (rounded up to whole hour)':' (+20% on standard labour)');
    result.querySelectorAll('[data-rq-adjust]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.rqAdjust===labourMode)));
    result.querySelector('[data-rq-total]').textContent=valid?money(gross):'Complete all part details';
    var grossAdjustment=gross-Math.round(summaryParts*1.2)-Math.round(summaryLabour*1.2);
    result.querySelector('[data-rq-rounding]').textContent=valid&&grossAdjustment?'Rounding adjustment (inc VAT): '+money(grossAdjustment):'';
    result.querySelector('[data-rq-tax]').textContent=valid?'Net '+money(net)+' + VAT '+money(vat)+(roundingNet?' (includes '+money(roundingNet)+' net rounding adjustment)':''):'';
    apply.disabled=!valid||!quote||status.value!=='quote'||Date.parse(q.expiresAt)<=Date.now();
    return {roundingNetPence:roundingNet,netPence:net,vatPence:vat,grossPence:gross,chargedHoursMilli:hours,planningHoursMilli:baseHours,valid:valid};
   }
   function render(){
    body.innerHTML=items.map(function(item,i){return '<tr><td><input data-rq-description aria-label="Part description '+(i+1)+'" value="'+esc(item.description)+'" placeholder="Part description">'+(item.source?'<small>GSF / Haynes</small>':'<small>Additional part · enter cost and any extra fitting time</small>')+'</td><td><input type="number" min="0" step="0.01" data-rq-cost aria-label="Parts cost price '+(i+1)+'" value="'+(item.costPence===null?'':(item.costPence/100).toFixed(2))+'"></td><td><input type="number" min="0" step="0.01" data-rq-sale aria-label="Sale price '+(i+1)+'" value="'+(item.salePence===null?'':(item.salePence/100).toFixed(2))+'"><small data-rq-suggested></small></td><td><input type="number" min="0" max="100" step="0.01" data-rq-hours aria-label="Labour hours '+(i+1)+'" value="'+(item.hoursMilli===null?'':item.hoursMilli/1000)+'"><small data-rq-charged></small></td><td data-rq-labour></td><td data-rq-final></td><td><button type="button" class="btn" data-rq-remove aria-label="Remove part '+(i+1)+'">×</button></td></tr>';}).join('');
    Array.from(body.children).forEach(function(row,i){
     var item=items[i];
     row.querySelectorAll('input').forEach(function(input){input.addEventListener('input',function(){
      if(input.hasAttribute('data-rq-description'))item.description=input.value;
      if(input.hasAttribute('data-rq-cost')){item.costPence=parseInput(input.value,100);item.salePence=item.costPence===null?null:saleFor(item.costPence);row.querySelector('[data-rq-sale]').value=item.salePence===null?'':(item.salePence/100).toFixed(2);}
      if(input.hasAttribute('data-rq-sale'))item.salePence=parseInput(input.value,100);
      if(input.hasAttribute('data-rq-hours'))item.hoursMilli=parseInput(input.value,1000);
      item.manuallyEdited=true;revision++;apply.textContent=applyLabel();totals();
     });});
     row.querySelector('[data-rq-remove]').onclick=function(){items.splice(i,1);revision++;if(!items.length)items.push({description:'',costPence:null,salePence:null,hoursMilli:0,source:false});render();};
    });totals();
   }
   result.querySelector('[data-rq-add]').onclick=function(){if(items.length>=20){message.textContent='This breakdown supports up to 20 parts.';return;}items.push({description:'',costPence:null,salePence:null,hoursMilli:0,source:false});revision++;render();body.lastElementChild.querySelector('input').focus();};
   result.querySelectorAll('[data-rq-adjust]').forEach(function(button){button.onclick=function(){var mode=button.dataset.rqAdjust;if(!['standard','hour','plus20'].includes(mode)||mode===labourMode)return;labourMode=mode;restored=null;revision++;apply.textContent=applyLabel();totals();};});
   render();
   apply.onclick=function(){
    if(!quote||key()!==lastKey||Date.parse(quote.expiresAt)<=Date.now()){invalidate();message.textContent='This price has expired or the vehicle has changed. Run a new lookup.';return;}
    if(status.value!=='quote')return;
    if(normalWork(work.value)&&normalWork(work.value).toLowerCase()!==normalWork(quote.request.work).toLowerCase()){message.textContent='To add these prices, enter the matching repair in Work required first. The job has not been changed.';return;}
    var sum=totals(),applicationKey=lastKey+'|'+quote.checkedAt+'|'+revision;
    if(!sum.valid||appliedKey===applicationKey)return;
    var rows=document.getElementById('privatePricingRows'),vat=document.getElementById('job_vat_mode');
    // Only seed a blank planning estimate, or refresh an untouched estimate
    // previously seeded by this calculator. Billing adjustments never change it.
    var hours=document.getElementById('job_estimated_hours');
    var priorSeed=Array.from(rows.children).filter(managed).map(function(row){try{return JSON.parse(row.dataset.repairQuote);}catch(e){return null;}}).find(function(m){return m?.planningEstimateSeeded===true&&Number.isSafeInteger(m.planningHoursMilli);});
    var seedPlanning=!!(hours&&(String(hours.value||'').trim()===''||(priorSeed&&Number(hours.value)===priorSeed.planningHoursMilli/1000)));
    if(seedPlanning&&originalHours===null)originalHours='';
    var existing=Array.from(rows.children).filter(function(row){return !managed(row)&&String((row.querySelector('.privatePriceAmount')||{}).value||'').trim()!=='';});
    if(existing.length&&vat&&vat.value!=='ex_vat'){message.textContent='This quote already contains prices in a different VAT mode. Review the existing prices before adding this breakdown.';return;}
    if(sum.chargedHoursMilli>0&&!window.vectaReviewFittingOverlap(rows,'repair'))return;
    if(!normalWork(work.value))work.value=quote.request.work;
    Array.from(rows.children).forEach(function(row){if(managed(row)||(!String((row.querySelector('.privatePriceDescription')||{}).value||'').trim()&&!String((row.querySelector('.privatePriceAmount')||{}).value||'').trim()))row.remove();});
    var snapshot={planningEstimateSeeded:seedPlanning,planningHoursMilli:seedPlanning?sum.planningHoursMilli:null,labourAdjustment:labourMode,previewOnly:quote.previewOnly===true,evidenceCapturedAt:quote.evidenceCapturedAt||null,reviewReasons:quote.reviewReasons||[],request:quote.request,part:quote.part,labour:quote.labour,partsPence:items.reduce(function(n,x){return n+x.salePence;},0),labourPence:items.reduce(function(n,x){return n+x.labourPence;},0),chargedHoursMilli:sum.chargedHoursMilli,netPence:sum.netPence,vatPence:sum.vatPence,grossPence:sum.grossPence,roundingNetPence:sum.roundingNetPence,corePence:0,checkedAt:quote.checkedAt,expiresAt:quote.expiresAt,policy:quote.policy,items:JSON.parse(JSON.stringify(items))};
    var lines=[];items.forEach(function(item){lines.push({description:item.description,price:item.salePence/100});if(item.chargedHoursMilli>0)lines.push({description:'Fit '+item.description+' — '+(item.chargedHoursMilli/1000)+' hours at £50/hour ex VAT',price:item.labourPence/100,kind:'fitting'});});
    if(sum.roundingNetPence)lines.push({description:'Quote rounding adjustment',price:sum.roundingNetPence/100});
    lines.forEach(function(line){if(quote.previewOnly)line.description='TEST REPLAY — '+line.description;line.repair_quote=snapshot;line.repair_scope={registration:quote.request.registration,work:quote.request.work,chargedHoursMilli:sum.chargedHoursMilli,...(line.kind?{kind:line.kind}:{})};var wrap=document.createElement('div');wrap.innerHTML=pricing.rowHtml(line,rows.children.length);rows.appendChild(wrap.firstElementChild);});
    if(vat)vat.value='ex_vat';if(seedPlanning)hours.value=sum.planningHoursMilli/1000;
    pricing.bind();pricing.syncTotal(true);updateStale();appliedKey=applicationKey;apply.disabled=true;apply.textContent='Added to quote';message.textContent='Parts and labour added. Save Quote to keep this breakdown.';
   };
   timer=setTimeout(function(){if(panel.isConnected&&quote){quote=null;apply.disabled=true;message.textContent='Lookup price expired. Refresh before adding it to a quote.';}},Math.max(0,Date.parse(q.expiresAt)-Date.now()));
  }
  async function lookup(replay){
   if(key()!==additionalKey)additionalDrafts=[];stop();quote=null;result.replaceChildren();updateStale();lastKey=key();var input=read(),run=generation,started=Date.now();if(!/^[A-Z0-9]{2,8}$/.test(input.registration)||!input.work){message.textContent=messages.INVALID_REQUEST;return;}find.disabled=true;cancel.hidden=false;
   async function poll(){
    if(run!==generation||!panel.isConnected||key()!==lastKey)return;
    message.textContent='Checking GSF availability and Haynes labour time…';controller=new AbortController();var activeController=controller,timeout=setTimeout(function(){activeController.abort();},15000);
    try{
     var r=await fetch('/api/repair-quote',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({},input,replay===true?{previewReplay:true}:{})),signal:activeController.signal});
     var data=await r.json();if(run!==generation||!panel.isConnected||key()!==lastKey)return;
     if(data.status==='PENDING'&&Date.now()-started<125000){
      timer=setTimeout(poll,2500);return;}
     find.disabled=false;cancel.hidden=true;
     if(data.status==='MATCHED'&&data.quote&&requestMatches(data.quote.request)&&Date.parse(data.quote.expiresAt)>Date.now())show(data.quote);
     else message.textContent=(r.status===401?'Please sign in to Workshop Pro again.':messages[data.status])||messages.UNAVAILABLE;
    }catch(e){if(run===generation&&panel.isConnected){find.disabled=false;cancel.hidden=true;message.textContent=messages.UNAVAILABLE;}}
    finally{clearTimeout(timeout);}
   }
   poll();
  }
  var replayButton=panel.querySelector('[data-rq-replay]');
  fetch('/api/repair-quote',{credentials:'same-origin'}).then(function(r){return r.json();}).then(function(data){if(panel.isConnected){if(data.replayAvailable===true&&status.value==='quote')replayButton.hidden=false;}}).catch(function(){});
  replayButton.onclick=function(){if(read().registration!=='FV65JTY'){message.textContent='This captured test is for FV65 JTY. Enter that registration first.';return;}lookup(true);};
  var observer=new MutationObserver(function(){if(!modal.classList.contains('open')){stop();if(dialog.open&&typeof dialog.close==='function')dialog.close();observer.disconnect();}});observer.observe(modal,{attributes:true,attributeFilter:['class']});
  find.onclick=function(){lookup(false);};cancel.onclick=function(){stop();message.textContent='Lookup cancelled.';};
  if(job&&job.customer_note){var saved=pricing.itemsFromNote(job.customer_note).map(function(line){return line.repair_quote;}).find(function(meta){return meta&&Array.isArray(meta.items)&&meta.items.length&&requestMatches(meta.request);});if(saved){lastKey=key();show(Object.assign({},saved,{variant:saved.part.variant||'',partsPence:saved.part.costPence,chargedHoursMilli:Math.ceil(saved.labour.hoursMilli/500)*500}),saved.items);message.textContent=(saved.previewOnly?'SAVED TEST REPLAY — not a live supplier quote. ':'')+'Saved parts and labour breakdown. Refresh supplier prices before reusing an expired lookup.';}}
  updateStale();work.addEventListener('input',invalidate);work.addEventListener('change',invalidate);var reg=document.getElementById('job_registration');if(reg){reg.addEventListener('input',invalidate);reg.addEventListener('change',invalidate);}
  // Explicit Find only; typing a part never enqueues abandoned supplier requests.
 }
 window.VectaRepairQuote={mount:mount};
})();
