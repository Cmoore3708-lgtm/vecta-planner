function vectaBookingBonusContent(bonusPence, {inPortal = false,basis='before_credit',creditPence=0,tyreOnly=false} = {}) {
 const hasEstimate = Number.isSafeInteger(bonusPence) && (bonusPence>0||bonusPence===0&&basis!=='before_credit');
 const amount = hasEstimate
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : 'Awaiting price';
 const detail=basis==='after_credit'&&Number.isSafeInteger(creditPence)&&creditPence>0 ? 'If '+new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(creditPence/100)+' loyalty credit is applied.' : basis==='invoice'?'Based on your invoice total.':'';
 return `<p class="bonusInstall">${tyreOnly?'Earn <strong>2.5% back</strong> on this tyre booking.':'Earn <strong>up to 5% back</strong> on eligible paid work. <span>Tyres earn 2.5%.</span>'}</p>
  <div class="bonusCopy"><h2>${hasEstimate ? 'Estimated loyalty bonus' : 'Your loyalty bonus'}</h2>
  <strong class="bonusAmount${hasEstimate ? '' : ' bonusPending'}">${amount}</strong></div>
  <img class="bonusPhoneImage" src="/assets/bonus-app-phone-black.webp" alt="VECTA app on a phone">
  <div class="bonusDetails"><p class="bonusDestination">${inPortal ? 'Towards your next booking' : 'Added to your balance after payment'}</p>${hasEstimate&&detail?'<small class="bonusBasis">'+detail+'</small>':''}</div>
  ${inPortal ? '<p class="bonusLinkText">Click here to see your bonus</p>' : '<p class="bonusInstructions"><a href="/app/home?setup=1&amp;register=1" target="_blank" rel="noopener">How to install the VECTA app (opens in a new tab)</a></p>'}`;
}
