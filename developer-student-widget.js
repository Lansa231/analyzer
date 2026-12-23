/*
 * S.K. Wellala Biology Paper Class
 * Developer-only floating student finder.
 * Add this file beside the main HTML file and include:
 * <script src="developer-student-widget.js"></script>
 * immediately before </body> in the main HTML file.
 *
 * This add-on does not modify the dashboard's Firebase data or replace
 * existing dashboard functions. It reads the already-loaded roster from
 * window._tdCtx and uses the existing #/student/<key> route.
 */
(function () {
  'use strict';

  const ROOT_ID = 'sk-developer-student-widget';
  const STYLE_ID = 'sk-developer-student-widget-styles';
  let roster = [];
  let collapsed = window.matchMedia && window.matchMedia('(max-width: 1279px)').matches;

  const escapeHtml = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[ch]));

  function addStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      #${ROOT_ID} {
        position: fixed;
        z-index: 950;
        top: 112px;
        right: 18px;
        width: 304px;
        max-width: calc(100vw - 24px);
        color: var(--ink, #0f2033);
        background: var(--card, #fff);
        border: 1px solid var(--line, #dae7f2);
        border-radius: 16px;
        box-shadow: var(--shadow, 0 8px 28px rgba(3,7,30,.14));
        overflow: hidden;
        font-family: inherit;
      }
      #${ROOT_ID} .skfw-head {
        display: flex;
        align-items: center;
        gap: 9px;
        padding: 13px 14px;
        border-bottom: 1px solid var(--line, #dae7f2);
        background: var(--card, #fff);
      }
      #${ROOT_ID} .skfw-head h3 {
        flex: 1;
        min-width: 0;
        margin: 0;
        color: var(--ink, #0f2033);
        font-size: .92rem;
        font-weight: 800;
      }
      #${ROOT_ID} .skfw-head-icon {
        display: grid;
        place-items: center;
        width: 30px;
        height: 30px;
        flex: none;
        border-radius: 9px;
        color: var(--brand, #0369a1);
        background: var(--brand-bg, #e0f2fe);
        font-size: 16px;
      }
      #${ROOT_ID} .skfw-min {
        width: 30px;
        height: 30px;
        flex: none;
        border: 1px solid var(--line, #dae7f2);
        border-radius: 8px;
        background: var(--bg, #f0f6fb);
        color: var(--ink, #0f2033);
        cursor: pointer;
        font-size: 17px;
        line-height: 1;
      }
      #${ROOT_ID} .skfw-body { padding: 13px; }
      #${ROOT_ID} .skfw-search {
        width: 100%;
        min-width: 0;
        margin: 0;
        padding: 10px 11px;
        border: 1.5px solid var(--line, #dae7f2);
        border-radius: 10px;
        background: var(--bg, #f0f6fb);
        color: var(--ink, #0f2033);
        font: inherit;
        font-size: .88rem;
        outline: none;
      }
      #${ROOT_ID} .skfw-search:focus { border-color: var(--brand, #0369a1); }
      #${ROOT_ID} .skfw-hint {
        margin: 10px 2px 2px;
        color: var(--muted, #5a7189);
        font-size: .76rem;
        line-height: 1.5;
      }
      #${ROOT_ID} .skfw-results {
        display: grid;
        gap: 7px;
        margin-top: 10px;
        max-height: min(48vh, 390px);
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      #${ROOT_ID} .skfw-result {
        display: block;
        padding: 10px 11px;
        border: 1px solid var(--line, #dae7f2);
        border-radius: 10px;
        background: var(--bg, #f0f6fb);
        color: var(--ink, #0f2033);
        text-decoration: none;
        transition: border-color .15s, background .15s;
      }
      #${ROOT_ID} .skfw-result:hover {
        border-color: var(--brand, #0369a1);
        background: var(--brand-bg, #e0f2fe);
      }
      #${ROOT_ID} .skfw-name {
        display: block;
        font-size: .84rem;
        font-weight: 800;
        line-height: 1.35;
      }
      #${ROOT_ID} .skfw-meta {
        display: block;
        margin-top: 3px;
        color: var(--muted, #5a7189);
        font-size: .70rem;
        line-height: 1.4;
        overflow-wrap: anywhere;
      }
      #${ROOT_ID} .skfw-status {
        display: inline-block;
        margin-top: 6px;
        padding: 2px 7px;
        border-radius: 999px;
        background: var(--brand-bg, #e0f2fe);
        color: var(--brand, #0369a1);
        font-size: .64rem;
        font-weight: 800;
      }
      #${ROOT_ID}.skfw-collapsed .skfw-body { display: none; }
      #${ROOT_ID}.skfw-collapsed { width: 230px; }
      @media (max-width: 1279px) {
        #${ROOT_ID} { top: auto; right: 12px; bottom: 12px; width: 304px; }
        #${ROOT_ID} .skfw-results { max-height: 34vh; }
      }
      @media (max-width: 420px) {
        #${ROOT_ID} { right: 8px; bottom: 8px; max-width: calc(100vw - 16px); }
        #${ROOT_ID}.skfw-collapsed { width: 218px; }
      }
    `;
    document.head.appendChild(style);
  }

  function mount() {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;

    addStyles();
    root = document.createElement('aside');
    root.id = ROOT_ID;
    root.setAttribute('aria-label', 'Developer student finder');
    root.innerHTML = `
      <div class="skfw-head">
        <span class="skfw-head-icon" aria-hidden="true">⌕</span>
        <h3>Find a student</h3>
        <button class="skfw-min" type="button" aria-label="Collapse student finder" title="Collapse / expand">−</button>
      </div>
      <div class="skfw-body">
        <input class="skfw-search" type="search" autocomplete="off"
          placeholder="Search name, NIC or barcode" aria-label="Search students">
        <div class="skfw-results" aria-live="polite">
          <p class="skfw-hint">Start typing at least 2 characters. Searches all centers and batches.</p>
        </div>
      </div>`;
    document.body.appendChild(root);

    const minButton = root.querySelector('.skfw-min');
    minButton.addEventListener('click', () => {
      collapsed = !collapsed;
      root.classList.toggle('skfw-collapsed', collapsed);
      minButton.textContent = collapsed ? '+' : '−';
      minButton.setAttribute('aria-label', collapsed ? 'Expand student finder' : 'Collapse student finder');
    });

    root.querySelector('.skfw-search').addEventListener('input', renderResults);
    root.classList.toggle('skfw-collapsed', collapsed);
    minButton.textContent = collapsed ? '+' : '−';
    return root;
  }

  function renderResults() {
    const root = document.getElementById(ROOT_ID);
    if (!root) return;
    const input = root.querySelector('.skfw-search');
    const output = root.querySelector('.skfw-results');
    const query = String(input.value || '').trim().toUpperCase();

    if (query.length < 2) {
      output.innerHTML = '<p class="skfw-hint">Start typing at least 2 characters. Searches all centers and batches.</p>';
      return;
    }

    const matches = (roster || []).filter(student => {
      const fields = [student.fullName, student.nic, student.realNic, student.barcode, student.center, student.batch];
      return fields.some(value => String(value || '').toUpperCase().includes(query));
    }).slice(0, 12);

    if (!matches.length) {
      output.innerHTML = '<p class="skfw-hint">No students found. Check the name, NIC or barcode.</p>';
      return;
    }

    output.innerHTML = matches.map(student => {
      const key = student.nic || student.id || student.realNic || student.barcode;
      const details = [student.realNic || student.nic, student.barcode ? 'BC ' + student.barcode : '']
        .filter(Boolean).join(' · ');
      const group = [student.batch, student.center].filter(Boolean).join(' · ');
      return `
        <a class="skfw-result" href="#/student/${encodeURIComponent(String(key || '').toUpperCase())}">
          <span class="skfw-name">${escapeHtml(student.fullName || 'Unnamed student')}</span>
          ${details ? `<span class="skfw-meta">${escapeHtml(details)}</span>` : ''}
          ${group ? `<span class="skfw-meta">${escapeHtml(group)}</span>` : ''}
          <span class="skfw-status">${student.signedUp ? 'Registered' : 'Not signed up'}</span>
        </a>`;
    }).join('');
  }

  function hide() {
    const root = document.getElementById(ROOT_ID);
    if (root) root.remove();
    document.body.classList.remove('skfw-active');
  }

  function onTeacherView(event) {
    const detail = event && event.detail ? event.detail : {};
    const onDashboard = location.hash.startsWith('#/teacher/dashboard');
    if (!detail.adm || !onDashboard) {
      hide();
      return;
    }

    const context = window._tdCtx || {};
    roster = Array.isArray(context.rosterAll) ? context.rosterAll : [];

    // The original Find a student card remains available to teachers.
    // For developers, the floating widget replaces that card to avoid duplication.
    const oldSearch = document.querySelector('#tabBody #q');
    if (oldSearch) {
      const oldCard = oldSearch.closest('.card');
      if (oldCard) oldCard.remove();
    }

    document.body.classList.add('skfw-active');
    mount();
    renderResults();
  }

  document.addEventListener('ca:teacher-view', onTeacherView);
  window.addEventListener('hashchange', () => {
    if (!location.hash.startsWith('#/teacher/dashboard')) hide();
  });
})();
