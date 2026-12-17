(function(root){
  'use strict';
  const labels={scheduled:'Expected',missing:'Awaiting arrival',waiting:'On site · waiting',underway:'In the workshop',checking:'Work finished · final checks',due:'Complete · awaiting payment',paid:'Paid · awaiting collection',ready:'Ready for collection',collected:'Collected'};
  const normal=value=>String(value||'').trim().toLowerCase();
  const plate=value=>String(value||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
  function invoiceState(invoice,job){
    if(!invoice||!job||invoice.job_id!==job.id||!plate(job.registration)||plate(invoice.registration)!==plate(job.registration)||invoice.fleet_customer||invoice.eom_month||['fleet_eom','vehicle_tax_eom'].includes(invoice.source))return null;
    const status=normal(invoice.status);
    if(['draft','void','cancelled','canceled','deleted','refunded'].includes(status))return null;
    if(['part_paid','part_refunded'].includes(status))return 'due';
    return status==='paid'||['card','cash','bacs'].includes(normal(invoice.payment_method))?'paid':'due';
  }
  const finished=job=>['completed','invoiced','invoice_created'].includes(normal(job?.status));
  const londonClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function motDelay(job,today,now){
    if(!Number.isFinite(now)||job.archived||normal(job.status)!=='booked'||job.booking_date!==today||
      (job.visit_presence_date===job.booking_date&&['missing','waiting','collected'].includes(job.visit_presence)))return null;
    const motOnly=root.VectaJobRules?.motOnly;
    const work=String(job.work_required||'').trim().replace(/^NEVOS vehicle: (?:YES|NO)[ \t]*\r?\n(?:[ \t]*\r?\n)?/i,'');
    if(!motOnly?.(job.job_type||job.job_types,work)||(job.job_types?.length&&!motOnly(job.job_types,work)))return null;
    const marker=String(job.customer_note||'').match(/\[\[MOT_TIME:([^\]]+)\]\]/i)?.[1];
    const appointment=String(marker||job.mot_time||'').trim().match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
    if(!appointment)return null;
    const [hour,minute]=londonClock.format(new Date(now)).split(':').map(Number);
    const minutes=(Number(appointment[1])-hour)*60+Number(appointment[2])-minute;
    return minutes<=0?0:minutes*60000-now%60000;
  }
  function state(job,{today,billing=job.visit_billing,staff=true,now=null}={}){
    if(job.booking_date>today)return 'scheduled';
    if(job.visit_presence_date===job.booking_date&&job.visit_presence==='collected')return 'collected';
    if(finished(job)&&(billing==='paid'||billing==='due'))return staff?billing:'ready';
    const status=normal(job.status);
    if(['completed','invoiced','invoice_created'].includes(status))return staff?'checking':'ready';
    if(status==='work_complete')return 'checking';
    if(['in_progress','in progress','ready_to_invoice'].includes(status))return 'underway';
    if(job.visit_presence_date===job.booking_date&&job.visit_presence==='missing')return 'missing';
    return motDelay(job,today,now)===0?'underway':'waiting';
  }
  function invoiceMessage(body,invoice,job){
    const billing=invoiceState(invoice,job||{id:invoice.job_id,registration:invoice.registration});
    return billing==='paid'?body.replace('We will send a payment link from BeePaid via text message shortly…','Your invoice has been paid.'):body;
  }
  function whatsappInvoiceMessage(body,invoice,job){
    const collected=job?.booking_date&&job.visit_presence_date===job.booking_date&&job.visit_presence==='collected';
    if(collected||!(Number(invoice.total)>0)||invoiceState(invoice,job||{id:invoice.job_id,registration:invoice.registration})!=='due')return body;
    return body.replace(/ Thank you for your custom\.$/,' Please make payment before collecting your vehicle. Thank you for your custom.');
  }
  const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'});
  root.VectaVisitRules={labels,state,motDelay,finished,invoiceState,invoiceMessage,whatsappInvoiceMessage,today:()=>dayFormat.format(new Date())};
})(globalThis);
