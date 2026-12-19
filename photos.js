/* photos.js — toplist photo slideshow.
   • Students: photos of their own batch slide automatically on the Dashboard tab (swipe also works).
   • Developers: a "Photos" tab in the teacher dashboard to upload and remove photos.
   Add to index.html, AFTER the big <script type="module"> block:  <script src="photos.js" defer></script>
   Needs functions/api/photos.js on the server. Nothing else in your site is replaced. */
(() => {
  'use strict';

  const API = '/api/photos';
  const MAX_BYTES = 5 * 1024 * 1024;     // keep in step with the server (5 MB)
  const AUTOPLAY_MS = 4000;              // seconds between slides, in milliseconds (0 = no auto-advance)
  const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fileUrl = key => API + '?file=' + encodeURIComponent(key);

  /* ---------------- styles (injected, so no CSS file to edit) ---------------- */
  const css = document.createElement('style');
  css.textContent = `
  .ph-view{position:relative;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none;cursor:pointer;
    border-radius:var(--radius);box-shadow:var(--shadow);margin-bottom:20px;background:var(--card);transition:height .3s ease}
  .ph-track{display:flex;align-items:flex-start;transition:transform .45s cubic-bezier(.22,.8,.3,1);will-change:transform}
  .ph-slide{flex:0 0 100%;max-height:75vh;display:flex;align-items:center;justify-content:center}
  .ph-slide img{display:block;width:100%;height:100%;object-fit:contain;-webkit-user-drag:none;pointer-events:none}
  .ph-slide.auto img{height:auto;max-height:75vh}
  .ph-lb{position:fixed;inset:0;z-index:10000;background:rgba(3,10,20,.94);display:flex;align-items:center;justify-content:center;cursor:zoom-out}
  .ph-lb img{max-width:100vw;max-height:100vh;object-fit:contain;touch-action:pinch-zoom pan-x pan-y}
  .ph-lb button{position:absolute;top:14px;right:14px;width:40px;height:40px;border-radius:50%;border:none;background:rgba(255,255,255,.14);color:#fff;font-size:1.3rem;cursor:pointer}
  .ph-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:14px;align-items:start;margin-top:10px}
  .ph-item{border:1px solid var(--line);border-radius:12px;overflow:hidden;background:var(--card)}
  .ph-item img{display:block;width:100%;height:auto;background:var(--bg)}
  .ph-item .ph-meta{padding:8px 10px;font-size:.78rem;color:var(--muted);line-height:1.4;word-break:break-word}
  .ph-item .ph-act{padding:0 10px 10px}
  `;
  document.head.appendChild(css);

  /* ---------------- server calls ---------------- */
  async function api(query, opts = {}) {
    const u = window.CA && window.CA.user;
    const headers = { ...(opts.headers || {}) };
    if (u) headers.Authorization = 'Bearer ' + await u.getIdToken();
    const r = await fetch(API + query, { ...opts, headers, cache: 'no-store' });
    const j = await r.json().catch(() => ({ error: 'The server sent an unreadable reply (HTTP ' + r.status + ').' }));
    if (!r.ok) throw new Error(j.error || 'Request failed');
    return j;
  }

  let cache = { t: 0, key: '', items: null };
  async function loadPhotos(batch) {
    const k = batch || '';
    if (cache.items && cache.key === k && Date.now() - cache.t < 60000) return cache.items;
    const j = await api('?batch=' + encodeURIComponent(k));
    cache = { t: Date.now(), key: k, items: j.photos || [] };
    return cache.items;
  }

  /* ================================================================
     STUDENT: slideshow on the dashboard
     ================================================================ */
  function buildSlideshow(slot, photos) {
    const n = photos.length;
    const slideHtml = (p, i) => `
      <div class="ph-slide${p.w && p.h ? '' : ' auto'}"${p.w && p.h ? ` style="aspect-ratio:${p.w}/${p.h}"` : ''}>
        <img src="${esc(fileUrl(p.key))}" alt="${esc(p.caption || 'Photo ' + (i + 1))}" draggable="false">
      </div>`;
    /* a copy of the first photo sits at the end, so the loop slides forward forever with no rewind */
    slot.innerHTML = `<div class="ph-view"><div class="ph-track">${photos.map(slideHtml).join('')}${n > 1 ? slideHtml(photos[0], 0) : ''}</div></div>`;

    const view = slot.querySelector('.ph-view'), track = slot.querySelector('.ph-track');
    const slides = [...slot.querySelectorAll('.ph-slide')];
    let i = 0, dragging = false, moved = false, sx = 0, dx = 0, timer = null, hover = false;

    const fit = () => { if (slot.isConnected && slides[i]) view.style.height = slides[i].offsetHeight + 'px'; };
    const show = (k, animate = true) => {
      i = k; track.style.transition = animate ? '' : 'none';
      track.style.transform = `translateX(${-i * 100}%)`; fit();
    };
    /* after sliding onto the copy, jump (invisibly) back to the real first photo */
    track.addEventListener('transitionend', e => {
      if (e.target === track && e.propertyName === 'transform' && i === n) show(0, false);
    });

    const stop = () => { clearInterval(timer); timer = null; };
    const start = () => {
      stop();
      if (!AUTOPLAY_MS || n < 2) return;
      timer = setInterval(() => {
        if (!slot.isConnected) return stop();
        if (!hover && !dragging && !document.hidden && !document.querySelector('.ph-lb') && i < n) show(i + 1);
      }, AUTOPLAY_MS);
    };

    if (n > 1) {
      view.addEventListener('mouseenter', () => { hover = true; });
      view.addEventListener('mouseleave', () => { hover = false; });

      /* swipe / drag */
      view.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (i === n) show(0, false);
        dragging = true; moved = false; sx = e.clientX; dx = 0; track.style.transition = 'none'; stop();
      });
      view.addEventListener('pointermove', e => {
        if (!dragging) return;
        dx = e.clientX - sx;
        if (Math.abs(dx) > 6 && !moved) { moved = true; try { view.setPointerCapture(e.pointerId); } catch (_) {} }
        if (moved) track.style.transform = `translateX(calc(${-i * 100}% + ${dx}px))`;
      });
      const end = () => {
        if (!dragging) return;
        dragging = false;
        const th = Math.min(80, view.clientWidth * 0.2);
        show(dx < -th ? i + 1 : dx > th && i > 0 ? i - 1 : i);
        dx = 0; start();
      };
      view.addEventListener('pointerup', end);
      view.addEventListener('pointercancel', end);
    }

    /* tap a photo to open it full-screen (pinch to zoom on phones) */
    view.addEventListener('click', () => {
      if (moved) { moved = false; return; }
      openLightbox(photos[i >= n ? 0 : i]);
    });

    slot.querySelectorAll('img').forEach(im => im.addEventListener('load', fit));
    window.addEventListener('resize', fit);
    show(0, false); requestAnimationFrame(fit); start();
  }

  function openLightbox(p) {
    const lb = document.createElement('div');
    lb.className = 'ph-lb';
    lb.innerHTML = `<img src="${esc(fileUrl(p.key))}" alt="${esc(p.caption || '')}"><button type="button" aria-label="Close">&times;</button>`;
    const close = () => { lb.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    lb.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(lb);
  }

  async function initStudentSlot(slot) {
    try {
      const items = await loadPhotos(window.CA.profile && window.CA.profile.batch);
      if (!slot.isConnected) return;
      if (!items.length) { slot.remove(); return; }
      buildSlideshow(slot, items);
    } catch (e) { slot.remove(); }
  }

  /* The dashboard re-renders its own HTML, so we watch for its "#stuMarquee" spot and put our slideshow just above it. */
  function ensureSlot() {
    const host = document.getElementById('stuMarquee');
    if (!host || host.dataset.phDone) return;
    if (!window.CA || window.CA.role !== 'student') return;
    host.dataset.phDone = '1';
    const slot = document.createElement('div');
    slot.id = 'phSlot';
    host.before(slot);
    initStudentSlot(slot);
  }
  new MutationObserver(ensureSlot).observe(document.body, { childList: true, subtree: true });
  ensureSlot();

  /* ================================================================
     DEVELOPER: "Photos" tab
     ================================================================ */
  const dims = file => new Promise(res => {
    const u = URL.createObjectURL(file), im = new Image();
    im.onload = () => { res({ w: im.naturalWidth, h: im.naturalHeight }); URL.revokeObjectURL(u); };
    im.onerror = () => { res({ w: 0, h: 0 }); URL.revokeObjectURL(u); };
    im.src = u;
  });

  /* D1 (the free database) stores each photo, so the browser shrinks big photos first.
     Same shape, max 2000 px on the long side — toplist text stays easy to read. */
  const MAX_STORED = 1.5 * 1024 * 1024;
  async function prepare(f) {
    const d = await dims(f);
    if (f.size <= 400 * 1024 && d.w) return { blob: f, w: d.w, h: d.h };            // already small
    if (f.type === 'image/gif') {                                                   // GIFs can't be shrunk without losing the animation
      if (f.size > MAX_STORED) throw new Error('"' + f.name + '" is a GIF over 1.5 MB. Please use a JPG or PNG instead.');
      return { blob: f, w: d.w, h: d.h };
    }
    let bmp;
    try { bmp = await createImageBitmap(f); }
    catch (_) {
      if (f.size <= MAX_STORED) return { blob: f, w: d.w, h: d.h };
      throw new Error('"' + f.name + '" could not be read in this browser.');
    }
    for (const [side, q] of [[2000, 0.86], [1600, 0.78], [1280, 0.68]]) {
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(bmp, 0, 0, w, h);
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', q));
      if (blob && blob.size <= MAX_STORED) return { blob, w, h };
    }
    throw new Error('"' + f.name + '" is still too large after shrinking. Try a smaller photo.');
  }

  async function renderAdminTab({ el, adm }) {
    if (!adm) { el.innerHTML = '<div class="card"><p class="sub">Only developers can manage photos.</p></div>'; return; }
    const CA = window.CA, BATCHES = CA.BATCHES;
    el.innerHTML = `
    <div class="card"><h2><i data-lucide="image-plus"></i> Upload toplist photos</h2>
      <p class="sub" style="margin:0 0 6px">JPG, PNG, WEBP or GIF, up to 5 MB each (big photos are shrunk automatically, keeping their shape). Students only see the photos of their own batch.</p>
      <div class="row">
        <div><label>Batch</label><select id="phB">${BATCHES.map(b => `<option${b === CA.state.batch ? ' selected' : ''}>${esc(b)}</option>`).join('')}</select></div>
        <div><label>Caption (optional)</label><input id="phCap" maxlength="80" placeholder="e.g. Paper 3 — Top 10"></div>
        <div style="flex:2;min-width:220px"><label>Photos</label><input id="phF" type="file" accept="${TYPES.join(',')}" multiple></div>
        <button class="btn btn-primary" id="phUp" style="width:auto;margin:0">Upload</button>
      </div>
      <div id="phMsg"></div>
    </div>
    <div id="phList"><div class="card"><p class="sub">Loading…</p></div></div>`;

    const msg = h => { el.querySelector('#phMsg').innerHTML = h; };

    const drawList = async () => {
      const host = el.querySelector('#phList'); if (!host) return;
      try {
        const lists = await Promise.all(BATCHES.map(b => api('?batch=' + encodeURIComponent(b)).then(j => j.photos || [])));
        host.innerHTML = BATCHES.map((b, bi) => `<div class="card"><h2>${esc(b)} photos (${lists[bi].length})</h2>
          ${lists[bi].length ? `<div class="ph-grid">${lists[bi].map(p => `
            <div class="ph-item">
              <img src="${esc(fileUrl(p.key))}" alt="" loading="lazy"${p.w && p.h ? ` style="aspect-ratio:${p.w}/${p.h}"` : ''}>
              <div class="ph-meta">${esc(p.caption || 'No caption')}<br>${new Date(p.at).toLocaleDateString()} · ${(p.size / 1048576).toFixed(1)} MB</div>
              <div class="ph-act"><button type="button" class="btn btn-danger btn-sm" data-phrm="${esc(p.id)}">Remove</button></div>
            </div>`).join('')}</div>` : '<p class="sub">No photos yet.</p>'}</div>`).join('');
        host.querySelectorAll('[data-phrm]').forEach(btn => btn.onclick = async () => {
          if (!confirm('Remove this photo? Students will stop seeing it.')) return;
          btn.disabled = true;
          try { await api('?id=' + encodeURIComponent(btn.dataset.phrm), { method: 'DELETE' }); cache.items = null; drawList(); }
          catch (e) { btn.disabled = false; alert(e.message); }
        });
      } catch (e) { host.innerHTML = `<div class="card"><div class="err">${esc(e.message)}</div></div>`; }
    };

    el.querySelector('#phUp').onclick = async () => {
      const files = [...el.querySelector('#phF').files];
      const batch = el.querySelector('#phB').value, caption = el.querySelector('#phCap').value.trim();
      if (!files.length) return msg('<div class="err">Choose at least one photo.</div>');
      const bad = files.find(f => !TYPES.includes(f.type) || f.size > MAX_BYTES);
      if (bad) return msg(`<div class="err">"${esc(bad.name)}" ${!TYPES.includes(bad.type) ? 'is not a JPG, PNG, WEBP or GIF.' : 'is larger than 5 MB (' + (bad.size / 1048576).toFixed(1) + ' MB).'}</div>`);
      const btn = el.querySelector('#phUp'); btn.disabled = true;
      let done = 0;
      try {
        for (const f of files) {
          msg(`<div class="ok">Uploading ${done + 1} of ${files.length}…</div>`);
          const { blob, w, h } = await prepare(f), fd = new FormData();
          fd.append('file', blob, f.name); fd.append('batch', batch); fd.append('caption', caption); fd.append('w', w); fd.append('h', h);
          await api('', { method: 'POST', body: fd });
          done++;
        }
        el.querySelector('#phF').value = ''; el.querySelector('#phCap').value = '';
        cache.items = null;
        msg(`<div class="ok">✅ ${done} photo${done === 1 ? '' : 's'} uploaded to ${esc(batch)}.</div>`);
      } catch (e) {
        msg(`<div class="err">${done ? done + ' uploaded, then: ' : ''}${esc(e.message)}</div>`);
      }
      btn.disabled = false; drawList();
    };

    drawList();
  }

  /* register the tab with the dashboard (CA is created by the main script, so wait for it) */
  let tries = 0;
  const reg = setInterval(() => {
    const CA = window.CA;
    if (CA && CA.tabs) {
      clearInterval(reg);
      if (!CA.tabs.some(t => t.id === 'photos')) CA.tabs.push({ id: 'photos', label: '<i data-lucide="images"></i> Photos', render: renderAdminTab });
    } else if (++tries > 100) clearInterval(reg);
  }, 100);

  /* the Photos button is for developers only — hide it for ordinary teachers */
  document.addEventListener('ca:teacher-view', e => {
    const b = document.querySelector('[data-tab="x_photos"]');
    if (b) b.style.display = e.detail && e.detail.adm ? '' : 'none';
  });
})();
