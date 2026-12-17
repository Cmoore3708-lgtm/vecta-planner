import {loyaltyOffer} from './loyalty-earning.js';
import {escape} from './booking-email-layout.js';

export const garageAppLabel='Install the Vecta App';
const benefits=[
 'Receive updates and live notifications about your booking',
 'Make bookings and request changes',
 'Upload insurance documents',
 'View invoices and service sheets',
 'Get MOT and tax reminders'
];

export const tyreBookingOffer='Earn 2.5% back on this tyre booking.';
const loyaltyCopy=({tyreOnly=false,bonus=null}={})=>({
 headline:tyreOnly?tyreBookingOffer:loyaltyOffer+'.',
 estimate:Number.isSafeInteger(bonus)&&bonus>0?new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(bonus/100):null
});
export function bookingGarageEmailText(label, setupUrl, options){
 const {headline,estimate}=loyaltyCopy(options);
 return ['Your Garage',headline,...(estimate?['Estimated loyalty bonus: '+estimate]:[]),...benefits.map(item=>'• '+item),label+': '+setupUrl].join('\n');
}

export function bookingGarageEmailHtml(labelHtml, setupUrl, options={}){
 const {hasVehicleImage=false,vehicleLabel=""}=options,{headline,estimate}=loyaltyCopy(options);
 const rows=benefits.map(item=>`<tr><td valign="top" width="23" style="padding:0 0 8px;color:#ff8393;font-size:14px;line-height:20px" aria-hidden="true">&#10003;</td><td valign="top" style="padding:0 0 8px;color:#ffffff;font-size:14px;line-height:20px">${escape(item)}</td></tr>`).join('');
 return `<table role="presentation" data-vecta-garage-email width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px"><tr><td bgcolor="#151215" style="background:#151215;color:#ffffff;border:1px solid #74414a;border-radius:12px;padding:18px 18px 20px;font-family:Arial,sans-serif">
<h2 style="margin:0 0 12px;color:#ffffff;font-size:28px;line-height:32px;font-weight:bold">Your Garage</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td bgcolor="#211b20" style="background:#211b20;border:1px solid #75444d;border-radius:9px;padding:10px 12px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="color:#ffffff;font-size:14px;line-height:19px;font-weight:bold">My Garage</td></tr></table>
${hasVehicleImage?`<img src="cid:booking-vehicle" width="450" alt="${escape(vehicleLabel||'Your booked vehicle')}" style="display:block;border:0;border-radius:6px;width:100%;max-width:450px;height:auto;margin:6px auto">`: ''}
<p style="margin:6px 0 0;color:#ffffff;font-size:13px;line-height:18px"><b>${escape(headline)}</b></p>
${estimate?'<p style="margin:3px 0 0;color:#ff9cab;font-size:13px;line-height:18px">Estimated loyalty bonus: <b>'+escape(estimate)+'</b></p>':''}
</td></tr></table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px">${rows}</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:5px"><tr><td align="center" bgcolor="#bd1830" style="background:#bd1830;border-radius:7px"><a href="${escape(setupUrl)}" data-confirmation-field="install_heading" style="display:block;padding:12px 8px;color:#ffffff;font-size:15px;font-weight:bold;line-height:20px;text-decoration:none">${labelHtml}</a></td></tr></table>
</td></tr></table>`;
}
