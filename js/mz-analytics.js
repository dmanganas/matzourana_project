/* ============================================================
   js/mz-analytics.js – anonymous visitor statistics of matzourana.gr (MMB-56)
   ------------------------------------------------------------
   Loaded (defer) by the six public pages and by every dish page (dishes/<slug>/).
   Never loaded by admin/.
   What it records, per visit (one tab = one visit):
     page         a page view            (p = home | menu | gallery | reviews | about | contact | dish/<slug>)
     tel          tap on a tel: link     (x = where on the page, e.g. footer, contact)
     efood / wolt tap on an efood / Wolt link or logo
     instagram    tap on an Instagram link
     video_play   a video the visitor started (lightbox of the menu, reviews thumbnails)
     video_time   seconds a video was actually playing (n), per video (x = file name)
     youtube      tap on a YouTube Short / video link (x = video id; watching happens on YouTube,
                  so only the tap is known)
   Plus once per visit: where the visitor came from (google / instagram / facebook /
   direct / other) and the device type (mobile / tablet / desktop).
   Privacy: no cookies, no IP address, no user agent, no personal data are stored.
   The visit id is random and lives only in sessionStorage (gone when the tab closes).
   Nothing is sent from local previews, from bots, when Do-Not-Track / Global Privacy
   Control is on, or from a browser excluded on admin/stats.html (localStorage mz_analytics_off).
   Writes: Firebase Realtime Database REST (no SDK), create-only nodes
     matzourana_analytics/s/<Athens day>/<visit id>/m           (visit info, once)
     matzourana_analytics/s/<Athens day>/<visit id>/e/k<NNNN>   (events)
   batched in a few PATCH requests per page; every error is ignored silently.
   ============================================================ */
