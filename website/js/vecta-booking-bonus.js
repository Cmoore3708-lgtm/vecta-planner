function vectaBookingBonusContent(bonusPence) {
 const amount = Number.isSafeInteger(bonusPence) && bonusPence > 0
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : '';
 const estimate = amount
  ? `<div class="bonusEstimate">Estimated bonus so far: <strong class="bonusAmount">${amount}</strong></div>`
  : '';
 return `<div class="bonusCopy"><h2>Your loyalty bonus</h2><p>Earn <b>5% back</b> on everything you spend.</p>${estimate}<p class="bonusDestination">Towards your next booking</p><p>When you install the <img class="bonusWordmark" src="/assets/vecta-app-wordmark.webp" alt="VECTA"> app<br>Instructions to follow….</p></div><div class="bonusPhoto"><img src="/assets/bonus-app-phone.webp" alt="VECTA icon on the phone Home Screen"></div>`;
}
