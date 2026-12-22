(function(root){
  'use strict';

  var SOFT_DELETE_PATTERN=/\[\[VECTA_SOFT_DELETE:([^\]]+)\]\]/i;

  function softDeleteMeta(job){
    var note=String(job&&job.customer_note||''),match=note.match(SOFT_DELETE_PATTERN);
    if(!match)return null;
    try{return JSON.parse(decodeURIComponent(match[1]))}
    catch(_error){return {deleted_at:'',legacy:true}}
  }

  function isSoftDeleted(job){return !!softDeleteMeta(job)}

  function isDeleted(job,dependencies){
    if(!job)return true;
    if(String(job.status||'').trim().toLowerCase()==='deleted')return true;
    if(isSoftDeleted(job))return true;
    var id=String(job.id||''),deps=dependencies||{};
    try{var terminal=id&&typeof deps.terminalState==='function'?deps.terminalState(id):null;if(terminal&&terminal.state==='deleted')return true}catch(_error){}
    try{if(id&&typeof deps.isTombstone==='function'&&deps.isTombstone(id))return true}catch(_error){}
    return false;
  }

  function bindRegistration(field,actions){
    var timer;
    field.oninput=function(){
      var typed=actions.clean(field.value);
      field.value=actions.stored(typed)||typed;
      clearTimeout(timer);
      timer=setTimeout(function(){actions.applyStored(field);actions.refresh()},220);
      actions.lookup(field.value,650);
    };
    field.onchange=field.onblur=function(){
      actions.applyStored(field);
      actions.refresh();
      actions.commit();
      actions.lookup(field.value,80);
    };
  }

  function nmukJobCostCentre(job){
    var match=String(job&&job.customer_note||'').match(/\[\[VECTA_COST_CENTRE:([^\]]*)\]\]/);
    if(!match)return null;
    try{return decodeURIComponent(match[1])}catch(e){return ''}
  }
  function noteWithNmukCostCentre(note,value){
    var clean=String(note||'').replace(/\n?\[\[VECTA_COST_CENTRE:[^\]]*\]\]/g,'');
    if(value==null)return clean;
    value=String(value).trim();
    return clean+'\n[[VECTA_COST_CENTRE:'+encodeURIComponent(value)+']]';
  }
  function bindNmukCostCentre(job,normReg,fleetVehicleForRegistration){
    var input=document.getElementById('job_cost_centre'),reg=document.getElementById('job_registration');
    if(!input||!reg)return;
    var savedKey=normReg(job.registration),previousKey=null;
    function refresh(){
      var key=normReg(reg.value);
      if(key===previousKey)return;
      previousKey=key;
      var fleet=fleetVehicleForRegistration(key);
      var saved=key===savedKey?nmukJobCostCentre(job):null;
      input.value=saved==null?(fleet&&fleet.costCentre)||'':saved;
    }
    reg.addEventListener('input',refresh);
    reg.addEventListener('change',refresh);
    refresh();
  }
  function fleetNmukCsvVehicleRows(rows,{normReg,fleetVehicleForRegistration,fleetEomRegistrationText,fleetNmukCsvDate,fleetNmukCsvTypeForJob,fleetEomLineItems}){
    var groups=new Map();
    (rows||[]).forEach(function(r,index){
      var registration=fleetEomRegistrationText(r.job),key=normReg(r.job&&r.job.registration||'');
      var costCentre=(nmukJobCostCentre(r.job)||'').trim();
      if(!key||key==='NOVEHICLE')key='unregistered:'+index;
      else if(!costCentre){
        var vehicle=fleetVehicleForRegistration(key);
        costCentre=String(vehicle&&vehicle.costCentre||'').trim();
      }
      key=JSON.stringify([key,costCentre]);
      var group=groups.get(key);
      if(!group){group={registration:registration,costCentre:costCentre,dates:[],types:[],descriptions:[],amount:0};groups.set(key,group)}
      var date=fleetNmukCsvDate(r.date),type=fleetNmukCsvTypeForJob(r.job);
      if(group.dates.indexOf(date)<0)group.dates.push(date);
      if(group.types.indexOf(type)<0)group.types.push(type);
      fleetEomLineItems(r.job).forEach(function(item){var description=String(item.description||'').replace(/\s+/g,' ').trim();if(description)group.descriptions.push(description)});
      group.amount+=Number(r.amount||0);
    });
    return Array.from(groups.values()).map(function(group){return [group.dates.join('; '),group.registration,group.types.join('; '),group.descriptions.join('; '),group.amount.toFixed(2),group.costCentre]});
  }

  function bindTowbarMvos(modal,job,savedId){
    if(savedId||!job||root.VECTA_MECHANIC_DEPLOYMENT||job.status==='quote'||
      root.isWebsiteBookingJob?.(job)||/website[ _-]+booking/i.test([job.source,job.booking_source].join(' ')))return;
    var find=function(name){return modal.querySelector('#job_'+name)};
    var field=find('job_type'),account=find('customer_account'),subtype=find('nmuk_vehicle_type'),reg=find('registration');
    if(!field||!account||!subtype)return;
    var optedOut=false,setting=false,applied=null;
    var norm=function(input){return String(input||'').trim().toUpperCase()};
    var registration=function(){return norm(reg?.value).replace(/[^A-Z0-9]/g,'')};
    var contacts=['customer_name','customer_phone','customer_email'];
    function restoreContacts(previous){
      if(!previous||previous.reg!==registration())return;
      previous.contacts.forEach(function(pair){var input=find(pair[0]);if(input&&!input.value)input.value=pair[1]});
    }
    function notify(){
      account.dispatchEvent(new root.Event('change',{bubbles:true}));
      subtype.dispatchEvent(new root.Event('change',{bubbles:true}));
    }
    function manual(){
      if(setting)return;
      optedOut=true;
      if(norm(account.value)!=='NMUK')restoreContacts(applied);
      applied=null;
    }
    function apply(){
      if(optedOut)return;
      var tow=String(field.value||'').split(/[,;|]+/).some(function(type){
        return /^tow[\s-]*bar[\s-]+(?:fit(?:ment|ting)?|removal)$/i.test(type.trim());
      });
      var accountName=root.fleetIncomeCustomerFromVehicle?.(reg?.value)||'',typeName=root.fleetNmukTypeFromVehicle?.(reg?.value)||'';
      var vehicleAccount=norm(accountName),vehicleType=norm(typeName);
      var knownMismatch=vehicleAccount&&vehicleAccount!=='STAFF'&&vehicleAccount!=='NMUK'||vehicleAccount==='NMUK'&&vehicleType&&vehicleType!=='MVOS';
      if(applied){
        if(norm(account.value)!=='NMUK'||norm(subtype.value)!=='MVOS'){applied=null;optedOut=true;return;}
        if(tow&&!knownMismatch)return;
        var previous=applied;applied=null;setting=true;
        try{
          account.value=knownMismatch?accountName:previous.account;
          subtype.value=knownMismatch&&vehicleAccount==='NMUK'?typeName:previous.subtype;
          if(norm(account.value)!=='NMUK')restoreContacts(previous);
          notify();
        }finally{setting=false;}
        return;
      }
      if(!tow||knownMismatch||!['','STAFF','NMUK'].includes(norm(account.value))||
        norm(account.value)==='NMUK'&&norm(subtype.value)&&norm(subtype.value)!=='MVOS')return;
      if(norm(account.value)==='NMUK'&&norm(subtype.value)==='MVOS')return;
      applied={account:account.value,subtype:subtype.value,reg:registration(),
        contacts:contacts.map(function(key){return [key,find(key)?.value||'']})};
      setting=true;
      try{account.value='NMUK';subtype.value='MVOS';notify();}
      finally{setting=false;}
    }
    account.addEventListener('change',manual);
    subtype.addEventListener('change',manual);
    field.addEventListener('vecta-service-type',apply);
    reg?.addEventListener('change',function(){root.queueMicrotask(apply)});
    apply();
  }

  function motOnly(types, work){
    var values=Array.isArray(types)?types:String(types||'').split(/\s*(?:\|\||,)\s*/);
    var mot=/^mot(?: test)?$/i;
    if(!values.length||!values.every(value=>mot.test(String(value).trim())))return false;
    var description=String(work||'').trim();
    return !description||/^mot(?: test)?(?:\s*\/\s*mot preparation)?\.?$/i.test(description);
  }

  function motBookingContextHtml(id,show,timeControls,esc){
   return '<div class="motAppointmentGroup '+(show?'':'motTimeHidden')+'" id="motAppointmentGroup"><div class="field motTimeField '+(show?'':'motTimeHidden')+'" id="motTimeField" aria-hidden="'+(show?'false':'true')+'"><label for="job_mot_time">MOT appointment time</label>'+timeControls+'</div><section class="motDayBookings" aria-labelledby="jobMotDayBookingsTitle"><strong class="motDayBookingsTitle" id="jobMotDayBookingsTitle">Other MOTs booked that day</strong><div id="jobMotDayBookings" aria-live="polite" data-current-job-id="'+esc(id||'')+'"></div></section></div>';
  }
  function bindMotBookingContext(modal,jobs,hasMotJobType,motTimeFromJob,isDeleted,esc){
   const field=modal.querySelector('#job_booking_date'),target=modal.querySelector('#jobMotDayBookings'),
    type=modal.querySelector('#job_job_type'),group=modal.querySelector('#motAppointmentGroup');
   if(!field||!target||!type||!group)return;
   function refresh(){
     if(!hasMotJobType(type.value))return;
     var date=String(field.value||'').slice(0,10),id=target.dataset.currentJobId||'';
     if(!/^\d{4}-\d{2}-\d{2}$/.test(date)){target.textContent='Choose a booking date to see other MOTs.';return;}
     var rows=(jobs()||[]).filter(function(row){
       return row&&String(row.booking_date||'').slice(0,10)===date&&(!id||String(row.id)!==id)&&
         !row.archived&&!['quote','cancelled','canceled','void'].includes(String(row.status||'').trim().toLowerCase())&&
         !isDeleted(row)&&hasMotJobType(row);
     }).map(function(row){
       var time=motTimeFromJob(row),timed=/^\d{2}:\d{2}$/.test(time);
       return {plate:String(row.registration||'').trim()||'No reg',label:timed?time:(time==='Tomorrow'?'Time not set (Tomorrow)':time||'Time not set'),
         sort:timed?time:'99:99',provisional:String(row.status||'').trim().toLowerCase()==='provisional'};
     }).sort(function(a,b){return a.sort.localeCompare(b.sort)||a.plate.localeCompare(b.plate)});
     target.innerHTML=rows.length?'<ul class="motDayBookingsList">'+rows.map(function(row){
       return '<li><strong>'+esc(row.label)+'</strong> · '+esc(row.plate)+(row.provisional?' (Provisional)':'')+'</li>';
     }).join('')+'</ul>':'No other MOTs booked for this date.';
   }
   field.addEventListener('change',refresh);
   group.refreshMotBookings=refresh;
  }
  function savedVehicleSpecs(registration,vehicles,jobs,isDeleted){
    var plate=function(value){return String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'')};
    var exact=function(row){return row&&plate(row.registration)===registration};
    var vehicle=(vehicles||[]).find(exact);
    var history=(jobs||[]).filter(function(row){return exact(row)&&!row.archived&&!isDeleted(row)&&(row.fuel_type||row.engine_size)}).sort(function(a,b){
      return String(b.updated_at||b.booking_date||'').localeCompare(String(a.updated_at||a.booking_date||''));
    });
    return [vehicle].concat(history).filter(Boolean).map(function(row){return {fuel:row.fuel_type||row.fuelType,engine:row.engine_size||row.engineSize||row.engineCapacity}});
  }

  function bindMotTechnician(modal,id,jobs,today,website,isDeleted){
    // A default belongs only to a fresh office card, not an existing or online booking.
    modal.syncMotTechnician=null;
    if(id||website||root.VECTA_MECHANIC_DEPLOYMENT)return;
    var field=key=>modal.querySelector('#job_'+key),tech=field('technician'),type=field('job_type'),
        reg=field('registration'),work=field('work_required'),date=field('booking_date');
    if(!tech||!type||!reg||!work||!date)return;
    var chris=Array.from(tech.options).find(option=>/^chris$/i.test(option.value))?.value;
    if(!chris)return;
    var active=false,manual=false,fallback=tech.value;
    var plate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    function refresh(){
      // Also respect a technician selected programmatically (e.g. booking a planner slot).
      if(manual||active&&tech.value!==chris)return;
      var registration=plate(reg.value),now=today();
      var otherWork=registration&&registration!=='NMUK'&&jobs().some(row=>{
        var day=String(row.booking_date||''),status=String(row.status||'').toLowerCase();
        return plate(row.registration)===registration&&day&&(day>=now||day===date.value)&&
          !row.archived&&!['quote','cancelled','canceled','completed','work_complete','ready_to_invoice','invoiced','void'].includes(status)&&!isDeleted(row)&&
          !motOnly(row.job_types?.length?row.job_types:row.job_type,row.work_required);
      });
      if(motOnly(type.value,work.value)&&!otherWork){
        if(!active)fallback=tech.value;
        tech.value=chris;active=true;
      }else if(active){tech.value=fallback;active=false;}
    }
    tech.addEventListener('change',()=>{manual=true;});
    type.addEventListener('vecta-service-type',()=>root.queueMicrotask(refresh));
    work.addEventListener('input',refresh);
    [reg,date].forEach(el=>el.addEventListener('change',refresh));
    modal.syncMotTechnician=refresh;
    refresh();
  }

  function showSavedBookingDate(job,previous){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(String(job.booking_date||'')))return false;
    if(String(job.source||'').toLowerCase()==='website booking')return true;
    return !previous&&!root.VECTA_MECHANIC_DEPLOYMENT&&['booked','provisional'].includes(job.status);
  }

  function bindFleetContact(modal,getClient){
    if(root.VECTA_MECHANIC_DEPLOYMENT)return;
    var field=key=>modal.querySelector('#job_'+key),account=field('customer_account'),
        subtype=field('nmuk_vehicle_type'),reg=field('registration'),email=field('customer_email');
    if(!account||!subtype||!reg||!email||email.disabled)return;
    var controls=[field('customer_email_link'),field('pool_service_email')].filter(Boolean);
    var norm=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
    var group=()=>norm(account.value)==='NMUK'?{POOL:'Nissan Pool Cars',INTERNAL:'Nissan Internal'}[norm(subtype.value)]:null;
    var key=()=>group()&&norm(reg.value)?group()+'|'+norm(reg.value):'';
    var current=null,revision=0,ready=false,manual=false,writing=false,confirmedEmail='';
    function showConfirmed(force){
      if(manual||!ready||!force&&email.value===confirmedEmail)return;
      writing=true;
      try{
        email.value=confirmedEmail;
        // The job card uses input events to regenerate the Email link.
        email.dispatchEvent(new Event('input',{bubbles:true}));
      }finally{writing=false;}
    }
    function guard(event){
      if(!key()||manual&&current===key())return;
      if(ready&&current===key()){showConfirmed();return;}
      event.preventDefault();event.stopImmediatePropagation();
      root.alert('The current fleet email hasn’t been confirmed yet. Wait for the contact to load, or enter the verified email address yourself.');
    }
    controls.forEach(el=>el.addEventListener('click',guard,true));
    email.addEventListener('input',()=>{if(!writing)manual=true;});
    // Do not reload the full planner or replace fields the office is editing.
    async function refresh(){
      var wanted=key();
      if(wanted===current){showConfirmed();return;}
      current=wanted;ready=false;manual=false;
      var token=++revision,client=getClient();
      if(!wanted||!client)return;
      var groupName=group(),plate=norm(reg.value);
      try{
        var response=await client.from('workshop_settings').select('vehicles:value->vehicles')
          .eq('id','fleet_state_v77').abortSignal(AbortSignal.timeout(9000)).maybeSingle();
        if(token!==revision||wanted!==key()||!email.isConnected||response.error)return;
        var matches=(response.data?.vehicles||[]).filter(v=>v.fleetGroup===groupName&&norm(v.registration)===plate);
        if(matches.length!==1)return;
        ready=true;confirmedEmail=String(matches[0].contactEmail||'').trim();
        showConfirmed(true);
      }catch(_error){/* Keep the card usable; don't open mail from an unverified cache. */}
    }
    [account,subtype,reg].forEach(el=>el.addEventListener('change',()=>root.queueMicrotask(refresh)));
    refresh();
  }

  function showPlannerAvailabilityNotice(message){var document=root.document,old=document.getElementById('plannerAvailabilityNotice');if(old)old.remove();var notice=document.createElement('div');notice.id='plannerAvailabilityNotice';notice.setAttribute('role','status');notice.style.cssText='position:fixed;bottom:24px;left:50%;transform:translateX(-50%);max-width:90vw;padding:16px 20px;background:#20242b;color:#fff;border-radius:12px;box-shadow:0 8px 32px #0004;z-index:100000;display:flex;align-items:center;gap:16px';var text=document.createElement('span');text.textContent=message;notice.appendChild(text);var close=document.createElement('button');close.type='button';close.textContent='Dismiss';close.className='btn';close.onclick=function(){notice.remove()};notice.appendChild(close);document.body.appendChild(notice);root.setTimeout(function(){notice.remove()},8000)}

  var pendingQuickEditMessage='This job is still saving. Wait for it to finish, then try your change again.';
  var quickEditKeys=['assignJob','mobileMove','mobileTime','mobileRamp','mobileStatus','quickReturn'];
  var quickEditSelector='[data-assign-job],[data-mobile-move],[data-mobile-time],[data-mobile-ramp],[data-mobile-status],[data-quick-return]';
  var quickEditLabels=new WeakMap();
  function paintQuickJobSaves(scope,pending){
    scope.querySelectorAll(quickEditSelector).forEach(function(control){
      var id=quickEditKeys.map(function(key){return control.dataset[key]}).find(Boolean);
      if(pending(id)){
        if(!quickEditLabels.has(control))quickEditLabels.set(control,{label:control.textContent,busy:control.getAttribute('aria-busy')});
        control.setAttribute('aria-busy','true');
        control.textContent='Saving…';
      }else if(quickEditLabels.has(control)){
        var original=quickEditLabels.get(control);
        control.textContent=original.label;
        if(original.busy===null)control.removeAttribute('aria-busy');
        else control.setAttribute('aria-busy',original.busy);
        quickEditLabels.delete(control);
      }
    });
  }

  function createQuickJobSaver(actions){
    var quickJobSaves=new Set();
    async function save(previous,changes){
      var id=String(previous.id),previousStatus=previous.status;
      if(save.pending(id)){actions.showPlannerAvailabilityNotice(pendingQuickEditMessage);return false;}
      quickJobSaves.add(id);
      try{
        actions.paint?.(save.pending);
        var j=Object.assign({},previous,changes,{updated_at:new Date().toISOString()});
        j.archived=j.status==='completed';
        if(j.archived&&!j.completed_at)j.completed_at=j.updated_at;
        if(j.status!==previousStatus&&['completed','work_complete','ready_to_invoice'].includes(j.status))actions.vectaRecordWorkCompleted(j);
        var saved=await actions.syncSavedJobBundleInBackground(j,null,previous,{requireCloud:true,quickPlannerEdit:true});
        if(saved!==true){actions.showPlannerAvailabilityNotice(actions.failure()||'The workshop server did not confirm this change.');return false;}
        var current=actions.jobs().find(function(row){return String(row.id)===id});
        if(current){
          actions.syncTaskFromMiniJob(current);
          if(j.status!==previousStatus&&['completed','ready_to_invoice'].includes(j.status))actions.syncFleetMaintenanceFromJob(current);
          if(j.status!==previousStatus&&['completed','work_complete','ready_to_invoice'].includes(j.status)&&actions.showTowbarRemovalReminder)actions.showTowbarRemovalReminder(current);
        }
        actions.saveLocal();actions.render();return true;
      }finally{quickJobSaves.delete(id);actions.paint?.(save.pending);}
    }
    save.pending=id=>quickJobSaves.has(String(id));
    return save;
  }

  function matchesSavedJob(row,expected,sameField){
    return Object.keys(expected).every(function(key){
      const saved=row[key],wanted=expected[key];
      if(['updated_at','created_at','completed_at','dvsa_last_checked'].includes(key)){
        if(!saved||!wanted)return !saved&&!wanted;
        return Date.parse(saved)===Date.parse(wanted);
      }
      if(key==='customer_note')return String(saved||'')===String(wanted||'');
      return sameField(saved,wanted,key);
    });
  }

  function returnToMechanic(live,draft,save){
    // Returning a job changes its allocation and stage, not its saved paperwork,
    // description or price. The user can save other edits in the full editor.
    const note=String(live.customer_note||'').replace(/\s*\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/g,'');
    return save(live,{status:'booked',completed_at:null,technician:draft.technician,booking_date:draft.booking_date,drop_time:draft.drop_time,customer_note:note});
  }

  function bookingSummary(j,existingId,rows,isWebsite,esc,niceDate){
    if(!j||root.VECTA_MECHANIC_DEPLOYMENT===true)return '';
    var requestId=root.VectaBookingRules.requestIdFromJob(j),jobId=String(j.id||'');
    var request=(requestId&&rows.find(r=>String(r.id||'')===String(requestId)))||(jobId&&rows.find(r=>String(r.job_id||'')===jobId));
    if(!request&&!isWebsite)return '';
    var state=String(j.status||'').toLowerCase(),requestState=String(request?.status||'awaiting_review').toLowerCase();
    if(existingId&&state!=='provisional'&&!(state==='booked'&&request&&['awaiting_review','contacted'].includes(requestState)))return '';
    // Display the original request, not the planner date, drop-off time or MOT slot.
    var note=String(j.customer_note||''),captured=(note.match(/(?:^|\|\|)\s*Website requested date:\s*(\d{4}-\d{2}-\d{2})(?=\s*(?:\|\||$))/i)||[])[1]||'';
    var legacy=((note.match(/Website booking dates:\s*([^|]*)/i)||[])[1]||'').match(/\d{4}-\d{2}-\d{2}/)?.[0]||'';
    var date=String(request&&Object.hasOwn(request,'preferred_date_1')?(request.preferred_date_1||''):(captured||legacy)).slice(0,10);
    var dateValue=/^\d{4}-\d{2}-\d{2}$/.test(date)?new Date(date+'T00:00:00Z'):null;
    if(!dateValue||!Number.isFinite(dateValue.getTime())||dateValue.toISOString().slice(0,10)!==date)date='';
    var deadline=root.VectaPickupDeadline.read(j,rows);
    return '<section class="jobRequestedBooking" aria-label="Customer booking request" style="min-width:0;max-width:100%;box-sizing:border-box;flex:1 1 210px;margin-right:auto;padding:8px 12px;border:1px solid #e5d39d;border-left:4px solid #a76814;border-radius:8px;background:#fff8e5;color:#342415;line-height:1.26;overflow-wrap:anywhere"><span style="display:block;font-size:12px;font-weight:750">Requested booking date</span>'+
      (date?'<time datetime="'+esc(date)+'" style="display:block;font-size:clamp(17px,4.5vw,23px);font-weight:850">'+esc(niceDate(date))+'</time>':'<strong style="display:block;font-size:17px">Not specified</strong>')+
      '<div style="margin-top:3px;font-size:14px">Needed by: <strong data-requested-needed-by>'+esc(deadline||'Not specified')+'</strong></div></section>';
  }

  function arrangeNewJobFooter(modal,foot,provisional){
    const create=foot.querySelector('#saveJob'),cancel=foot.querySelector('#cancelJob');
    if(!create||!cancel)return;
    foot.classList.add('newJobFooter');
    cancel.after(create);
    const secondary=foot.ownerDocument.createElement('div');
    secondary.className='newJobSecondaryActions';
    const print=modal.querySelector('#printJobCard'),quote=foot.querySelector('#createQuote');
    if(print){
      print.classList.remove('jobPrintSmall');
      print.classList.add('dark');
      secondary.append(print);
    }
    secondary.append(provisional);
    if(quote)secondary.append(quote);
    foot.append(secondary);
  }

