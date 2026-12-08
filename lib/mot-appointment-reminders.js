const deliveryPath='mot_appointment_reminder_deliveries';
const noticeUrl='/?view=planner';

// Standard web push for the existing worker and iOS declarative alerts.
// No booking count or app_badge: MOT reminders must not clear a booking badge.
export function motReminderPayload(row){
  const title='VECTA MOT reminder',body='MOT due at '+row.appointment_time+'. Open Workshop Pro to see the vehicle.';
  const tag='vecta-mot-'+row.job_id+'-'+Date.parse(row.appointment_at);
  return {
    title,body,tag,url:noticeUrl,taskReminder:true,web_push:8030,
    notification:{title,body,tag,navigate:new URL(noticeUrl,'https://vecta-planner.vercel.app').href,silent:false}
  };
}

export async function dispatchMotAppointmentReminders(db,send,now=Date.now){
  const rows=await db('rpc/claim_mot_appointment_reminders',{method:'POST',body:{}});
  const results=await Promise.allSettled(rows.map(async row=>{
    const ttl=Math.floor((Date.parse(row.appointment_at)-now())/1000);
    if(!Number.isFinite(ttl)||ttl<1)return;
    try{
      await send(row.subscription,motReminderPayload(row),{urgency:'high',TTL:ttl});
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
