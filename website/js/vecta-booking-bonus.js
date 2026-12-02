function vectaBookingBonusContent(bonusPence) {
 const hasEstimate = Number.isSafeInteger(bonusPence) && bonusPence > 0;
 const amount = hasEstimate
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : '5%';
 return `<div class="bonusCopy"><h2>${hasEstimate ? 'Estimated loyalty bonus' : 'Your loyalty bonus'}</h2>
  <strong class="bonusAmount">${amount}</strong>
  <p class="bonusDestination">Towards your next booking</p></div>
  <img class="bonusPhoneImage" src="/assets/bonus-app-phone-black.webp" alt="VECTA app on a phone">
  <p class="bonusInstall">Install the <strong>VECTA</strong> app to earn <strong>5% back.</strong></p>
  <p class="bonusInstructions">App installation instructions to follow.</p>`;
}