function mergeIndependentJobNotes(previous,remote,draft){
  var groups=[
    /\[\[(?:VECTA_PRIVATE_PRICING|VECTA_PRICE_REVISED):[^\]]*\]\]/g,
    /\[\[(?:JOB_PARTS_URI|PARTS_STATUS):[^\]]*\]\]/g,
    /\[\[(?:VECTA_INTERNAL_NOTES|VECTA_INTERNAL_NOTE_UPDATE):[^\]]*\]\]/g,
    /\[\[(?:VECTA_BOOKING_TIME|MOT_TIME):[^\]]*\]\]/g,
    /\[\[VECTA_CURRENT_MILEAGE(?::[^\]]*|_UNKNOWN)\]\]/g,
    /\[\[VECTA_DASHBOARD_TITLE:[^\]]*\]\]/g
  ];
  function parse(note){
    var text=String(note||'').replace(/\s*\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/g,''),
        values=groups.map(function(pattern){var matches=text.match(pattern)||[];text=text.replace(pattern,'');return matches;});
    return {values:values,other:text.replace(/\s+/g,' ').trim()};
  }
  var base=parse(previous),cloud=parse(remote),local=parse(draft),result=String(remote||'');
  if(local.other!==base.other&&local.other!==cloud.other)return null;
  for(var i=0;i<groups.length;i++){
    var old=JSON.stringify(base.values[i]),localValue=JSON.stringify(local.values[i]),cloudValue=JSON.stringify(cloud.values[i]);
    if(localValue===old||localValue===cloudValue)continue;
    if(cloudValue!==old)return null;
    result=result.replace(groups[i],'');
    if(local.values[i].length)result+='\n'+local.values[i].join('\n');
  }
  return result;
}


  function rebaseCompletionNote(previous,remote,row,marker){
    if(!/^(completed|work_complete|ready_to_invoice)$/.test(String(row.status||'').toLowerCase())||Number(remote.amount_quoted||0)!==Number(row.amount_quoted||0))return null;
    var combined=mergeIndependentJobNotes(previous.customer_note,remote.customer_note,row.customer_note);
    return combined===null?null:marker?combined.replace(/\s*\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/g,'')+'\n'+marker[0]:combined;
  }
