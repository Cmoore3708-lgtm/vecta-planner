// A reopened customer page should start with its header in view.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.addEventListener('pageshow', event => {
  // Honour links to a named section when the customer follows one.
  if (!event.persisted && location.hash && document.getElementById(location.hash.slice(1))) return;
  window.scrollTo({top: 0, behavior: 'instant'});
});
