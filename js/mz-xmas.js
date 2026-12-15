/* ============================================================
   js/mz-xmas.js – Christmas decor switch for the dish pages (dishes/<slug>/)
   ------------------------------------------------------------
   The six main pages switch the Christmas decor on through applySeasonalDecor()
   in matzourana_tools.js. Dish pages do not load that file, so this small script
   does the same job for them: it adds the class mz-xmas to <body> while the
   Christmas season is on.

   SINGLE SWITCH: MZ_XMAS in this file.
     MZ_XMAS.enabled = false  → decor off on the dish pages
     MZ_XMAS.from / to        → 'MM-DD' dates, Athens calendar, may wrap over New Year
   Keep these in step with theme_xmas in matzourana_messages.js (the switch for the
   six main pages and the header xmas videos).
   Preview any date: dishes/<slug>/?testDate=2026-12-25
   Loaded (defer) by every dish page; never loaded by admin/.
   ============================================================ */
(function () {
  'use strict';

  var MZ_XMAS = { enabled: true, from: '12-15', to: '01-06' };

  /*-------------------
  Purpose: Today's calendar day in Athens time, as month and day numbers.
           ?testDate=YYYY-MM-DD on the URL replaces today (preview only).
  On Input: none.
  On Output: Object { m: Number 1-12, d: Number 1-31 }.
  ---------------------*/
  function athensMonthDay() {
    var t = /[?&]testDate=(\d{4})-(\d{2})-(\d{2})(?:&|$)/.exec(location.search);
    if (t) return { m: +t[2], d: +t[3] };
    try {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', month: 'numeric', day: 'numeric' }).formatToParts(new Date());
      var out = {};
      parts.forEach(function (p) { if (p.type === 'month') out.m = +p.value; if (p.type === 'day') out.d = +p.value; });
      return out;
    } catch (e) {
      var now = new Date();
      return { m: now.getMonth() + 1, d: now.getDate() };
    }
  }

  /*-------------------
  Purpose: Say whether a month/day lies inside the Christmas decor dates.
  On Input: today - { m, d }; from, to - 'MM-DD' strings (from may be after to, e.g. 12-15 → 01-06).
  On Output: Boolean.
  ---------------------*/
  function inSeason(today, from, to) {
    var x = today.m * 100 + today.d;
    var a = +from.slice(0, 2) * 100 + +from.slice(3, 5);
    var b = +to.slice(0, 2) * 100 + +to.slice(3, 5);
    return a <= b ? (x >= a && x <= b) : (x >= a || x <= b);
  }

  /*-------------------
  Purpose: Add the class mz-xmas to <body> of a dish page while the Christmas decor is on,
           and add the Christmas wish under the dish page header, in the same style as the
           seasonal header message of the six main pages: the small pencil-sketch tree
           (Logos/xmas/xmas-tree-tiers-art.webp) and «Η Matzourana σας εύχεται καλή
           χριστουγεννιάτικη περίοδο.» in Mynerve, with the English wish below.
           (15/12/2026: replaces the earlier «Καλά Χριστούγεννα · Merry Christmas» line.)
  On Input: none. Reads MZ_XMAS.
  On Output: none.
  Side effects: toggles body.mz-xmas; inserts one <p class="mz-xmas-greeting"> after <header>
           (hidden by CSS unless body.mz-xmas is set). Does nothing when there is no <body>.
  ---------------------*/
  function applyDishXmasDecor() {
    if (!document.body) return;
    var on = MZ_XMAS.enabled && inSeason(athensMonthDay(), MZ_XMAS.from, MZ_XMAS.to);
    document.body.classList.toggle('mz-xmas', on);
    var header = document.querySelector('body > header');
    if (!on || !header || document.querySelector('.mz-xmas-greeting')) return;
    var p = document.createElement('p');
    p.className = 'mz-xmas-greeting';
    p.innerHTML = '<span lang="el">Η Matzourana σας εύχεται καλή χριστουγεννιάτικη περίοδο.</span>' +
      '<span class="en" lang="en">Matzourana wishes you a happy Christmas season.</span>';
    header.parentNode.insertBefore(p, header.nextSibling);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', applyDishXmasDecor);
  else applyDishXmasDecor();
})();
