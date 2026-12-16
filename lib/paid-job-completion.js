// The origin is private job metadata. The mark only applies to this completion,
// not a later manual completion after the job has been reopened.
export function paymentCompletionStamp(job){
 const mark=String(job?.customer_note||'').match(/\[\[VECTA_(?:PAID|INVOICE)_COMPLETION:([^\]]+)\]\]/)?.[1];
 const stamp=Date.parse(mark||'');
 return job?.status==='completed'&&Number.isFinite(stamp)&&Date.parse(job.completed_at)===stamp?stamp:null;
}
export function paymentCompletionEvent(event,job){
 const stamp=paymentCompletionStamp(job);
 return stamp!==null&&event.kind==='booking_update'&&event.job_id===job.id&&
  event.message==='Workshop progress updated.'&&event.details?.status==='completed'&&
  Math.abs(Date.parse(event.created_at)-stamp)<60000;
}
