/* loader-min.js — makes the liquid loader appear on every loading screen.
 *
 *  1. Page loads (first visit, login, opening a dashboard) keep the loader on screen
 *     for at least PAGE_MIN milliseconds, even if the page is ready sooner.
 *  2. Quick actions (saving a mark, marking attendance…) are NOT slowed down (ACTION_MIN = 0),
 *     otherwise scanning many students would feel very slow. Raise ACTION_MIN if you want those held too.
 *  3. The loader is shown from the very first moment the page opens.
 *  4. The small "Loading…" texts inside pages get a mini version of the loader.
 *  5. Safety net: the loader is always removed after MAX milliseconds.
 *
 * Install: put this file next to index.html and add  <script src="loader-min.js"></script>
 * right after the <div id="loading">…</div> line (before features.js and the module script).
 * Optional settings (before that script tag):
 *   <script>window.LOADER_CONFIG = { PAGE_MIN: 2500, ACTION_MIN: 0, MAX: 15000 };</script>
 * It does not change busy() or anything else in index.html.
 */
(function () {
  'use strict';
  var C = Object.assign({ PAGE_MIN: 600, ACTION_MIN: 0, MAX: 15000 }, window.LOADER_CONFIG || {});
  var el = document.getElementById('loading');
  if (!el) return;

  // full-screen content: a skeleton preview of the site, plus a small pill for quick actions
  var card = '<div class="sk-card"><b class="sk w40"></b><b class="sk w90"></b><b class="sk w70"></b></div>';
  el.innerHTML =
    '<div class="sk-page" aria-hidden="true">' +
      '<div class="sk-top"><b class="sk sk-dot"></b><b class="sk w40"></b><b class="sk sk-btn"></b></div>' +
      '<div class="sk-main"><b class="sk sk-hero"></b><div class="sk-grid">' + card + card + card + card + '</div></div>' +
    '</div>' +
    '<div class="sk-pill" role="status"><i></i>Please wait…</div>';
  function pageStyle(on) { el.classList.toggle('sk-full', on); }

  var shown = false;         // what we believe the "show" class currently is
  var start = 0;             // when the current loader session began
  var isPage = false;        // is the current session a page load?
  var pendingPage = false;   // a page navigation just happened, the next session is a page load
  var holdTimer = 0, maxTimer = 0, pendingTimer = 0;

  function setClass(on) {
    shown = on;                         // record first, so our own change is ignored by the observer
    el.classList.toggle('show', on);
  }
  function release() {
    clearTimeout(holdTimer); clearTimeout(maxTimer);
    isPage = false; pendingPage = false;
    pageStyle(false);
    setClass(false);
  }
  function armMax() {
    clearTimeout(maxTimer);
    maxTimer = setTimeout(release, C.MAX);
  }
  function begin(page) {
    start = Date.now();
    isPage = !!page;
    pageStyle(isPage);
    armMax();
  }

  // someone (busy(true) / busy(false)) changed the class
  var obs = new MutationObserver(function () {
    var on = el.classList.contains('show');
    if (on === shown) return;           // nothing new, or it was our own change
    if (on) {
      shown = true;
      begin(pendingPage);
      pendingPage = false;
    } else {
      var min = isPage ? C.PAGE_MIN : C.ACTION_MIN;
      var left = min - (Date.now() - start);
      if (left > 0) {                   // too early: put it back and release later
        setClass(true);
        clearTimeout(holdTimer);
        holdTimer = setTimeout(release, left);
      } else {
        release();
      }
    }
  });
  obs.observe(el, { attributes: true, attributeFilter: ['class'] });

  // a navigation / view render means this loader session is a "page load"
  function markPage() {
    if (shown) { isPage = true; pageStyle(true); return; }
    pendingPage = true;
    clearTimeout(pendingTimer);
    pendingTimer = setTimeout(function () { pendingPage = false; }, 800);
  }
  window.addEventListener('hashchange', markPage);
  document.addEventListener('ca:view', markPage);

  // 3) show from the very first moment (index.html's #loading starts hidden)
  begin(true);
  setClass(true);

  /* 4) mini loader for the small "Loading…" texts inside pages */
  var LOADING_RE = /^\s*loading\b[^]{0,40}$/i;
  var MINI = '<div class="liq mini"><div class="liq-fill"><i></i><i></i></div></div>';
  var scanTimer = 0;
  function scan() {
    scanTimer = 0;
    var app = document.getElementById('app');
    if (!app) return;
    app.querySelectorAll('p.sub').forEach(function (p) {
      if (p.dataset.liq) return;
      if (!LOADING_RE.test(p.textContent || '') || p.children.length) return;
      p.dataset.liq = '1';
      var text = p.textContent.trim();
      p.className = '';
      p.innerHTML = '<span class="liq-inline">' + MINI + '<span></span></span>';
      p.querySelector('.liq-inline span:last-child').textContent = text;
    });
  }
  function startScanner() {
    var app = document.getElementById('app');
    if (!app) return;
    new MutationObserver(function () { if (!scanTimer) scanTimer = setTimeout(scan, 30); })
      .observe(app, { childList: true, subtree: true });
    scan();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startScanner);
  else startScanner();
})();
