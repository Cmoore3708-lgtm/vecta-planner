function vectaBookingBonusContent(bonusPence) {
 const amount = Number.isSafeInteger(bonusPence) && bonusPence > 0
  ? new Intl.NumberFormat('en-GB', {style:'currency', currency:'GBP'}).format(bonusPence / 100)
  : '';
 const estimate = amount ? `Estimated bonus so far: ${amount}` : 'Earn 5% back';
 return `<div class="bonusCopy"><small>YOUR BOOKING BONUS · 5% BACK</small><strong>${estimate} <span class="bonusDestination">Towards your next booking</span></strong><p>When you install the <img class="bonusWordmark" src="/assets/vecta-header.png" alt="VECTA"> app</p></div><div class="bonusPhoto"><img src="/assets/bonus-app-phone.webp" alt="VECTA icon on the phone Home Screen"></div>`;
}
