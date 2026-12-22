(function(root){
  'use strict';

  function isUnallocated(job){
    var technician=String(job&&job.technician||'').trim();
    return !technician||technician.toLowerCase()==='unallocated';
  }

  function provisionalOrder(a,b){
    return (String(a.status||'').toLowerCase()==='provisional')-(String(b.status||'').toLowerCase()==='provisional');
  }

  function byTime(a,b){
    return provisionalOrder(a,b)||String(a.drop_time||'08:00').localeCompare(String(b.drop_time||'08:00'));
  }

  function timeLocked(job){
    var source=function(value){return String(value||'').trim().toLowerCase().replace(/[_-]+/g,' ')};
    var note=String(job&&job.customer_note||'');
    // Website arrival times are customer commitments, not fixed ramp starts.
    if(job&&(source(job.source)==='website booking'||source(job.booking_source)==='website booking'||
       String(job.website_request_id||'').trim()||/Website request ID:|Website booking dates:|\[\[VECTA_WEB_DETAILS:/i.test(note)))return false;
    return String(job&&job.status||'').toLowerCase()!=='provisional'&&/\[\[VECTA_BOOKING_TIME:fixed\]\]/.test(String(job&&job.customer_note||''));
  }

  function technicianName(job,mechanics){
    var raw=String(job&&job.technician||'').trim();
    var list=Array.isArray(mechanics)?mechanics:[];
    if(!raw||raw.toLowerCase()==='unallocated')return raw;
    var exact=list.find(function(name){return String(name||'').trim().toLowerCase()===raw.toLowerCase()});
    if(exact)return exact;
    var other=list.find(function(name){return String(name||'').trim().toLowerCase()==='other'});
    return other||list[1]||raw;
  }

var plannerRenderTimer=null,plannerRenderNeedsPacking=false;
function deferRender(options,render){
  if(!options||!options.fromCloud)plannerRenderNeedsPacking=true;
  if(plannerRenderTimer)return;
  plannerRenderTimer=root.setTimeout(function(){
    plannerRenderTimer=null;var needsPacking=plannerRenderNeedsPacking;plannerRenderNeedsPacking=false;
    render({fromCloud:!needsPacking});
  },180);
}
function updateContent(container,markup){
  /* Compare the original markup, not the DOM enriched with saved vehicle artwork.
     Echoes of our own saves and changes to other dates must not reload cards. */
  if(container.__vectaPlannerMarkup===markup&&container.__vectaPlannerRoot===container.firstChild)return false;
  var selector='.job[data-job-id],.mobileJob[data-open-job],.sideJob[data-open-job],.sideJob[data-open-unallocated],.quoteCard[data-open-job],.taskCard[data-task-drag]',previous=new Map();
  container.querySelectorAll(selector).forEach(function(card){
    var key=card.__vectaPlannerCardMarkup;if(!key)return;
    if(!previous.has(key))previous.set(key,[]);previous.get(key).push(card);
  });
  var template=container.ownerDocument.createElement('template');template.innerHTML=markup;
  template.content.querySelectorAll(selector).forEach(function(card){
    var key=card.outerHTML,matches=previous.get(key),old=matches&&matches.shift();
    if(old)card.replaceWith(old);else card.__vectaPlannerCardMarkup=key;
  });
  container.replaceChildren(template.content);container.__vectaPlannerMarkup=markup;container.__vectaPlannerRoot=container.firstChild;
  return true;
}

  const activeArtworkViews=new WeakMap(),earlyArtworkViews=new WeakMap();
  function refreshArtwork(container,jobs,changed){
    if(!root.enrichHaynesDashboard){
      // Offline startup can paint the board before the deferred artwork helper
      // loads. Replay the latest planner request once, without a full redraw.
      if(!container?.ownerDocument)return;
      const waiting=earlyArtworkViews.get(container);
      if(waiting){waiting.jobs=jobs;waiting.changed=waiting.changed||changed;return;}
      const pending={jobs,changed};
      earlyArtworkViews.set(container,pending);
      container.ownerDocument.addEventListener('vecta-artwork-ready',()=>{
        earlyArtworkViews.delete(container);
        if(container.isConnected&&container.__vectaPlannerRoot&&container.__vectaPlannerRoot===container.firstChild)refreshArtwork(container,pending.jobs,pending.changed);
      },{once:true});
      return;
    }
    var byId=new Map((jobs||[]).map(function(job){return [String(job.id),job]})),tools=root.VectaHaynesJobTools;
    const paint=tools?.paintBookingDrawings||root.enrichHaynesDashboard;
    const view={};
    activeArtworkViews.set(container,view);
    const seen=new Set(),waiting=new Set(),ready=new Set();
    var framePending=false;
    var signature=JSON.stringify(Array.from(container.querySelectorAll('[data-job-id],[data-open-job],[data-open-unallocated]')).map(function(card){
      var job=byId.get(card.dataset.jobId||card.dataset.openJob||card.dataset.openUnallocated);if(!job)return null;
      if(tools?.readBookingDrawing&&!seen.has(job.id)){
        seen.add(job.id);
        const reading=tools.readBookingDrawing(job);
        if(reading){
          Promise.resolve(reading).then(function(){
            if(!container.isConnected||activeArtworkViews.get(container)!==view)return;
            ready.add(job);
            if(framePending)return;
            framePending=true;
            (root.requestAnimationFrame?root.requestAnimationFrame.bind(root):function(fn){return Promise.resolve().then(fn)})(function(){
              framePending=false;
              if(container.isConnected&&activeArtworkViews.get(container)===view)paint(container,Array.from(ready));
              ready.clear();
            });
          }).catch(function(){});
          if(!tools.hasAssignedArtwork(job))waiting.add(job.id);
        }
      }
      var drawing=tools&&tools.storedDrawing?tools.storedDrawing(job):null;
      return [job.id,job.registration,job.vehicle,job.make,job.model,drawing&&drawing.imageUrl,tools&&tools.dashboardColour?tools.dashboardColour(job):(job.vehicle_colour||job.colour||job.color||'')];
    }));
    if(!changed&&container.__vectaPlannerArtwork===signature)return;
    container.__vectaPlannerArtwork=signature;paint(container,waiting.size?jobs.filter(job=>!waiting.has(job.id)):jobs);
  }
  // Hold the existing DOM from pointer-down through native dragstart or resize.
  if(root.document&&root.document.addEventListener){
    root.document.addEventListener('pointerdown',function(ev){root.__vectaPlannerPointerHeld=!!(ev.target&&ev.target.closest&&ev.target.closest('#content [draggable="true"],#content .resizeHandle,#content .resizeTopHandle'))},true);
    ['pointerup','pointercancel','dragend'].forEach(function(name){root.document.addEventListener(name,function(){root.__vectaPlannerPointerHeld=false},true)});
  }

  function hoursForTypes(types,templateForType){
    var hours=types.reduce(function(total,type){var value=Number(templateForType(type).estimated_hours);return total+(isFinite(value)&&value>0?value:0)},0);
    return hours>0?Math.round(hours*4)/4:1;
  }
  function laneActive(jobs,date,tech,excludeId,plannerTechnicianLane,isSoftDeletedJob,jobCompletionEvidence,isJobInvoiced,clockMinutes){var wantedLane=plannerTechnicianLane(tech);return (jobs||[]).filter(function(x){var st=String(x&&x.status||'').toLowerCase();return x&&String(x.booking_date||'')===String(date||'')&&st!=='quote'&&String(x.id)!==String(excludeId||'')&&!x.archived&&!isSoftDeletedJob(x)&&!jobCompletionEvidence(x)&&st!=='cancelled'&&st!=='ready_to_invoice'&&!isJobInvoiced(x)&&plannerTechnicianLane(x.technician)===wantedLane&&String(x.technician||'')!=='Unallocated'}).sort(function(a,b){var d=clockMinutes(a.drop_time||'08:00')-clockMinutes(b.drop_time||'08:00');return d||String(a.created_at||'').localeCompare(String(b.created_at||''))})}
  function dropOrder(jobs,rawMinutes,clockMinutes,roundPlannerMinutesUp){var index=jobs.length;for(var i=0;i<jobs.length;i++){var start=clockMinutes(jobs[i].drop_time||'08:00'),dur=Math.max(15,roundPlannerMinutesUp(Number(jobs[i].estimated_hours||1)*60)),mid=start+(dur/2);if(rawMinutes<mid){index=i;break}}return {jobs:jobs,index:index}}
  function pickupMinutes(text){
    var value=String(text||'').trim().toLowerCase().replace(/[’]/g,"'");
    if(!value)return null;
    // Accept a single definite time, never guess a shift, range or "after".
    value=value.replace(/^(?:(?:(?:i |we )?need (?:it|the car) (?:back |ready )?|(?:ready|collect(?:ion)?|pick[ -]?up) (?:time )?)?(?:by|before|at)\s+|(?:ready|collect(?:ion)?|pick[ -]?up)\s*:\s*)/,'').replace(/(?:,?\s+please)?[.!]?$/,'').trim();
    if(/^(?:noon|midday|12 noon|12 midday)$/.test(value))return 720;
    var match=value.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?$/);
    if(!match)return null;
    var hour=Number(match[1]),minute=Number(match[2]||0),period=match[3];
    if(minute>59||(!period&&!match[2])||(!period&&hour>23)||(period&&(hour<1||hour>12)))return null;
    return (period?hour%12+(period[0]==='p'?12:0):hour)*60+minute;
  }
  function reservePickup({earliest,limit,duration,rows,conflict,fixed=false}){
    var opening=480,closing=1020;
    if(!Number.isFinite(earliest)||!Number.isFinite(limit)||!Number.isFinite(duration)||duration<15)return null;
    earliest=Math.max(opening,fixed?earliest:Math.ceil(earliest/15)*15);
    limit=Math.min(closing,limit);
    if(earliest+duration>limit)return null;
    var overlap=function(start,length,list){return list.some(function(row){return start<row.start+row.duration&&start+length>row.start})};
    var sorted=rows.slice().sort(function(a,b){return a.start-b.start});
    var pinned=sorted.filter(function(row){return row.pinned}),flex=sorted.filter(function(row){return !row.pinned});
    var unavailable=function(start,length,id){return typeof conflict==='function'&&conflict(start,length,id)};
    for(var slot=earliest;slot+duration<=limit;slot+=15){
      if(!overlap(slot,duration,sorted)&&!unavailable(slot,duration))return {start:slot,shifts:[]};
    }
    // If no gap is available, try moving only later, non-urgent flexible jobs.
    // Never move a fixed appointment, started job, hold, or contracted job.
    for(var candidate=earliest;candidate+duration<=limit;candidate+=15){
      if(overlap(candidate,duration,pinned)||unavailable(candidate,duration))continue;
      var reserved=pinned.concat([{start:candidate,duration:duration}]),cursor=opening,shifts=[],works=true;
      for(var row of flex){
        var start=Math.max(row.start,cursor);
        if(start!==row.start||overlap(start,row.duration,reserved)){
          start=Math.ceil(start/15)*15;
          var latest=Number.isFinite(row.deadline)?Math.max(row.start+row.duration,Math.min(closing,row.deadline)):closing;
          for(;start+row.duration<=latest;start+=15)if(!overlap(start,row.duration,reserved)&&!unavailable(start,row.duration,row.id))break;
          if(start+row.duration>latest){works=false;break;}
          if(start!==row.start)shifts.push({id:row.id,start:start});
        }
        cursor=start+row.duration;
      }
      if(works)return {start:candidate,shifts:shifts};
    }
    return null;
  }

  // Workshop Pro keeps its state and action functions inside a private script.
  var workshop={};
  function bindWorkshop(dependencies){workshop=dependencies;}
  function pickupText(job){
    return root.VectaPickupDeadline?.read(job,workshop.state?.()?.websiteRequests)||'';
  }
  function pickupDuration(job){return Math.max(15,Math.ceil((Number(job.estimated_hours)||1)*4)*15);}
  function pickupMotOnly(job){
    var work=String(job.work_required||'').replace(/^\s*NEVOS vehicle: (?:yes|no)\s*$/im,'');
    var types=job.job_types?.length?job.job_types:job.job_type;
    if(!root.VectaJobRules?.motOnly?.(types,''))return false;
    // An explicitly declined TPMS warning is an observation, not booked work.
    // Keep any request to inspect, diagnose or repair on the normal schedule.
    var declinedTpms=/^\s*TPMS (?:warning(?: lights?)?|lights?)\b[^\r\n]*\bplease disregard[.!]?\s*$/i.test(work)&&
      !/\b(?:check|inspect|test|diagnos\w*|investigat\w*|repair\w*|replac\w*|fit|fix|reset|calibrat\w*)\b/i.test(work);
    return declinedTpms||root.VectaJobRules.motOnly(types,work)&&!/\bmot preparation\b/i.test(work);
  }
  function pickupMotTime(job){return pickupMinutes(String(workshop.motTimeFromJob?.(job)||'').slice(0,5));}
  function pickupFinish(job){
    var start=pickupMinutes(String(job.drop_time||'').slice(0,5)),test=pickupMotTime(job);
    if(pickupMotOnly(job)&&test!==null)return Math.max(test,start??test)+45;
    if(start===null)return null;
    return Math.max(start+pickupDuration(job),workshop.hasMotJobType?.(job)&&test!==null?test+60:0);
  }
  function pickupReview(job,shouldPlan){
    if(!shouldPlan)return null;
    var input=pickupText(job);
    if(!input)return null;
    var deadline=pickupMinutes(input),test=pickupMotTime(job),motOnly=pickupMotOnly(job);
    var extra=motOnly||workshop.hasMotJobType?.(job);
    if(deadline===null||extra&&test===null){
      return root.confirm('Pickup requested: '+input+'\n\n'+(deadline===null?'This note does not give one clear clock time.':'Enter the booked MOT test time to check this pickup.')+'\n\nAccept only if you have checked the timing yourself.')?null:false;
    }
    var fail=function(){root.alert('There is no safe slot to finish before the requested pickup at '+workshop.timeFromMinutes(deadline)+'. Try another technician or agree a new pickup time before accepting.');return false;};
    // A standalone MOT takes 45 minutes from its fixed test time, including
    // handover. Other work still needs its usual workshop and handover buffers.
    var limit=deadline-(motOnly?0:15),duration=motOnly?45:pickupDuration(job);
    if(!job.booking_date||isUnallocated(job)||extra&&test+(motOnly?45:60)>limit)return fail();
    var before=480,request=(workshop.state?.()?.websiteRequests||[]).find(function(row){return String(row.job_id||'')===String(job.id)||String(row.id||'')===workshop.websiteRequestIdFromJob?.(job)});
    var arrival=(job.website_arrival_fixed&&job.website_arrival_time)||request?.confirmed_time||job.website_arrival_time;
    var arrivalMinute=pickupMinutes(String(arrival||'').slice(0,5));
    if(arrivalMinute!==null)before=Math.max(before,arrivalMinute);
    if(job.booking_date===workshop.todayIso?.()){
      var nowClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
      before=Math.max(before,pickupMinutes(nowClock)||0);
    }
    if(motOnly){
      if(test<before)return fail();
      before=test;limit=test+duration;
    }
    var lane=workshop.plannerLaneActiveJobs(job.booking_date,job.technician,job.id);
    var rows=lane.map(function(current){
      var text=pickupText(current),due=pickupMinutes(text),start=pickupMinutes(String(current.drop_time||'08:00').slice(0,5));
      var allocation=workshop.fleetIncomeCustomerForJob?.(current)||current.customer_account;
      var pinned=timeLocked(current)||current.status!=='booked'||workshop.hasMotJobType?.(current)||current.card_type==='mini_task'||
        !/^staff$/i.test(String(allocation||'').trim())||
        job.booking_date===workshop.todayIso?.()&&start<before||!!text&&due===null;
      return {id:current.id,start:start??480,duration:pickupDuration(current),pinned:pinned,deadline:due===null?null:due-15,current:current};
    });
    if(motOnly)lane.forEach(function(current){
      // A different booking's displayed ramp start is not its MOT appointment.
      var appointment=pickupMotTime(current),only=pickupMotOnly(current);
      if(appointment!==null&&(only||workshop.hasMotJobType?.(current)))
        rows.push({id:current.id,start:appointment,duration:only?45:60,pinned:true});
    });
    var plan=reservePickup({earliest:before,limit:limit,duration:duration,rows:rows,fixed:motOnly,conflict:function(start,length,id){
      var original=id?lane.find(function(other){return other.id===id}):job;
      var probe=Object.assign({},original,{drop_time:workshop.timeFromMinutes(start),estimated_hours:length/60});
      return root.vectaTimeOffConflict?.(probe,original?.id);
    }});
    if(!plan)return fail();
    job.drop_time=workshop.timeFromMinutes(plan.start);
    if(motOnly)job.estimated_hours=duration/60;
    plan.shifts=plan.shifts.map(function(item){
      var original=lane.find(function(other){return other.id===item.id}),target=workshop.timeFromMinutes(item.start);
      return {id:item.id,target:target,before:original?.drop_time,updated:original?.updated_at,date:original?.booking_date,technician:original?.technician};
    });
    return plan;
  }
  function pickupCommit(plan){
    if(!plan?.shifts?.length)return;
    var live=plan.shifts.map(function(shift){return workshop.state?.()?.jobs?.find(function(row){return row.id===shift.id;});});
    if(live.some(function(job,i){
      var shift=plan.shifts[i];
      return !job||job.status!=='booked'||job.drop_time!==shift.before||job.updated_at!==shift.updated||job.booking_date!==shift.date||job.technician!==shift.technician;
    })){
      workshop.showPlannerAvailabilityNotice?.('Another job changed while this booking saved. Check the pickup timing in the planner before confirming it with the customer.');
      return;
    }
    var stamp=new Date().toISOString();
    live.forEach(function(job,i){job.drop_time=plan.shifts[i].target;job.updated_at=stamp;});
    workshop.saveLocal();workshop.persistPlannerJobsInBackground(live,'Pickup deadline planning');
  }
  function checkPickupMovement(plan){
    if(!root.VectaPickupDeadline)return;
    for(var proposed of plan){
      var previous=workshop.state?.()?.jobs?.find(function(j){return j.id===proposed.id;});
      var deadline=pickupMinutes(pickupText(proposed)),after=pickupFinish(proposed),before=previous&&pickupFinish(previous);
      if(deadline!==null&&after!==null&&after>deadline-(pickupMotOnly(proposed)?0:15)&&(before===null||before===undefined||after>before||previous.booking_date!==proposed.booking_date))
        throw Error((proposed.registration||'This job')+' would miss its '+workshop.timeFromMinutes(deadline)+' pickup. Choose an earlier slot.');
    }
  }

  function confirmTimeMove(before,after,normaliseClock,confirm){
  try{if(after.booking_date&&after.technician!=='Unallocated')checkPickupMovement([after]);}catch(error){workshop.showPlannerAvailabilityNotice?.(error.message);return false;}
  if(!timeLocked(before))return true;
  var same=String(before.booking_date||'')===String(after.booking_date||'')&&String(before.technician||'')===String(after.technician||'')&&normaliseClock(before.drop_time)===normaliseClock(after.drop_time);
  if(same&&timeLocked(after))return true;
  var target=!after.booking_date||after.technician==='Unallocated'?'Unallocated':(!timeLocked(after)?'Next available space':normaliseClock(after.drop_time))+' on '+after.booking_date+' with '+after.technician;
  return confirm((before.registration||'This booking')+' is fixed at '+normaliseClock(before.drop_time)+' on '+before.booking_date+'.\n\nMove it to '+target+'?');
}
async function verifyPlannerSaved(j,{remoteClient,online,plannerChangeIsCurrent,normaliseClock,vectaWithTimeout}){
  if(!remoteClient||!online()||!j||!j.id)return true;
  if(!plannerChangeIsCurrent(j))return true;
  var expectedDate=j.booking_date?String(j.booking_date).slice(0,10):null,
      expectedTech=String(j.technician||''),
      expectedTime=j.drop_time?normaliseClock(j.drop_time):null;
  for(var attempt=0;attempt<3;attempt++){
    if(!plannerChangeIsCurrent(j))return true;
    var check;
    try{check=await vectaWithTimeout(remoteClient.from('jobs').select('id,booking_date,technician,drop_time,updated_at').eq('id',j.id).maybeSingle(),12000,'Planner save verification');}
    catch(error){
      // The write may already have succeeded. A slow read is not evidence of a failed write.
      if(!plannerChangeIsCurrent(j))return true;
      if(attempt===2)throw error;
      continue;
    }
    if(!check||check.error||!check.data){
      if(attempt===2)throw new Error('The cloud database could not confirm the saved planner time. Refresh the planner before retrying.');
      continue;
    }
    if(check&&!check.error&&check.data){
      var actualDate=check.data.booking_date?String(check.data.booking_date).slice(0,10):null,
          actualTech=String(check.data.technician||''),
          actualTime=check.data.drop_time?normaliseClock(check.data.drop_time):null;
      if(actualDate===expectedDate&&actualTech===expectedTech&&actualTime===expectedTime)return true;
    }
    /* A planner move is an explicit user amendment. Re-apply the three scheduling
       fields directly if an older cloud value won a race with the first write. */
    if(!plannerChangeIsCurrent(j))return true;
    if(attempt===2)break;
    var stamp=new Date().toISOString(),patch={booking_date:expectedDate,technician:expectedTech,drop_time:expectedTime,updated_at:stamp};
    var retry=await remoteClient.from('jobs').update(patch).eq('id',j.id).select('id');
    if(retry&&retry.error)throw retry.error;
    j.updated_at=stamp;
  }
  throw new Error('The cloud database did not retain the new planner date / technician for '+(j.registration||j.id)+'.');
}
  root.VectaPlannerRules=Object.freeze({
    verifyPlannerSaved:verifyPlannerSaved,
    provisionalOrder:provisionalOrder,
    byTime:byTime,
    timeLocked:timeLocked,
    laneActive:laneActive,
    dropOrder:dropOrder,
    pickupMinutes:pickupMinutes,
    reservePickup:reservePickup,
    pickupText:pickupText,
    bindWorkshop:bindWorkshop,
    pickupReview:pickupReview,
    pickupCommit:pickupCommit,
    checkPickupMovement:checkPickupMovement,
    confirmTimeMove:confirmTimeMove,
    hoursForTypes:hoursForTypes,
    deferRender:deferRender,
    updateContent:updateContent,
    refreshArtwork:refreshArtwork,
    isUnallocated:isUnallocated,
    technicianName:technicianName
  });
})(typeof window!=='undefined'?window:globalThis);
