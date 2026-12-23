// The account server sends its answer to the game's own address. When the question came from the sign-in card, that is
// the small frame in the card: it hands the answer to the game around it, on this origin only, and stops there. It knows
// no token. A classic script at the very beginning, so that no second game is loaded inside the card.
// Contract: packages/auth/src/oidc-frame.ts (checked by account-answer-boot.test.ts).
/* global window, document, location, history, URLSearchParams */
(function accountAnswer() {
  'use strict';
  if (window.parent === window) return;
  var search = location.search;
  if ((new URLSearchParams(search).get('state') || '').indexOf('frame.') !== 0) return;
  document.documentElement.setAttribute('data-account-answer', '');
  window.parent.postMessage({ type: 'orchard:oidc:framed', search: search }, location.origin);
  history.replaceState(null, '', '/');
  window.stop();
})();
