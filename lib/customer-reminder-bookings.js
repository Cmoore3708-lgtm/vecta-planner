// Work types are the saved selection, never the customer-facing description.
export function reminderBookingKinds(job){
 const raw=Array.isArray(job.job_types)&&job.job_types.length?job.job_types:String(job.job_type||'').split(/\s*(?:\|\||,)\s*/);
 const types=raw.map(type=>String(type||'').trim().toLowerCase().replace(/\s+/g,' '));
 // Workshop Pro explicitly maps legacy Minor/Small Service to the annual Full
 // Service. Major was retired but remains a valid historical annual service.
 const annual=types.some(type=>['full service','annual service','major service','minor service','small service','ev servicing','ev annual service','ev major service'].includes(type));
 // Retired generic and historical EV Service labels remain valid completed-
 // history date anchors, not proof of an upcoming annual booking or interval.
 const legacyTypes=['service','ev service'];
 const legacyAnnual=types.some(type=>legacyTypes.includes(type))&&!types.some(type=>!legacyTypes.includes(type)&&/service|oil.*filter|safety|dpf/i.test(type));
 return {mot:types.some(type=>/^(?:mot|m\.o\.t\.?)(?: test)?$/.test(type)),service:annual,legacyAnnual};
}
export function reminderBookingVisible(job){return !job.deleted&&!job.deleted_at&&!job.no_vehicle&&job.card_type!=='quote'&&!/\[\[VECTA_(?:SOFT_DELETE|DELETED)[:\]]/i.test(job.customer_note||'');}
export const reminderBookingActive=job=>!job.archived&&['booked','arrived','in_progress'].includes(job.status);
export const reminderBookingFinished=job=>['completed','invoiced','invoice_created','ready_to_invoice','work_complete'].includes(job.status);