(function () {
  'use strict';

  var DB_URL = 'https://matzouranaeatery-ratings-default-rtdb.europe-west1.firebasedatabase.app';
  var ROOT = 'matzourana_analytics/s';
  var MAX_EVENTS = 200;          // per visit; protects the database from runaway pages
  var FLUSH_DELAY = 4000;        // ms; events of the same moment travel together
  var STORE = 'mz_an';           // sessionStorage key of the visit state

  /*-------------------
  Purpose: Tell whether this page runs on the real website (www.matzourana.gr).
  On Input: none (reads location.hostname).
  On Output: Boolean - false on local previews (127.0.0.1, localhost, file://).
  ---------------------*/
  function isLiveSite() {
    return /(^|\.)matzourana\.gr$/.test(location.hostname);
  }

  /*-------------------
  Purpose: Database endpoint for this page: production on the live site; on a local preview
           only a test endpoint set in localStorage 'mz_analytics_test'
           (JSON { db: 'http://127.0.0.1:9000', ns: '<namespace>' }, e.g. the Firebase emulator).
  On Input: none.
  On Output: { base: String, query: String, test: Boolean } or null (send nothing).
  ---------------------*/
  function endpoint() {
    if (isLiveSite()) return { base: DB_URL, query: '', test: false };
    try {
      var t = JSON.parse(localStorage.getItem('mz_analytics_test') || 'null');
      if (t && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(t.db)) {
        return { base: t.db, query: t.ns ? '?ns=' + encodeURIComponent(t.ns) : '', test: true };
      }
    } catch (e) {}
    return null;
  }

  /*-------------------
  Purpose: Decide whether this visit may be recorded at all.
  On Input: ep - endpoint() result.
  On Output: Boolean - false for bots, Do-Not-Track / Global Privacy Control, excluded
             browsers (localStorage mz_analytics_off = '1') or when there is no endpoint.
             The bot check is skipped only for the local test endpoint (headless tests).
  ---------------------*/
  function mayTrack(ep) {
    if (!ep || !window.fetch) return false;
    try { if (localStorage.getItem('mz_analytics_off') === '1') return false; } catch (e) {}
    if (navigator.doNotTrack === '1' || window.doNotTrack === '1' || navigator.globalPrivacyControl === true) return false;
    if (ep.test) return true;
    var bot = navigator.webdriver || /bot|crawl|spider|slurp|lighthouse|headless|preview|facebookexternalhit|bingpreview|pagespeed|gtmetrix|pingdom/i.test(navigator.userAgent);
    return !bot;
  }

  /*-------------------
  Purpose: Today's calendar day in Athens (the restaurant's day), like the dish view counter.
  On Input: none.
  On Output: String 'YYYY-MM-DD'.
  ---------------------*/
  function athensDay() {
    return new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Athens' });
  }

  /*-------------------
  Purpose: A random visit id (no link to the person or the device).
  On Input: none.
  On Output: String of 12 characters [a-z0-9].
  ---------------------*/
  function randomId() {
    var abc = 'abcdefghijklmnopqrstuvwxyz0123456789', out = '', bytes = new Uint8Array(12);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < 12; i++) bytes[i] = Math.floor(Math.random() * 256);
    for (var j = 0; j < 12; j++) out += abc[bytes[j] % 36];
    return out;
  }

  /*-------------------
  Purpose: Where the visitor came from, decided on the first page of the visit.
  On Input: none (reads document.referrer, utm_source and the in-app browser name).
  On Output: 'google' | 'instagram' | 'facebook' | 'direct' | 'internal' | 'other'.
  ---------------------*/
  function referrerSource() {
    var utm = '';
    try { utm = (new URLSearchParams(location.search).get('utm_source') || '').toLowerCase(); } catch (e) {}
    var ua = navigator.userAgent || '';
    var host = '';
    try { host = document.referrer ? new URL(document.referrer).hostname.toLowerCase() : ''; } catch (e) {}
    var probe = utm + ' ' + host;
    if (/instagram/.test(probe) || /Instagram/.test(ua)) return 'instagram';
    if (/facebook|(^|\.)fb\.|messenger/.test(probe) || /FBAN|FBAV/.test(ua)) return 'facebook';
    if (/google\./.test(probe) || /(^| )google( |$)/.test(utm)) return 'google';
    if (host && host === location.hostname) return 'internal';
    if (!host && !utm) return 'direct';
    return 'other';
  }

  /*-------------------
  Purpose: Device type from the screen and the browser (no fingerprinting, nothing stored
           except the type).
  On Input: none.
  On Output: 'mobile' | 'tablet' | 'desktop'.
  ---------------------*/
  function deviceType() {
    var ua = navigator.userAgent || '';
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua)) ||
        (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'tablet';
    if ((navigator.userAgentData && navigator.userAgentData.mobile) || /Mobi|iPhone|iPod|Android/i.test(ua)) return 'mobile';
    return 'desktop';
  }

  /*-------------------
  Purpose: Short id of the current page for the statistics.
  On Input: none (reads location.pathname and <body data-page>).
  On Output: String, e.g. 'home', 'menu', 'dish/feta' (only [a-z0-9/_.-], max 80 chars).
  ---------------------*/
  function pageId() {
    var m = location.pathname.match(/\/dishes\/([a-z0-9-]+)\/?(index\.html)?$/);
    var id = m ? 'dish/' + m[1] : ((document.body && document.body.getAttribute('data-page')) ||
      location.pathname.replace(/^\/+|\.html$/g, '') || 'home');
    return clean(id, 80) || 'other';
  }

  /*-------------------
  Purpose: Keep only safe characters of a label (the database rules accept nothing else).
  On Input: s - any value; max - Number, maximum length; keepCase - Boolean, keep capitals
            (YouTube ids are case-sensitive).
  On Output: String of [a-z0-9/_.+-] (plus A-Z with keepCase), at most max characters ('' if none).
  ---------------------*/
  function clean(s, max, keepCase) {
    var t = String(s == null ? '' : s);
    if (!keepCase) t = t.toLowerCase();
    return t.replace(/[^a-zA-Z0-9/_.+-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max);
  }

  /*-------------------
  Purpose: Load (or start) the state of this visit from sessionStorage.
  On Input: none.
  On Output: Object { sid, day, seq, meta } - meta true once the visit info was sent.
  ---------------------*/
  function loadVisit() {
    var v = null;
    try { v = JSON.parse(sessionStorage.getItem(STORE) || 'null'); } catch (e) {}
    if (!v || !/^[a-z0-9]{12}$/.test(v.sid || '')) v = { sid: randomId(), day: athensDay(), seq: 0, meta: false };
    return v;
  }

  /*-------------------
  Purpose: Save the visit state (best effort; private mode may refuse).
  On Input: v - visit state Object.
  On Output: none.
  ---------------------*/
  function saveVisit(v) {
    try { sessionStorage.setItem(STORE, JSON.stringify(v)); } catch (e) {}
  }

  var ep = endpoint();
  if (!mayTrack(ep)) return;

  var visit = loadVisit();
  var isNewVisit = !visit.meta;
  var page = pageId();
  var queue = [];
  var timer = null;
  var log = window.__mzAnalyticsLog = [];   // what this page sent (for tests / curiosity)

  /*-------------------
  Purpose: Queue one event; it is sent with the next batch.
  On Input: type - event type (see header); extra - optional { x: String, c: String, n: Number };
            now - Boolean, send right away (the visitor is about to leave the page).
  On Output: none.
  ---------------------*/
  function track(type, extra, now) {
    if (visit.seq >= MAX_EVENTS) return;
    visit.seq += 1;
    var ev = { t: type, p: page };
    if (extra && extra.x) ev.x = clean(extra.x, 80, type === 'youtube');
    if (extra && extra.c) ev.c = clean(extra.c, 20);
    if (extra && typeof extra.n === 'number' && isFinite(extra.n)) ev.n = Math.max(0, Math.min(86400, Math.round(extra.n)));
    queue.push({ key: 'k' + ('000' + visit.seq).slice(-4), ev: ev });
    saveVisit(visit);
    if (now) flush(); else if (!timer) timer = setTimeout(flush, FLUSH_DELAY);
  }

  /*-------------------
  Purpose: Send the queued events (and, once per visit, the visit info) in ONE PATCH request.
  On Input: none.
  On Output: none. Side effects: empties the queue; keepalive lets the request finish while
             the page unloads; any network or rules error is ignored.
  ---------------------*/
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (!queue.length) return;
    var body = {}, ts = { '.sv': 'timestamp' };
    if (!visit.meta) {
      body.m = { ref: referrerSource(), dev: deviceType(), land: page, ts: ts };
      visit.meta = true;
      saveVisit(visit);
    }
    queue.forEach(function (q) {
      var ev = {}; for (var k in q.ev) ev[k] = q.ev[k];
      ev.ts = ts;
      body['e/' + q.key] = ev;
    });
    queue = [];
    log.push(body);
    var url = ep.base + '/' + ROOT + '/' + visit.day + '/' + visit.sid + '.json' + ep.query;
    try {
      fetch(url, { method: 'PATCH', body: JSON.stringify(body), keepalive: true,
                   headers: { 'Content-Type': 'text/plain' }, credentials: 'omit', referrerPolicy: 'no-referrer' })
        .catch(function () {});
    } catch (e) {}
  }

  /*-------------------
  Purpose: Name the place of a clicked link on the page (header, footer or nearest section id).
  On Input: el - Element.
  On Output: String label, e.g. 'footer', 'call-btn', 'contact', 'body'.
  ---------------------*/
  function placeOf(el) {
    if (el.closest('footer')) return 'footer';
    if (el.closest('header')) return 'header';
    if (el.classList.contains('call-btn')) return 'call-btn';
    var box = el.closest('[id]');
    return box ? box.id : 'body';
  }

  /*-------------------
  Purpose: Record taps on phone, efood, Wolt, Instagram and YouTube links anywhere on the page
           (also links added later by scripts), before the browser leaves the page.
  On Input: e - click Event (document, capture phase).
  On Output: none.
  ---------------------*/
  function onClick(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a) {
      var href = a.getAttribute('href') || '';
      var type = /^tel:/i.test(href) ? 'tel'
        : /e-food\.gr|efood\.gr/i.test(href) ? 'efood'
        : /wolt\.com/i.test(href) ? 'wolt'
        : /instagram\.com/i.test(href) ? 'instagram'
        : /youtube\.com\/shorts\/|youtu\.be\/|youtube\.com\/watch/i.test(href) ? 'youtube' : null;
      if (type === 'youtube') track(type, { x: youtubeId(href) || 'youtube' }, true);
      else if (type) track(type, { x: placeOf(a) }, true);
      return;
    }
    var thumb = e.target && e.target.closest ? e.target.closest('.rv-thumb[data-video]') : null;
    if (thumb) { reviewsPicked = true; track('video_play', { x: fileName(thumb.getAttribute('data-video')), c: 'reviews' }); }
  }

  /*-------------------
  Purpose: The video id of a YouTube link.
  On Input: href - String, e.g. 'https://youtube.com/shorts/PF2YfVqf5cI' or 'https://youtu.be/czBhNw-r-vU?si=…'.
  On Output: String id ([A-Za-z0-9_-]) or ''.
  ---------------------*/
  function youtubeId(href) {
    var m = String(href).match(/(?:shorts\/|youtu\.be\/|[?&]v=)([A-Za-z0-9_-]{6,20})/);
    return m ? m[1] : '';
  }

  // ----- videos -----
  var reviewsPicked = false;       // the visitor chose a reviews video (thumbnail click)
  var watchers = [];               // { video, src, ctx, secs, last }

  /*-------------------
  Purpose: File name of a video address (what the statistics show).
  On Input: src - String URL or path.
  On Output: String, e.g. 'dish-video-7.mp4'.
  ---------------------*/
  function fileName(src) {
    return String(src || '').split('?')[0].split('/').pop();
  }

  /*-------------------
  Purpose: Which of the site's videos this is; decorative autoplay loops (logo, menu preview
           cards) are not counted.
  On Input: v - HTMLVideoElement.
  On Output: 'lightbox' | 'reviews' | 'reviews-auto' | null.
  ---------------------*/
  function videoContext(v) {
    if (v.closest('#zoom-lightbox')) return 'lightbox';
    if (v.id === 'rv-player') return reviewsPicked ? 'reviews' : 'reviews-auto';
    return null;
  }

  /*-------------------
  Purpose: Send the seconds watched of one video (when it pauses, ends, changes or the page
           is left), only when at least 1 second was played.
  On Input: w - watcher { src, ctx, secs }; now - Boolean, send at once.
  On Output: none. Side effects: resets w.secs.
  ---------------------*/
  function flushWatch(w, now) {
    if (w.secs >= 1) track('video_time', { x: fileName(w.src), c: w.ctx, n: w.secs }, now);
    w.secs = 0;
  }

  /*-------------------
  Purpose: Start following a video that the visitor plays: count a lightbox play, add up
           the seconds while it plays (timeupdate), and report them on pause / end / source change.
           Listeners sit on the element itself, so a closed (removed) lightbox still reports.
  On Input: e - 'play' Event (document, capture phase).
  On Output: none.
  ---------------------*/
  function onPlay(e) {
    var v = e.target;
    if (!v || v.tagName !== 'VIDEO') return;
    var ctx = videoContext(v);
    if (!ctx) return;
    var src = v.currentSrc || v.src;
    var w = null;
    for (var i = 0; i < watchers.length; i++) if (watchers[i].video === v) w = watchers[i];
    if (!w) {
      w = { video: v, src: src, ctx: ctx, secs: 0, last: v.currentTime };
      watchers.push(w);
      v.addEventListener('timeupdate', function () {
        var d = v.currentTime - w.last;
        if (d > 0 && d < 2 && !v.paused) w.secs += d;
        w.last = v.currentTime;
      });
      ['pause', 'ended', 'emptied'].forEach(function (name) {
        v.addEventListener(name, function () { flushWatch(w, false); });
      });
    } else if (w.src !== src) {
      flushWatch(w, false);
    }
    var newVideo = !w.played || w.src !== src;   // a resume after pause is not a new play
    if (ctx === 'lightbox' && newVideo) track('video_play', { x: fileName(src), c: ctx });
    w.played = true;
    w.src = src; w.ctx = ctx; w.last = v.currentTime;
  }

  /*-------------------
  Purpose: The page is being hidden or left: report watched seconds and send the queue now.
  On Input: none.
  On Output: none.
  ---------------------*/
  function onLeave() {
    watchers.forEach(function (w) { flushWatch(w, false); });
    flush();
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('play', onPlay, true);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') onLeave(); });
  window.addEventListener('pagehide', onLeave);

  track('page', isNewVisit ? { c: 'land' } : null);
})();
