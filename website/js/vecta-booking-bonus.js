function vectaBookingBonusContent(bonusPence, {inPortal = false} = {}) {
 const hasEstimate = Number.isSafeInteger(bonusPence) && bonusPence > 0;
 const amount = hasEstimate
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : 'Awaiting price';
 return `<div class="bonusCopy"><h2>${hasEstimate && !inPortal ? 'Estimated loyalty bonus' : 'Your loyalty bonus'}</h2>
  <strong class="bonusAmount${hasEstimate ? '' : ' bonusPending'}">${amount}</strong>
  <p class="bonusDestination">${inPortal ? 'Towards your next booking' : 'Added to your balance after payment'}</p></div>
  <img class="bonusPhoneImage" src="/assets/bonus-app-phone-black.webp" alt="VECTA app on a phone">
  <p class="bonusInstall">Install the <strong>VECTA</strong> app to earn <strong>5% back.</strong></p>
  ${inPortal ? '<p class="bonusLinkText">Click here to see your bonus</p>' : '<p class="bonusInstructions"><a href="/app/home?setup=1&amp;register=1" target="_blank" rel="noopener">How to install the VECTA app (opens in a new tab)</a></p>'}`;
}
