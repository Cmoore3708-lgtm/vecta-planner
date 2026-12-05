import {sendBookingPushSubscription,sendPushSubscription,supabaseRest} from './_push.js';
import {requireWorkshopLogin} from '../lib/workshop-access.js';

export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
  if(!await requireWorkshopLogin(req,res))return;
  try{
    const endpoint=String(req.body&&req.body.endpoint||'');
    if(!endpoint.startsWith('https://'))return res.status(400).json({error:'Missing iPhone push subscription'});
    const rows=await supabaseRest(`workshop_push_subscriptions?select=subscription,audience&endpoint=eq.${encodeURIComponent(endpoint)}&limit=1`);
    if(!Array.isArray(rows)||!rows.length)return res.status(404).json({error:'This iPhone subscription was not saved in Supabase'});
    // Use the saved device audience: a locked-phone test may be triggered from
    // a different authenticated browser. Request fields never choose its role.
    if(rows[0].audience!=='mechanic'){
      // A visible test badge verifies background badging without creating a booking.
      // Opening Workshop Pro reconciles it with the real unread booking count.
      await sendBookingPushSubscription(rows[0].subscription,{
        title:'VECTA booking notification test',
        body:'Test only — no new booking. Check the alert and badge before opening Workshop Pro.',
        count:1,
        tag:'vecta-push-test'
      });
    }else{
      // Mechanics share setup but do not receive website bookings. Keep their
      // existing zero-badge test and relative navigation on the mechanic app.
      await sendPushSubscription(rows[0].subscription,{
        title:'VECTA alerts are working',
        body:'Background website booking notifications are now connected.',
        count:0,
        tag:'vecta-push-test',
        url:'/?view=websiteRequests'
      });
    }
    // Acceptance by the push service is not confirmation of delivery to the phone.
    return res.status(200).json({ok:true});
  }catch(error){
    console.error('Push test failed',error);
    const detail=error&&error.message?String(error.message):'Unknown push error';
    return res.status(500).json({error:`Test notification failed: ${detail}`});
  }
}
