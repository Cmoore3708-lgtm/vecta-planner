import '../public/js/vecta-retail-rates.js';
import {verifyServicePrice} from './service-price-token.js';
import {bookingServiceExtra,serviceExtraSnapshot} from './service-extras.js';
export function bookingServicePrice(body, types, secret = process.env.GSF_SERVICE_QUOTE_SECRET) {
  if (!body.service_price_token) return null;
  const request = {registration:body.registration, service:body.service_choice,
    mileage:body.mileage_unknown || body.mileage === '' || body.mileage == null ? null : Number(body.mileage), range:body.parts_range || 'Mid Range'};
  if (!types.includes(request.service)) throw Error('INVALID_SERVICE_QUOTE');
  const price=verifyServicePrice(body.service_price_token,request,secret);
  const extra=bookingServiceExtra(body),offer=price.serviceExtra;
  const extraPrice=extra&&offer?.kind===extra.kind?offer:null;
  const extraTotal=extra?.choice==='replace'&&extraPrice?extraPrice.totalPence:0;
  // Older booking pages displayed the original signed amount.
  const version=body.service_estimate_version;
  const current=version===3||version===4||version===5,tieredEstimate=version===1||version===2||current;
  const rates=globalThis.VectaRetailRates;
  const tier=tieredEstimate?body.customer_preferences?.parts:'budget';
  const servicePence=rates.servicePence(price.totalPence,tier,version!==1,current&&rates.coreService(request.service)?rates.serviceUpliftPence:0,version!==5);
  const total=servicePence+extraTotal+(types.includes('MOT')?rates.motPence(true,version??0):0);
  const isGuide=price.guidePrice||(extraTotal>0&&extraPrice?.guidePrice);
  const snapshot='\n\n'+((isGuide||tieredEstimate)?'Service guide price: £':'Service price agreed: £')+(servicePence/100).toFixed(2)+(tieredEstimate?' estimated':'')+' including VAT.\n'+
    (isGuide?'Guide price — includes estimated parts costs.\n':'')+'Quote: '+price.id+' · Policy: '+price.policyVersion+'\n'+
    (price.oilSpecification?'Oil specification: '+price.oilSpecification+'\n':'')+
    price.items.map(item=>item.serviceAllowance?item.description+' · Confirm grade and fill before fitting':item.brand+' '+item.description+' ['+item.sku+']'+(item.kind==='oil'
      ? ' · Required '+(item.quantityMilli/1000)+'L; charged '+((item.chargedQuantityMilli??item.quantityMilli)/1000)+'L'
      : ' × '+(item.quantityMilli/1000))).join('\n');
  const partsQuote=extraTotal?{...price,...(isGuide?{guidePrice:true}:{}),items:[...price.items,...extraPrice.items]}:price;
  return {approximateCost:total/100,snapshot:snapshot+serviceExtraSnapshot(extra,extraPrice),quote:partsQuote};
}