function noteDraftSignature(note){
  /* Reading the editor rewrites pricing/parts/status markers in a different
     order. Compare the actual note and markers before deciding that a person
     edited the stale card. Completion's new work timestamp is excluded. */
  var raw=String(note||'').replace(/\s*\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/g,'');
  var markers=(raw.match(/\[\[[^\]]+\]\]/g)||[]).sort();
  var prose=raw.replace(/\[\[[^\]]+\]\]/g,'').replace(/\s+/g,' ').trim();
  return JSON.stringify([prose,markers]);
}
function rebaseJobDraft(row,previous,remote,{jobCompletionEvidence,vectaUndoStamp,vectaSameRemoteJobField}){
  if(!row||!previous||!remote||jobCompletionEvidence(remote)||vectaUndoStamp(remote)>vectaUndoStamp(row))return null;
  var merged=Object.assign({},row),blocked=false;
  Object.keys(remote).forEach(function(key){
    if(blocked||key==='updated_at'||key==='created_at')return;
    if(key==='portal_original'){merged[key]=remote[key];return;}
    if(vectaSameRemoteJobField(previous[key],remote[key],key)||vectaSameRemoteJobField(row[key],remote[key],key))return;
    if(key==='customer_note'){
      var marker=String(row.status||'').toLowerCase()==='completed'&&String(row.customer_note||'').match(/\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/);
      if(noteDraftSignature(row.customer_note)===noteDraftSignature(previous.customer_note)&&
         Number(remote.amount_quoted||0)===Number(row.amount_quoted||0)){
        merged.customer_note=marker?String(remote.customer_note||'').replace(/\s*\[\[VECTA_WORK_COMPLETED:[^\]]+\]\]/g,'')+'\n'+marker[0]:remote.customer_note;
        return;
      }
      var combined=rebaseCompletionNote(previous,remote,row,marker);
      if(combined!=null){merged.customer_note=combined;return;}
      blocked=true;return;
    }
    if(['amount_quoted','status','archived','completed_at','registration','booking_date'].indexOf(key)!==-1||
       !vectaSameRemoteJobField(row[key],previous[key],key)){blocked=true;return}
    merged[key]=remote[key];
  });
  return blocked?null:merged;
}
  root.VectaJobRules=Object.freeze({
    noteDraftSignature,rebaseJobDraft,
    mergeIndependentJobNotes,rebaseCompletionNote,
    bookingSummary,arrangeNewJobFooter,
    bindFleetContact,
    motBookingContextHtml,bindMotBookingContext,savedVehicleSpecs,
    motOnly,bindMotTechnician,showSavedBookingDate,createQuickJobSaver,paintQuickJobSaves,showPlannerAvailabilityNotice,pendingQuickEditMessage,returnToMechanic,matchesSavedJob,
    nmukJobCostCentre:nmukJobCostCentre,
    noteWithNmukCostCentre:noteWithNmukCostCentre,
    bindNmukCostCentre:bindNmukCostCentre,
    fleetNmukCsvVehicleRows:fleetNmukCsvVehicleRows,
    bindRegistration:bindRegistration,
    bindTowbarMvos:bindTowbarMvos,
    softDeleteMeta:softDeleteMeta,
    isSoftDeleted:isSoftDeleted,
    isDeleted:isDeleted
  });
})(typeof window!=='undefined'?window:globalThis);
