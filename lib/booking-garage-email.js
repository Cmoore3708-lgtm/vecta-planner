import {loyaltyOffer} from './loyalty-earning.js';
import {escape} from './booking-email-layout.js';

export const garageAppLabel='Install the Vecta App';
const benefits=[
 'Receive updates and live notifications about your booking',
 'Make bookings and request changes',
 loyaltyOffer,
 'Upload insurance documents',
 'View invoices and service sheets',
 'Get MOT and tax reminders'
];

export function bookingGarageEmailText(label, setupUrl){
 return ['Your Garage',...benefits.map(item=>'• '+item),label+': '+setupUrl].join('\n');
}

export function bookingGarageEmailHtml(labelHtml, setupUrl, {hasVehicleImage=false,vehicleLabel=""}={}){
 const rows=benefits.map(item=>`<tr><td valign="top" width="23" style="padding:0 0 8px;color:#ff8393;font-size:14px;line-height:20px" aria-hidden="true">&#10003;</td><td valign="top" style="padding:0 0 8px;color:#ffffff;font-size:14px;line-height:20px">${escape(item)}</td></tr>`).join('');
 return `<table role="presentation" data-vecta-garage-email width="100%" cellspacing="0" cellpadding="0" style="margin-top:18px"><tr><td bgcolor="#151215" style="background:#151215;color:#ffffff;border:1px solid #74414a;border-radius:12px;padding:18px 18px 20px;font-family:Arial,sans-serif">
<h2 style="margin:0 0 12px;color:#ffffff;font-size:28px;line-height:32px;font-weight:bold">Your Garage</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td bgcolor="#211b20" style="background:#211b20;border:1px solid #75444d;border-radius:9px;padding:10px 12px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td style="color:#ffffff;font-size:14px;line-height:19px;font-weight:bold">My Garage</td></tr></table>
${hasVehicleImage?`<img src="cid:booking-vehicle" width="450" alt="${escape(vehicleLabel||'Your booked vehicle')}" style="display:block;border:0;border-radius:6px;width:100%;max-width:450px;height:auto;margin:6px auto">`: ''}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td valign="middle" style="color:#ffffff;font-size:13px;line-height:18px"><b>Vecta loyalty bonus</b><br><span style="color:#ebc9d0;font-size:11px">Example balance</span></td><td align="right" valign="middle" style="color:#ff9cab;font-weight:bold;font-size:21px;line-height:26px">£15.50</td></tr></table>
</td></tr></table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:14px">${rows}</table>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-top:5px"><tr><td align="center" bgcolor="#bd1830" style="background:#bd1830;border-radius:7px"><a href="${escape(setupUrl)}" data-confirmation-field="install_heading" style="display:block;padding:12px 8px;color:#ffffff;font-size:15px;font-weight:bold;line-height:20px;text-decoration:none">${labelHtml}</a></td></tr></table>
</td></tr></table>`;
}
