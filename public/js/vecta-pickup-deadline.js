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

  function requestedPickupBannerHtml(job,requests,esc){
    var deadline=requestedPickupDeadline(job,requests);
    if(!deadline)return '';
    return '<div data-job-pickup-by="" style="box-sizing:border-box;margin:0 0 10px;padding:9px 12px;border:2px solid #991b1b;border-left-width:6px;border-radius:6px;background:#fff5f5;color:#681818;overflow-wrap:anywhere;break-inside:avoid"><strong style="font-size:1.1em">Requested pickup by:</strong> <strong style="font-size:1.15em">'+esc(deadline)+'</strong></div>';
  }

  function dashboardBadgeHtml(job,requests,esc){
    var deadline=requestedPickupDeadline(job,requests).replace(/\s+/g,' ');
    if(!deadline||job.card_type==='mini_task')return '';
    return '<span class="dashboardPickupBadge"><strong>Collection</strong><span>'+esc(deadline)+'</span></span>';
  }

  root.VectaPickupDeadline={read:requestedPickupDeadline,dashboardBadgeHtml,requestedPickupBannerHtml:requestedPickupBannerHtml};
})(typeof window!=='undefined'?window:globalThis);
