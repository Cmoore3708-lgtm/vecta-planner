// compatibility for older booking pages: a plate plus a guessed contact is
// not authentication. Route through the same verified account as My Garage.
import {installedSession} from '../lib/customer-install-session.js';
import {portalEntryOrigin} from '../lib/portal-entry.js';
import {garageAccount} from '../lib/customer-garage-auth.js';
import {allowRegistrationLookup,progressDb} from '../lib/job-progress-handler.js';
import {garageBookingDetails} from '../lib/customer-garage.js';
const normPhone=value=>String(value||'').replace(/\D/g,'').replace(/^44/,'0');
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST')return res.status(405).json({error:'Method not allowed'});
 if(!portalEntryOrigin(req))return res.status(403).json({found:false});
 const contact=String(req.body?.contact||'').trim();
 if(contact.length>254||(!contact.includes('@')&&normPhone(contact).length<7))return res.status(400).json({found:false});
 if(!allowRegistrationLookup('garage:'+String(req.headers?.['x-real-ip']||req.headers?.['x-forwarded-for']||'unknown')))return res.status(429).json({found:false});
 try{
  const account=await garageAccount(progressDb,installedSession(req));
  const {registration,profile}=await garageBookingDetails(progressDb,account,req.body?.registration);
  const matches=contact.includes('@')?contact.toLowerCase()===profile.email:!!profile.phone&&normPhone(contact)===normPhone(profile.phone);
  if(!matches)return res.status(404).json({found:false});
  return res.status(200).json({found:true,customer:{name:profile.name,phone:profile.phone,email:profile.email},vehicles:[{registration,vehicle:''}]});
 }catch(error){return res.status([400,401,403,404].includes(error.status)?error.status:503).json({found:false});}
}
