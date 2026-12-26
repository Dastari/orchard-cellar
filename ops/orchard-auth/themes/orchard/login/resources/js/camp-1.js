/* The sign-in form as part of the game's camp. This file comes from the account server only, never from the game: it can
 * see what is typed here, so nothing else may bring a script to this page. It tells the game which page is shown and how
 * high it is, and never what is written on it. Without it every page still works on its own. */
/* global window, document, location, sessionStorage, fetch, setTimeout, setInterval, clearInterval, ResizeObserver */
(function camp() {
  'use strict';
  var meta = function (name) { var tag = document.querySelector('meta[name="' + name + '"]'); return tag ? tag.content : ''; };
  var game = meta('orchard-game'), root = document.documentElement, framed = window.parent !== window;
  // the kit's newest look, from the game; until it is there, and when it cannot be fetched, the copy beside this file is used
  if (game && meta('orchard-style')) {
    var look = document.createElement('link'); look.rel = 'stylesheet'; look.href = game + meta('orchard-style'); look.referrerPolicy = 'no-referrer';
    document.head.append(look);
  }
  // the game names the frame after the room it has: a phone held sideways is low
  if (framed) { root.classList.add('framed'); root.classList.toggle('low', window.name === 'orchard-account-low'); }
  var tell = function (type, more) { if (framed && game) window.parent.postMessage(Object.assign({ type: 'orchard:sign-in:' + type }, more), game); };
  var CONFIRMED = 'orchard:confirmed';
  var one = function (query) { return document.querySelector(query); };

  function ready() {
    var page = (document.body.dataset.pageId || '').replace(/^login-login-|^login-/, ''), title = one('#kc-page-title'), card = one('.kit-page');
    tidy(page);
    var height = function () { return Math.ceil(card.getBoundingClientRect().height) + 7; }, last = '';
    var report = function () {
      var now = { page: page, title: title ? title.textContent.trim().slice(0, 60) : '', height: height() }, key = JSON.stringify(now);
      if (key !== last) { now.fresh = last === ''; last = key; tell('page', now); }
    };
    report();
    if (window.ResizeObserver) new ResizeObserver(report).observe(card);
    if (document.fonts) document.fonts.ready.then(report);
    window.addEventListener('message', function (event) {
      if (event.source !== window.parent || event.origin !== game) return;
      if (event.data && event.data.type === 'orchard:sign-in:write') write();
      if (event.data && event.data.type === 'orchard:sign-in:room') { root.classList.toggle('low', event.data.low === true); if (event.data.smooth) root.dataset.smooth = event.data.smooth; }
    });
    // several tries at the same button would be answered with "this page waited too long"
    document.addEventListener('submit', function (event) {
      if (event.defaultPrevented) return;
      root.setAttribute('aria-busy', 'true'); tell('busy');
      var go = event.target.querySelector('.kit-main'); if (go) setTimeout(function () { go.disabled = true; if (go.value) go.value = 'One moment…'; }, 0);
    });
    document.addEventListener('keydown', function (event) {
      if (event.key !== 'Escape') return;
      var back = one('.kit-back a, a.kit-back'); if (back) back.click(); else tell('escape');
    });
    // links that lead back to the game would open a second game inside the card
    document.addEventListener('click', function (event) {
      var link = event.target.closest && event.target.closest('a[href]');
      if (framed && link && link.origin === game) { event.preventDefault(); tell('again'); }
    });
  }
  /** The keyboard goes to the first field that needs something. */
  function write() {
    var fields = Array.from(document.querySelectorAll('.kit-field:not([disabled])')).filter(function (field) { return field.offsetParent !== null; });
    var next = fields.find(function (field) { return field.getAttribute('aria-invalid') === 'true' && field.type === 'password'; }) || fields.find(function (field) { return !field.value; }) || fields[0];
    if (next) next.focus({ preventScroll: true });
  }
  /** Small things the account server's own pages leave to us. */
  function tidy(page) {
    var username = one('#username'), form = one('#kc-content form'), note = one('#input-error');
    if (username) { username.type = 'email'; username.inputMode = 'email'; username.autocapitalize = 'none'; username.spellcheck = false; username.closest('form').noValidate = true; }
    // the names browsers fill in by themselves, where the account server's own pages leave them out
    [['#username', 'username'], ['#email', 'email'], ['#firstName', 'given-name'], ['#lastName', 'family-name']].forEach(function (pair) {
      var field = one(pair[0]); if (field && !field.getAttribute('autocomplete')) field.setAttribute('autocomplete', pair[1]);
    });
    if (one('#email')) { one('#email').inputMode = 'email'; one('#email').autocapitalize = 'none'; one('#email').spellcheck = false; }
    // what went wrong with signing in belongs to both fields, so it stands over them
    if (note && page === 'login') { note.className = 'kit-says'; note.setAttribute('role', 'alert'); form.prepend(note); }
    if (page === 'login' && username) confirmed(username, form);
    // one password that can be looked at, instead of the same one twice
    var first = one('#password-new') || (page === 'register' && one('#password')), again = one('#password-confirm');
    if (first && again) {
      again.closest('.kit-row').hidden = true;
      first.closest('form').addEventListener('submit', function () { again.value = first.value; }, true);
    }
    // first and last name share a line, so the form also fits a phone held sideways
    var given = one('#firstName'), family = one('#lastName');
    if (page === 'register' && given && family) {
      var two = document.createElement('div'); two.className = 'kit-two';
      given.closest('.kit-row').before(two); two.append(given.closest('.kit-row'), family.closest('.kit-row'));
    }
    // the way back stands under a line, after the button
    var back = Array.from(document.querySelectorAll('.kit-line a')).find(function () { return page === 'register' || page === 'reset-password'; });
    if (back) {
      var row = back.closest('span') || back, foot = document.createElement('div'); foot.className = 'kit-foot';
      if (page === 'register') { var other = document.createElement('div'); other.className = 'kit-other'; other.append('Already here?', back); back.textContent = 'Sign in'; foot.append(other); row.remove(); }
      else { row.className = 'kit-back'; foot.append(row); }
      form.after(foot);
    }
    if (page === 'reset-password') { var info = one('.kit-foot#kc-info'), send = one('.kit-main'); if (info) { info.className = 'kit-row'; form.before(info); } if (send) send.value = 'Send the letter'; }
    if (page === 'update-password') { var save = one('.kit-main'); if (save) save.value = 'Save and sign in'; }
    if (page === 'verify-email') {
      var mild = one('.kit-says.alert-warning'), told = one('#kc-content .instruction'), more = one('#kc-info-wrapper .instruction'), resend = more && more.querySelector('a');
      if (mild) mild.remove();
      if (told) told.innerHTML = told.innerHTML.replace(/[^\s<>&]+@[^\s<>&]+[^\s<>&.]/, '<b>$&</b>');
      if (resend) { resend.textContent = 'Send again'; var line = document.createElement('div'); line.className = 'kit-other'; line.append(more.firstChild.textContent.trim(), resend); more.replaceWith(line); }
      waitForLetter(page);
    }
    // the same question may have been answered on the device where the letter was opened
    if (page === 'update-password' && framed) waitForLetter(page);
    if (page === 'page-expired') {
      var fresh = one('#loginRestartLink'), said = one('#kc-content .instruction');
      if (fresh && said) { said.textContent = 'This page waited too long.'; button(fresh, 'Start again', said); }
    }
    if (page === 'info' || page === 'error') {
      var on = one('#kc-content a'), words = one('#kc-content .instruction');
      if (on) { var old = on.parentElement; button(on, on.textContent, words); if (old && !old.textContent.trim()) old.remove(); }
      else if (game && words) { on = document.createElement('a'); on.href = game + '/'; button(on, framed ? 'Sign in' : 'To the game', words); }
    }
  }
  function confirmed(username, form) {
    var address;
    try { address = sessionStorage.getItem(CONFIRMED); sessionStorage.removeItem(CONFIRMED); } catch { return; }
    if (address === null) return;
    var says = document.createElement('div'); says.className = 'kit-says alert-success'; says.setAttribute('role', 'status');
    says.textContent = 'Your e-mail is confirmed. Choose your password there, then sign in here.';
    form.prepend(says); if (!username.value) username.value = address;
  }
  /** A link that is the way on looks like it. */
  function button(link, text, after) { link.className = 'kit-main'; link.textContent = text; after.after(link); }
  /** The button in the letter may be pressed on another device: the page asks again by itself, and goes on when it can. */
  function waitForLetter(page) {
    var here = location.href, asked = 0, same = 'data-page-id="login-login-' + page + '"';
    var typed = function () { return Array.from(document.querySelectorAll('.kit-field')).some(function (field) { return field.value; }); };
    // this very question may have finished signing in: then the game starts over and finds the account
    var finished = function () { if (framed) { root.setAttribute('aria-busy', 'true'); tell('again'); } else location.replace(here); };
    var timer = setInterval(function () {
      if (document.hidden || typed() || root.getAttribute('aria-busy') === 'true') return;
      if ((asked += 1) > 200) { clearInterval(timer); return; }
      fetch(here, { credentials: 'same-origin', redirect: 'follow', cache: 'no-store' }).then(function (answer) { return answer.ok ? answer.text() : null; }, function () {
        // it leads away from the account server, or there is no connection
        return fetch(here, { credentials: 'same-origin', redirect: 'manual', cache: 'no-store' }).then(function () { clearInterval(timer); finished(); return null; });
      }).then(function (text) {
        if (text === null || text.indexOf(same) >= 0 || typed()) return;
        clearInterval(timer);
        // the letter was opened in another tab of this browser and signing in goes on there; the account server's own
        // script on this page notices when that is done
        if (page === 'verify-email' && text.indexOf('data-page-id="login-login-page-expired"') >= 0) {
          var told = one('#kc-content .instruction'), foot = one('.kit-foot');
          if (told) told.textContent = 'Thank you! Go on in the tab with the letter. We follow here by ourselves.';
          if (foot) foot.hidden = true;
        } else if (page === 'verify-email' && text.indexOf('data-page-id="login-login"') >= 0) {
          // opened on another device: the account server goes on there, and here the player signs in afterwards
          var address = one('#kc-content .instruction b');
          try { sessionStorage.setItem(CONFIRMED, address ? address.textContent : ''); } catch { /* then without the name */ }
          if (framed) finished(); else location.replace(here);
        } else if (page === 'verify-email') location.replace(here); else finished();
      }).catch(function () { /* asked again */ });
    }, 4000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready); else ready();
})();
