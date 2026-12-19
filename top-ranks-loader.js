/* top-ranks-loader.js
 * Adds "Top Ranks Studio" to the portal for examiners and developers.
 * New file: it does not replace anything in index.html / features.js.
 *
 * Install:
 *   1. Put top-ranks-generator.html (+ the assets/ folder) next to index.html
 *   2. Add before </body> in index.html, AFTER features.js:
 *        <script src="top-ranks-loader.js"></script>
 *
 * Optional config (put BEFORE the script tag above):
 *   <script>
 *     window.TOP_RANKS_CONFIG = {
 *       getRole: () => window.currentUser && window.currentUser.role,  // how your site stores the role
 *       roles: ['examiner', 'developer']
 *     };
 *   </script>
 *
 * Open it from your own tab/button:  TopRanksStudio.open();
 * Open it pre-filled from site data:  TopRanksStudio.open({ batch:'2028', paper:'05',
 *     ranks:[{ name:'...', school:'...', marks:'64.75' }, ...] });
 */
(function () {
  'use strict';

  var CFG = Object.assign({
    studioUrl: 'top-ranks-generator.html',
    roles: ['examiner', 'developer'],
    getRole: null,
    buttonLabel: 'Top Ranks Studio',
    floatingButton: true
  }, window.TOP_RANKS_CONFIG || {});

  // ---- role check (UI convenience only; there is nothing secret in the studio) ----
  function detectRole() {
    if (typeof CFG.getRole === 'function') {
      try { var r = CFG.getRole(); if (r) return String(r); } catch (e) {}
    }
    var body = document.body;
    var c = [
      window.currentRole, window.userRole, window.currentUserRole,
      window.currentUser && window.currentUser.role,
      window.user && window.user.role,
      window.appUser && window.appUser.role,
      body && body.dataset && body.dataset.role
    ];
    for (var i = 0; i < c.length; i++) if (typeof c[i] === 'string' && c[i]) return c[i];
    return '';
  }
  function isAllowed() {
    var role = detectRole().toLowerCase().trim();
    return CFG.roles.some(function (x) { return x.toLowerCase() === role; });
  }

  // ---- modal ----
  var modal = null, pendingData = null, onMsg = null, onKey = null;

  function close() {
    if (!modal) return;
    window.removeEventListener('message', onMsg);
    document.removeEventListener('keydown', onKey);
    modal.remove();
    modal = null;
    document.documentElement.style.overflow = '';
  }

  function open(data) {
    if (!isAllowed()) return;
    if (modal) close();
    pendingData = data || null;

    modal = document.createElement('div');
    modal.id = 'topRanksModal';
    modal.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(10,10,15,.72);display:flex;flex-direction:column;';

    var bar = document.createElement('div');
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:8px 14px;background:#fff;border-bottom:1px solid #e5e7eb;font:600 13px system-ui,sans-serif;color:#111827;';
    bar.innerHTML = '<span>Top Ranks Studio</span>';
    var x = document.createElement('button');
    x.type = 'button';
    x.textContent = 'Close ✕';
    x.style.cssText = 'border:1px solid #d1d5db;background:#fff;border-radius:8px;padding:6px 12px;font:600 12px system-ui,sans-serif;cursor:pointer;';
    x.onclick = close;
    bar.appendChild(x);

    var frame = document.createElement('iframe');
    frame.title = 'Top Ranks Studio';
    frame.style.cssText = 'flex:1;width:100%;border:0;background:#f3f4f6;';

    onMsg = function (e) {
      if (e.source !== frame.contentWindow) return;
      if (e.data && e.data.type === 'topranks:ready' && pendingData) {
        frame.contentWindow.postMessage({ type: 'topranks:load', data: pendingData }, location.origin);
      }
    };
    onKey = function (e) { if (e.key === 'Escape') close(); };
    window.addEventListener('message', onMsg);
    document.addEventListener('keydown', onKey);

    modal.appendChild(bar);
    modal.appendChild(frame);
    document.body.appendChild(modal);
    document.documentElement.style.overflow = 'hidden';
    frame.src = CFG.studioUrl + (CFG.studioUrl.indexOf('?') > -1 ? '&' : '?') + 'embed=1&role=' + encodeURIComponent(detectRole().toLowerCase());
  }

  // ---- floating button (shown only for allowed roles; follows login/logout) ----
  var fab = null;
  function syncButton() {
    if (!CFG.floatingButton || !document.body) return;
    var ok = isAllowed();
    if (ok && !fab) {
      fab = document.createElement('button');
      fab.type = 'button';
      fab.id = 'topRanksFab';
      fab.textContent = CFG.buttonLabel;
      fab.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9998;border:0;border-radius:999px;padding:11px 18px;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;background:linear-gradient(135deg,#ff00d2,#8c00b8);box-shadow:0 6px 18px rgba(255,0,210,.35);';
      fab.onclick = function () { open(); };
      document.body.appendChild(fab);
    } else if (!ok && fab) {
      fab.remove(); fab = null;
      if (modal) close();
    }
  }
  setInterval(syncButton, 1500);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', syncButton);
  else syncButton();

  window.TopRanksStudio = { open: open, close: close, isAllowed: isAllowed, detectRole: detectRole };
})();
