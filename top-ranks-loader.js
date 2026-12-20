/* top-ranks-loader.js  (v2)
 * Adds a "Top Ranks" TAB to the Examiner dashboard and the Developer dashboard.
 * The tab's page has a button that opens Top Ranks Studio (top-ranks-generator.html).
 *
 * Needs NO edits to index.html except the one script tag you already added
 * at the bottom:  <script src="top-ranks-loader.js"></script>
 *
 * Optional config (before the script tag):
 *   window.TOP_RANKS_CONFIG = { studioUrl: 'top-ranks-generator.html', floatingButton: false };
 */
(function () {
  'use strict';

  var CFG = Object.assign({
    studioUrl: 'top-ranks-generator.html',
    roles: ['examiner', 'developer'],
    getRole: null,
    floatingButton: false          // the tabs replace the old floating button
  }, window.TOP_RANKS_CONFIG || {});

  var TAB_ID = 'toprank';

  /* ------------------------------------------------------------------ role */
  // The site exposes window.CA = { role, profile, state, ... }.
  // role: 'student' | 'teacher' | 'examiner' | 'approver'.  Developer = teacher with profile.isAdmin.
  function detectRole() {
    if (typeof CFG.getRole === 'function') {
      try { var r = CFG.getRole(); if (r) return String(r).toLowerCase(); } catch (e) {}
    }
    var CA = window.CA;
    if (CA && CA.role) {
      var p = CA.profile || {};
      if (CA.role === 'teacher') return p.isAdmin ? 'developer' : 'teacher';
      if (CA.role === 'examiner') return p.verified === true ? 'examiner' : 'examiner-unverified';
      return String(CA.role).toLowerCase();
    }
    return '';
  }
  function isAllowed() {
    var r = detectRole();
    return CFG.roles.some(function (x) { return x.toLowerCase() === r; });
  }

  /* ------------------------------------------------------------ super admin */
  // Only the original developer (admins/<uid>.owner === true) gets the Ranking list layout,
  // the paper loader and background install. Other developers get the examiner version.
  var superCache = { uid: null, val: false };
  function curUid() {
    var CA = window.CA;
    return (CA && CA.user && CA.user.uid) || null;
  }
  function isSuper(ctx) {
    if (detectRole() !== 'developer') return false;
    var uid = curUid();
    if (!uid) return false;
    if (ctx && ctx.admins && ctx.admins[uid]) {
      superCache = { uid: uid, val: ctx.admins[uid].owner === true };
    }
    return superCache.uid === uid && superCache.val;
  }
  var superLoading = null;
  function loadSuper() {
    var CA = window.CA, uid = curUid();
    if (!CA || !CA.fs || !uid || detectRole() !== 'developer') return;
    if (superCache.uid === uid || superLoading === uid) return;
    superLoading = uid;
    try {
      CA.fs.getDoc(CA.fs.doc(CA.db, 'admins', uid)).then(function (d) {
        superCache = { uid: uid, val: !!(d.exists() && d.data().owner === true) };
      }).catch(function () {});
    } catch (e) {}
  }

  /* ----------------------------------------------------------------- modal */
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
    var studioRole = isSuper() ? 'superadmin' : detectRole();
    frame.src = CFG.studioUrl + (CFG.studioUrl.indexOf('?') > -1 ? '&' : '?') +
      'embed=1&role=' + encodeURIComponent(studioRole);
  }

  /* ----------------------------------------------------------- tab content */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function refreshIcons() { try { if (window.lucide && window.lucide.createIcons) window.lucide.createIcons(); } catch (e) {} }

  var GROUPS = [
    ['online', 'Online students only'],
    ['all', 'All centers (except Online)'],
    ['kurunegala', 'Kurunegala only'],
    ['kandy', 'Kandy only'],
    ['other', 'All except Kurunegala & Kandy'],
    ['every', 'Everyone (including Online)']
  ];

  // Build the ranks list from a paper (developer only: uses the dashboard data)
  function buildFromPaper(ctx, paperId, group, n, showAs) {
    var p = (ctx.papers || []).find(function (x) { return x.id === paperId; });
    if (!p) return null;
    var online = function (c) { return /online/i.test(String(c || '')); };
    var rows = Object.keys(p.scores || {}).map(function (nic) {
      var mt = (p.meta && p.meta[nic]) || {};
      var r = (ctx.rosterAll || []).find(function (x) { return x.nic === nic; }) || {};
      return { name: mt.n || r.fullName || nic, school: r.school || '', center: mt.c || r.center || '', m: Number(p.scores[nic]) };
    }).filter(function (r) { return !isNaN(r.m); });

    rows = rows.filter(function (r) {
      var c = r.center;
      if (group === 'every') return true;
      if (group === 'online') return online(c);
      if (online(c)) return false;
      if (group === 'kurunegala') return /kurunegala/i.test(c);
      if (group === 'kandy') return /kandy/i.test(c);
      if (group === 'other') return !/kurunegala/i.test(c) && !/kandy/i.test(c);
      return true;
    });
    rows.sort(function (a, b) { return b.m - a.m; });

    var data = {
      layout: 'list',
      ties: true,
      paperLabel: 'FULL PAPER',
      gradStart: '#00c21a',
      gradEnd: '#66ff00',
      ranks: rows.slice(0, n).map(function (r) {
        var shown = showAs === 'marks'
          ? String(Math.round(r.m * 100) / 100)
          : Math.round(r.m / (p.max || 100) * 100) + '%';
        // score keeps the exact mark so equal marks share a rank even when the shown % is rounded
        return { name: String(r.name).toUpperCase(), school: String(r.school || '').toUpperCase(), marks: shown, score: r.m };
      })
    };
    var CA = window.CA || {};
    var b = String((CA.state && CA.state.batch) || '').split(' ')[0];
    if (/^\d{4}$/.test(b)) data.batch = b;
    var num = /(\d+)/.exec(p.title || '');
    if (num) data.paper = String(num[1]).padStart(2, '0');
    data.location = {
      online: 'ONLINE', all: 'ALL CENTERS', kurunegala: 'KURUNEGALA',
      kandy: 'KANDY', other: 'OTHER CENTERS', every: 'ALL STUDENTS'
    }[group] || 'ALL CENTERS';
    return data;
  }

  function renderPanel(el, ctx) {
    if (!el) return;
    var dev = isSuper(ctx) && ctx && ctx.papers;
    var html = '<div class="card" id="trPanel"><h2><i data-lucide="image"></i> Top Ranks Studio</h2>' +
      '<p class="sub" style="margin:0 0 12px">Create the "Top Ranks" post image: pick the ranks, choose a colour theme and download a high-quality PNG.' +
      (dev ? '' : ' Tip: use <b>Paste from Excel</b> inside the studio to add many students at once.') + '</p>';

    if (dev) {
      var papers = ctx.papers;
      var CA = window.CA || {};
      var selId = (CA.state && CA.state.rankPaper) || (papers[0] && papers[0].id) || '';
      html += papers.length ?
        '<div class="row">' +
          '<div><label style="margin-top:0">Paper</label><select id="trP">' +
            papers.map(function (p) { return '<option value="' + esc(p.id) + '"' + (p.id === selId ? ' selected' : '') + '>' + esc(p.title) + ' (' + esc(p.date || 'no date') + ')</option>'; }).join('') +
          '</select></div>' +
          '<div><label style="margin-top:0">Students</label><select id="trG">' +
            GROUPS.map(function (g) { return '<option value="' + g[0] + '">' + esc(g[1]) + '</option>'; }).join('') +
          '</select></div>' +
          '<div style="max-width:110px"><label style="margin-top:0">Top how many</label><input id="trN" type="number" min="1" max="20" value="10"></div>' +
          '<div><label style="margin-top:0">Show as</label><select id="trS"><option value="pct">Percentage (77%)</option><option value="marks">Marks</option></select></div>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-primary" id="trLoad" style="width:auto;margin:0"><i data-lucide="wand-sparkles"></i> Load ranks from this paper &amp; open studio</button>' +
          '<button type="button" class="btn btn-ghost" id="trOpen" style="width:auto;margin:0">Open empty studio</button>' +
        '</div>' +
        '<p class="hint">Fills the banner, names, schools and percentages from the saved marks (equal marks share a rank) in the Ranking list style. You can still edit everything inside the studio, including the paper label ("FULL PAPER") and colours.</p>'
        : '<p class="sub">No papers in this batch yet.</p><div class="btn-row"><button type="button" class="btn btn-primary" id="trOpen" style="width:auto;margin:0">Open Top Ranks Studio</button></div>';
    } else {
      html += '<div class="btn-row" style="margin-top:0"><button type="button" class="btn btn-primary" id="trOpen" style="width:auto;margin:0"><i data-lucide="external-link"></i> Open Top Ranks Studio</button></div>';
    }
    html += '</div>';
    el.innerHTML = html;

    var o = el.querySelector('#trOpen');
    if (o) o.onclick = function () { open(); };
    var l = el.querySelector('#trLoad');
    if (l) l.onclick = function () {
      var n = Math.max(1, Math.min(20, parseInt(el.querySelector('#trN').value, 10) || 10));
      var data = buildFromPaper(ctx, el.querySelector('#trP').value, el.querySelector('#trG').value, n, el.querySelector('#trS').value);
      if (!data || !data.ranks.length) { alert('No marks found for that selection yet.'); return; }
      open(data);
    };
    refreshIcons();
  }

  /* --------------------------------------------------- DEVELOPER dashboard */
  // The developer dashboard builds its sidebar from window.CA.tabs, so we just register a tab
  // (only while the logged-in user is a developer).
  function syncDevTab() {
    var CA = window.CA;
    if (!CA || !Array.isArray(CA.tabs)) return;
    var i = CA.tabs.findIndex(function (t) { return t.id === TAB_ID; });
    var want = detectRole() === 'developer';
    if (want && i < 0) {
      CA.tabs.push({
        id: TAB_ID,
        label: '<i data-lucide="image"></i> Top Ranks',
        render: function (ctx) { renderPanel(ctx.el, ctx); }
      });
    } else if (!want && i >= 0) {
      CA.tabs.splice(i, 1);
    }
  }
  document.addEventListener('ca:view', function () { syncDevTab(); loadSuper(); });
  document.addEventListener('ca:teacher-view', function () { syncDevTab(); loadSuper(); });

  /* ---------------------------------------------------- EXAMINER dashboard */
  // The examiner sidebar is fixed in index.html, so we add one button to it after each render.
  function syncExaminerTab() {
    var CA = window.CA;
    if (!CA || detectRole() !== 'examiner') return;
    var group = document.querySelector('.sidebar .side-group');
    var body = document.getElementById('etabBody');
    if (!group || !body) return;                       // not on the examiner dashboard

    var btn = document.getElementById('trExamTab');
    if (!btn) {
      btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'trExamTab';
      btn.className = 'side-item';
      btn.title = 'Top Ranks';
      btn.innerHTML = '<i data-lucide="image"></i> Top Ranks';
      btn.onclick = function () {
        CA.state.etab = TAB_ID;
        document.querySelectorAll('.sidebar .side-item').forEach(function (b) { b.classList.toggle('active', b === btn); });
        killCharts();
        renderPanel(document.getElementById('etabBody'));
        window.scrollTo(0, 0);
      };
      group.appendChild(btn);
      refreshIcons();
    }

    // The dashboard re-rendered while this tab was selected: show our page again
    if (CA.state.etab === TAB_ID) {
      document.querySelectorAll('.sidebar .side-item').forEach(function (b) { b.classList.toggle('active', b === btn); });
      if (!document.getElementById('trPanel')) renderPanel(body);
    }
  }
  function killCharts() { /* examiner pages have no charts; kept for symmetry */ }

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(function () { pending = false; syncExaminerTab(); }, 30);
  }
  function startObserver() {
    var app = document.getElementById('app');
    if (!app) return;
    new MutationObserver(schedule).observe(app, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObserver);
  else startObserver();

  /* ----------------------------------------- optional floating button (off) */
  var fab = null;
  function syncFab() {
    if (!CFG.floatingButton || !document.body) return;
    var ok = isAllowed();
    if (ok && !fab) {
      fab = document.createElement('button');
      fab.type = 'button';
      fab.textContent = 'Top Ranks Studio';
      fab.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:9998;border:0;border-radius:999px;padding:11px 18px;color:#fff;font:700 13px system-ui,sans-serif;cursor:pointer;background:linear-gradient(135deg,#ff00d2,#8c00b8);box-shadow:0 6px 18px rgba(255,0,210,.35);';
      fab.onclick = function () { open(); };
      document.body.appendChild(fab);
    } else if (!ok && fab) { fab.remove(); fab = null; if (modal) close(); }
  }
  if (CFG.floatingButton) setInterval(syncFab, 1500);

  window.TopRanksStudio = { open: open, close: close, isAllowed: isAllowed, detectRole: detectRole };
})();
