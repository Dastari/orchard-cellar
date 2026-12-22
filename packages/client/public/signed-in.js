// Where the account server sends the sign-in card when it is done. It hands the answer to the game around it, on this
// origin only, and knows no token. Opened by itself (the button of a letter ends here), it goes to the game, which finds
// the signed-in account on its own.
// Contract: packages/auth/src/oidc-frame.ts (checked by oidc-frame.test.ts).
/* global window, location, history */
(function signedIn() {
  'use strict';
  var search = location.search;
  history.replaceState(null, '', '/signed-in.html');
  if (window.parent !== window) window.parent.postMessage({ type: 'orchard:oidc:framed', search: search }, location.origin);
  else location.replace('/');
})();
