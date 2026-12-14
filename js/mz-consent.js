/* ============================================================
   js/mz-consent.js – cookie consent banner (MMB-57)
   ------------------------------------------------------------
   Loaded SYNCHRONOUSLY in <head> before the Google tag snippet, so the Consent Mode v2
   defaults (everything denied) are in the dataLayer before gtag.js could load.
   Google Analytics (gtag.js) loads only after «Αποδοχή». The choice is kept in
   localStorage ('mz_cookie_consent' = 'accepted' | 'rejected') for 6 months; after that
   the banner asks again. Our own anonymous statistics (js/mz-analytics.js) do not use
   cookies and do not depend on this choice.
   ============================================================ */
(function () {
  'use strict';

  var KEY = 'mz_cookie_consent';
  var MAX_AGE_DAYS = 182;
  var GA_ID = 'G-HYZYNG1DM0';
  var POLICY_URL = (location.pathname.indexOf('/dishes/') >= 0 ? '../../' : '') + 'matzourana_contact.html#politiki-cookies';

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };

  // Consent Mode v2 defaults: nothing is stored or sent for analytics/ads before a choice.
  window.gtag('consent', 'default', {
    ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied',
    analytics_storage: 'denied', functionality_storage: 'denied', personalization_storage: 'denied',
    security_storage: 'granted', wait_for_update: 500
  });

  /*-------------------
  Purpose: Read the saved cookie choice, if it is still valid.
  On Input: none (localStorage).
  On Output: 'accepted' | 'rejected' | null (no choice, or older than MAX_AGE_DAYS).
  ---------------------*/
  function readChoice() {
    try {
      var v = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!v || (v.choice !== 'accepted' && v.choice !== 'rejected')) return null;
      if (Date.now() - Number(v.ts || 0) > MAX_AGE_DAYS * 86400000) return null;
      return v.choice;
    } catch (e) { return null; }
  }

  /*-------------------
  Purpose: Save the cookie choice with the time it was made.
  On Input: choice - 'accepted' | 'rejected'.
  On Output: none.
  ---------------------*/
  function saveChoice(choice) {
    try { localStorage.setItem(KEY, JSON.stringify({ choice: choice, ts: Date.now() })); } catch (e) {}
  }

  /*-------------------
  Purpose: Load Google Analytics once and send the page view (only after «Αποδοχή»).
  On Input: none.
  On Output: none. Side effects: consent update analytics_storage = granted; appends the
             async gtag.js <script> once; queues 'js' and 'config'.
  ---------------------*/
  function loadGoogleAnalytics() {
    if (window.__gtagLoaded) return;
    window.__gtagLoaded = true;
    window.gtag('consent', 'update', { analytics_storage: 'granted' });
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(s);
  }

  /*-------------------
  Purpose: Delete the Google Analytics cookies (_ga, _ga_<id>, _gid) after a rejection.
  On Input: none.
  On Output: none. Side effects: expires those cookies for this host and its parent domains.
  ---------------------*/
  function deleteAnalyticsCookies() {
    var host = location.hostname, parts = host.split('.'), domains = [''];
    for (var i = 0; i < parts.length - 1; i++) domains.push('; domain=.' + parts.slice(i).join('.'));
    document.cookie.split(';').forEach(function (c) {
      var name = c.split('=')[0].trim();
      if (!/^_ga|^_gid$|^_gat/.test(name)) return;
      domains.forEach(function (d) { document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/' + d; });
    });
  }

  var banner = null;

  /*-------------------
  Purpose: Build the banner once (text, buttons of equal style, policy link).
  On Input: none.
  On Output: HTMLElement - the banner (hidden until showBanner()).
  ---------------------*/
  function buildBanner() {
    if (banner) return banner;
    banner = document.createElement('div');
    banner.id = 'mz-cookie-banner';
    banner.setAttribute('role', 'dialog');
    banner.setAttribute('aria-modal', 'false');
    banner.setAttribute('aria-labelledby', 'mz-cookie-title');
    banner.innerHTML =
      '<div class="mz-cookie-box">' +
        '<div class="mz-cookie-text">' +
          '<p id="mz-cookie-title" class="mz-cookie-el">Χρησιμοποιούμε cookies του Google Analytics για να καταλαβαίνουμε πώς χρησιμοποιείται η σελίδα. Μπορείτε να τα αποδεχτείτε ή να τα απορρίψετε. <a href="' + POLICY_URL + '" class="mz-cookie-policy">Πολιτική cookies</a></p>' +
          '<p class="mz-cookie-en" lang="en">We use Google Analytics cookies to understand how this site is used. You can accept or reject them. <a href="' + POLICY_URL + '" class="mz-cookie-policy">Cookie policy</a></p>' +
        '</div>' +
        '<div class="mz-cookie-actions">' +
          '<button type="button" class="mz-cookie-btn" data-choice="rejected">Απόρριψη <span lang="en">/ Reject</span></button>' +
          '<button type="button" class="mz-cookie-btn" data-choice="accepted">Αποδοχή <span lang="en">/ Accept</span></button>' +
        '</div>' +
      '</div>';
    banner.addEventListener('click', function (e) {
      var b = e.target.closest('button[data-choice]');
      if (b) choose(b.getAttribute('data-choice'));
    });
    document.body.appendChild(banner);
    return banner;
  }

  /*-------------------
  Purpose: Show the banner (first visit, or «Ρυθμίσεις cookies» in the footer).
  On Input: focus - Boolean, move keyboard focus to the first button.
  On Output: none.
  ---------------------*/
  function showBanner(focus) {
    var b = buildBanner();
    b.classList.add('is-open');
    if (focus) b.querySelector('button[data-choice]').focus();
  }

  /*-------------------
  Purpose: Hide the banner.
  On Input: none.
  On Output: none.
  ---------------------*/
  function hideBanner() {
    if (banner) banner.classList.remove('is-open');
  }

  /*-------------------
  Purpose: Apply a choice: save it, load Google Analytics on accept, stop it and delete its
           cookies on reject, then hide the banner.
  On Input: choice - 'accepted' | 'rejected'.
  On Output: none. Side effects: reloads the page when Google Analytics was already running
             and the visitor now rejects it.
  ---------------------*/
  function choose(choice) {
    saveChoice(choice);
    hideBanner();
    if (choice === 'accepted') { loadGoogleAnalytics(); return; }
    window.gtag('consent', 'update', { analytics_storage: 'denied' });
    deleteAnalyticsCookies();
    if (window.__gtagLoaded) location.reload();
  }

  /*-------------------
  Purpose: Footer links «Ρυθμίσεις cookies» / «Cookie settings» reopen the banner.
  On Input: e - click Event.
  On Output: none.
  ---------------------*/
  function onSettingsClick(e) {
    var a = e.target.closest && e.target.closest('[data-cookie-settings]');
    if (!a) return;
    e.preventDefault();
    showBanner(true);
  }

  /*-------------------
  Purpose: Start: apply a saved choice, or show the banner when none is saved.
  On Input: none.
  On Output: none.
  ---------------------*/
  function init() {
    document.addEventListener('click', onSettingsClick);
    var choice = readChoice();
    if (choice === 'accepted') { loadGoogleAnalytics(); return; }
    if (choice === null) showBanner(false);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
