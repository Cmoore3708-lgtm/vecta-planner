(function(root){
  'use strict';

  function usablePickupDeadline(value){
    var raw=String(value??'').trim();
    return /^(?:not provided|not specified|none|n\/?a|no(?: (?:specific )?(?:time|deadline|preference))?|any\s*time)[.!]?$/i.test(raw)?'':raw;
  }

  function requestedPickupDeadline(job,requests){
    if(!job)return '';
    var requestId=String(root.VectaBookingRules?.requestIdFromJob(job)||job.website_request_id||'').trim(),jobId=String(job.id||'').trim();
    var rows=Array.isArray(requests)?requests:[];
    var linked=(requestId&&rows.find(function(r){return String(r?.id||'')===requestId;}))||
      (jobId&&rows.find(function(r){return String(r?.job_id||'')===jobId;}));
    if(linked&&Object.hasOwn(linked,'completion_deadline'))return usablePickupDeadline(linked.completion_deadline);
    var direct=usablePickupDeadline(job.completion_deadline);
    if(direct)return direct;

    // Archived website requests are often absent on the mechanic device.
    // Read their captured field, not unrelated comments or a different job with the same reg.
    var note=String(job.customer_note||'');
    if(!linked&&!requestId&&!/website[ _-]+booking/i.test([job.booking_source,job.source].join(' ')))return '';
    var matches=Array.from(note.matchAll(/(?:^|\|\|)\s*Completion deadline:\s*([^|]*?)(?=\s*\|\||\r?\n\[\[|$)/gi));
    return usablePickupDeadline(matches.at(-1)?.[1]);
  }

  // Office-entered collection is a display preference, not an instruction to
  // reschedule work or overwrite a customer's linked website request.
  function normaliseCollectionTime(value){
    var time=String(value??'').trim();
    return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)?time:'';
  }

  function manualCollectionTime(job){
    var matches=String(job?.customer_note||'').matchAll(/\[\[VECTA_COLLECTION_TIME:([^\]]*)\]\]/g);
    return normaliseCollectionTime(Array.from(matches).at(-1)?.[1]);
  }

  function withManualCollectionTime(note,value){
    var existing=String(note||'');
    var time=normaliseCollectionTime(value);
    if(String(value??"").trim()&&!time)return existing;
    if(time===manualCollectionTime({customer_note:existing}))return existing;
    var clean=existing.replace(/\n?\[\[VECTA_COLLECTION_TIME:[^\]]*\]\]/g,'');
    return time?clean+(clean?'\n':'')+'[[VECTA_COLLECTION_TIME:'+time+']]':clean;
  }

  function editorHtml(job,hidden,esc){
    if(hidden)return '';
    return '<div class="field"><label for="job_collection_time">Collection time</label><input id="job_collection_time" type="time" value="'+esc(manualCollectionTime(job))+'"></div>';
  }

  function displayedPickupDeadline(job,requests){
    return requestedPickupDeadline(job,requests)||manualCollectionTime(job);
  }

  function requestedPickupBannerHtml(job,requests,esc){
    var deadline=displayedPickupDeadline(job,requests);
    if(!deadline)return '';
    return '<div data-job-pickup-by="" style="box-sizing:border-box;margin:0 0 10px;padding:9px 12px;border:2px solid #991b1b;border-left-width:6px;border-radius:6px;background:#fff5f5;color:#681818;overflow-wrap:anywhere;break-inside:avoid"><strong style="font-size:1.1em">Requested pickup by:</strong> <strong style="font-size:1.15em">'+esc(deadline)+'</strong></div>';
  }

  function dashboardBadgeHtml(job,requests,esc){
    var deadline=displayedPickupDeadline(job,requests).replace(/\s+/g,' ');
    if(!deadline||job.card_type==='mini_task')return '';
    // Compact display only. Keep the original request on the job and don't
    // turn a range, a different day or an "after" request into a deadline.
    var times=Array.from(deadline.matchAll(/(?<![\w:])(?:(?:1[0-2]|0?[1-9])(?::[0-5]\d)?\s*[ap]\.?m\.?|(?:[01]?\d|2[0-3]):[0-5]\d|noon|midday|midnight)(?![\w:]|\s*[ap]\.?m\b)/gi));
    var time=times.length===1&&!/\b(?:after|from|between|tomorrow|next|or|ish)\b/i.test(deadline)?times[0][0]:'';
    return '<span class="dashboardPickupBadge" title="'+esc(deadline).replace(/"/g,'&quot;')+'">Collection'+(time?' '+esc(time):'')+'</span>';
  }

  root.VectaPickupDeadline={read:requestedPickupDeadline,manualCollectionTime,withManualCollectionTime,editorHtml,dashboardBadgeHtml,requestedPickupBannerHtml:requestedPickupBannerHtml};
})(typeof window!=='undefined'?window:globalThis);
