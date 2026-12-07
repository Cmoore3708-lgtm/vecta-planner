function vectaBookingBonusContent(bonusPence, {inPortal = false,basis='before_credit',creditPence=0} = {}) {
 const hasEstimate = Number.isSafeInteger(bonusPence) && (bonusPence>0||bonusPence===0&&basis!=='before_credit');
 const amount = hasEstimate
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : 'Awaiting price';
 const detail=basis==='after_credit'&&Number.isSafeInteger(creditPence)&&creditPence>0 ? 'If '+new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}).format(creditPence/100)+' loyalty credit is applied.' : basis==='invoice'?'Based on your invoice total.':'Before any loyalty credit is used.';
 return `<div class="bonusCopy"><h2>${hasEstimate ? 'Estimated loyalty bonus' : 'Your loyalty bonus'}</h2>
  <strong class="bonusAmount${hasEstimate ? '' : ' bonusPending'}">${amount}</strong>
  <p class="bonusDestination">${inPortal ? 'Towards your next booking' : 'Added to your balance after payment'}</p>${hasEstimate?'<small class="bonusBasis">'+detail+'</small>':''}</div>
  <img class="bonusPhoneImage" src="/assets/bonus-app-phone-black.webp" alt="VECTA app on a phone">
  <p class="bonusInstall">Earn <strong>5% back</strong> on eligible paid work. No app needed.</p>
  ${inPortal ? '<p class="bonusLinkText">Click here to see your bonus</p>' : '<p class="bonusInstructions"><a href="/app/home?setup=1&amp;register=1" target="_blank" rel="noopener">How to install the VECTA app (opens in a new tab)</a></p>'}`;
}
