// Replay only the remaining part of an entrance if the booking form redraws it.
(() => {
  if (!window.IntersectionObserver || !window.matchMedia) return;
  const preference = matchMedia('(prefers-reduced-motion: reduce)');
  const started = new Map();
  const targets = new WeakMap();
  const duration = 680;
  const observer = new IntersectionObserver(entries => {
    for (const {target, isIntersecting} of entries) {
      if (!isIntersecting || !target.isConnected) continue;
      observer.unobserve(target);
      if (preference.matches) continue;
      const {key, effect, delay} = targets.get(target);
      const now = performance.now();
      if (!started.has(key)) started.set(key, now);
      const elapsed = now - started.get(key);
      if (elapsed >= delay + duration) continue;
      target.style.setProperty('--vecta-motion-delay', (delay - elapsed) + 'ms');
      target.classList.add(effect);
      target.addEventListener('animationend', event => {
        if (!event.animationName.startsWith('vectaMotion')) return;
        target.classList.remove(effect);
        target.style.removeProperty('--vecta-motion-delay');
      }, {once:true});
    }
  }, {threshold:0.18});
  function watch(element, key, effect, delay = 0) {
    if (!element || targets.get(element)?.key === key || preference.matches) return;
    targets.set(element, {key, effect, delay});
    observer.observe(element);
  }
  function tiles(root) {
    root.querySelectorAll('.bookingWorkCard, .work-type-option').forEach((tile, index) => {
      watch(tile, 'tile-' + (tile.dataset.homeType || tile.dataset.type), index % 2 ? 'vecta-enter-right' : 'vecta-enter-left', (index % 2) * 50);
    });
  }
  window.VectaBookingMotion = {refresh(root, registration) {
    if (!root) return;
    // Old render targets are detached; release them before observing the new DOM.
    observer.disconnect();
    root.querySelectorAll('.work-type-option, .reg-wrap, .summary-plate').forEach(el => targets.delete(el));
    tiles(root);
    if (registration) watch(root.querySelector('.vehicle-top .reg-wrap, .vehicle-summary .summary-plate'), 'plate-' + registration.trim().toUpperCase(), 'vecta-plate-light');
  }};
  document.addEventListener('DOMContentLoaded', () => {
    if (!document.querySelector('.heroCards')) return;
    tiles(document);
    document.querySelectorAll('#how .step').forEach((step, index) => watch(step, 'step-' + index, 'vecta-step-trace', index * 85));
  });
})();
