const deliveryPath='mot_appointment_reminder_deliveries';
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const clean=(value,max)=>String(value||'').replace(/[\s\x00-\x1f\x7f]+/g,' ').trim().slice(0,max);

// Standard web push for the existing worker and iOS declarative alerts.
// No booking count or app_badge: MOT reminders must not clear a booking badge.
export function motReminderPayload(row,vehicle){
  const at=Date.parse(row.appointment_at);
  const registration=clean(vehicle?.registration,18).toUpperCase();
  const name=clean([vehicle?.make,vehicle?.model].filter(Boolean).join(' ')||vehicle?.vehicle,70);
  const title='MOT at '+row.appointment_time+(registration?' · '+registration:'');
  const body=(name?name+'. ':'')+'Tap to see the vehicle in Workshop Pro.';
  const tag='vecta-mot-'+row.job_id+'-'+at;
  const url='/?view=planner'+(uuid.test(row.job_id)&&Number.isFinite(at)?'&mot_job='+row.job_id+'&mot_at='+at:'');
  return {
    title,body,tag,url,taskReminder:true,web_push:8030,
    notification:{title,body,tag,navigate:new URL(url,'https://vecta-planner.vercel.app').href,silent:false}
  };
}

export async function dispatchMotAppointmentReminders(db,send,now=Date.now){
  const rows=await db('rpc/claim_mot_appointment_reminders',{method:'POST',body:{}});
  const ids=[...new Set(rows.map(row=>row.job_id).filter(id=>uuid.test(id)))];
  let vehicles=new Map();
  if(ids.length){
    const query=new URLSearchParams({select:'id,registration,make,model,vehicle',id:'in.('+ids.join(',')+')'});
    // A lookup failure must not delay alerts past the booked test.
    try{vehicles=new Map((await db('jobs?'+query,{method:'GET'})||[]).map(job=>[job.id,job]));}catch{}
  }
  const results=await Promise.allSettled(rows.map(async row=>{
    const ttl=Math.floor((Date.parse(row.appointment_at)-now())/1000);
    if(!Number.isFinite(ttl)||ttl<1)return;
    try{
      await send(row.subscription,motReminderPayload(row,vehicles.get(row.job_id)),{urgency:'high',TTL:ttl});
    }catch(error){
      if(![404,410].includes(error?.statusCode))throw error;
      await db('workshop_push_subscriptions?endpoint=eq.'+encodeURIComponent(row.endpoint),{method:'DELETE'});
      return;
    }
    const match=new URLSearchParams({job_id:'eq.'+row.job_id,appointment_at:'eq.'+row.appointment_at,endpoint:'eq.'+row.endpoint});
    await db(deliveryPath+'?'+match,{method:'PATCH',body:{sent:true}});
  }));
  return {claimed:rows.length,failed:results.filter(result=>result.status==='rejected').length};
}
