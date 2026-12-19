/* photos.js — toplist photo slideshow.
   • Students: a swipeable slideshow (their own batch only) on the Dashboard tab.
   • Developers: a "Photos" tab in the teacher dashboard to upload and remove photos.
   Add to index.html, AFTER the big <script type="module"> block:  <script src="photos.js" defer></script>
   Needs functions/api/photos.js on the server. Nothing else in your site is replaced. */
(() => {
  'use strict';

  const API = '/api/photos';
  const MAX_BYTES = 5 * 1024 * 1024;     // keep in step with the server (5 MB)
  const AUTOPLAY_MS = 5000;              // 0 = no auto-advance
  const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fileUrl = key => API + '?file=' + encodeURIComponent(key);

  /* ---------------- styles (injected, so no CSS file to edit) ---------------- */
  const css = document.createElement('style');
  css.textContent = `
  .ph-card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);box-shadow:var(--shadow);margin-bottom:20px;overflow:hidden}
  .ph-head{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:14px 18px 12px;font-weight:800;font-size:.95rem}
  .ph-head span:first-child{display:flex;align-items:center;gap:8px}
  .ph-count{font-size:.75rem;font-weight:700;color:var(--muted);font-variant-numeric:tabular-nums}
  .ph-view{position:relative;overflow:hidden;touch-action:pan-y;user-select:none;-webkit-user-select:none;cursor:grab;background:var(--bg);transition:height .3s ease}
  .ph-view:active{cursor:grabbing}
  .ph-track{display:flex;align-items:flex-start;transition:transform .35s cubic-bezier(.22,.8,.3,1);will-change:transform}
  .ph-slide{flex:0 0 100%;max-height:75vh;display:flex;align-items:center;justify-content:center}
  .ph-slide img{display:block;width:100%;height:100%;object-fit:contain;-webkit-user-drag:none;pointer-events:none}
  .ph-slide.auto img{height:auto;max-height:75vh}
  .ph-nav{position:absolute;top:50%;transform:translateY(-50%);width:38px;height:38px;border-radius:50%;border:none;cursor:pointer;display:grid;place-items:center;
    background:rgba(10,20,32,.55);color:#fff;font-size:1.3rem;line-height:1;opacity:0;transition:opacity .2s,background .2s;z-index:2}
  .ph-view:hover .ph-nav{opacity:1}
  .ph-nav:hover{background:rgba(10,20,32,.8)}
  .ph-prev{left:10px}.ph-next{right:10px}
  @media (hover:none){.ph-nav{display:none}}
  .ph-cap{padding:10px 18px 0;font-size:.85rem;color:var(--muted);min-height:1.2em}
  .ph-dots{display:flex;justify-content:center;gap:7px;padding:12px 18px 16px;flex-wrap:wrap}
  .ph-dots button{width:8px;height:8px;border-radius:50%;border:none;padding:0;background:var(--line);cursor:pointer;transition:background .2s,transform .2s}
  .ph-dots button.on{background:var(--brand);transform:scale(1.35)}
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
    slot.innerHTML = `<div class="ph-card">
      <div class="ph-head"><span><i data-lucide="images"></i> Toplists &amp; posts</span><span class="ph-count"></span></div>
      <div class="ph-view">
        <div class="ph-track">${photos.map((p, i) => `
          <div class="ph-slide${p.w && p.h ? '' : ' auto'}"${p.w && p.h ? ` style="aspect-ratio:${p.w}/${p.h}"` : ''}>
            <img src="${esc(fileUrl(p.key))}" alt="${esc(p.caption || 'Photo ' + (i + 1))}" draggable="false" ${i < 2 ? '' : 'loading="lazy"'}>
          </div>`).join('')}</div>
        ${n > 1 ? '<button type="button" class="ph-nav ph-prev" aria-label="Previous photo">&#8249;</button><button type="button" class="ph-nav ph-next" aria-label="Next photo">&#8250;</button>' : ''}
      </div>
      <div class="ph-cap"></div>
      ${n > 1 ? `<div class="ph-dots">${photos.map((_, i) => `<button type="button" aria-label="Photo ${i + 1}" data-i="${i}"></button>`).join('')}</div>` : '<div style="height:14px"></div>'}
    </div>`;

    const view = slot.querySelector('.ph-view'), track = slot.querySelector('.ph-track');
    const slides = [...slot.querySelectorAll('.ph-slide')], dots = [...slot.querySelectorAll('.ph-dots button')];
    const cap = slot.querySelector('.ph-cap'), count = slot.querySelector('.ph-count');
    let i = 0, dragging = false, moved = false, sx = 0, dx = 0, timer = null, hover = false;

    const fit = () => { if (slot.isConnected && slides[i]) view.style.height = slides[i].offsetHeight + 'px'; };
    const paint = () => {
      dots.forEach((d, k) => d.classList.toggle('on', k === i));
      cap.textContent = photos[i].caption || '';
      count.textContent = n > 1 ? (i + 1) + ' / ' + n : '';
      fit();
    };
    const go = k => { i = Math.max(0, Math.min(n - 1, k)); track.style.transform = `translateX(${-i * 100}%)`; paint(); };
    const next = () => go(i + 1 >= n ? 0 : i + 1);   // arrows + autoplay wrap around
    const prev = () => go(i - 1 < 0 ? n - 1 : i - 1);

    const stop = () => { clearInterval(timer); timer = null; };
    const start = () => {
      stop();
      if (!AUTOPLAY_MS || n < 2) return;
      timer = setInterval(() => {
        if (!slot.isConnected) return stop();
        if (!hover && !dragging && !document.hidden) next();
      }, AUTOPLAY_MS);
    };

    slot.querySelector('.ph-next')?.addEventListener('click', e => { e.stopPropagation(); next(); start(); });
    slot.querySelector('.ph-prev')?.addEventListener('click', e => { e.stopPropagation(); prev(); start(); });
    dots.forEach(d => d.onclick = () => { go(+d.dataset.i); start(); });
    view.addEventListener('mouseenter', () => { hover = true; });
    view.addEventListener('mouseleave', () => { hover = false; });

    /* swipe / drag */
    view.addEventListener('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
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
      dragging = false; track.style.transition = '';
      const th = Math.min(80, view.clientWidth * 0.2);
      go(dx < -th ? i + 1 : dx > th ? i - 1 : i);
      dx = 0; start();
    };
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', end);

    /* tap a photo to open it full-screen (pinch to zoom on phones) */
    view.addEventListener('click', e => {
      if (moved) { moved = false; return; }
      if (e.target.closest('.ph-nav')) return;
      openLightbox(photos[i]);
    });

    slot.querySelectorAll('img').forEach(im => im.addEventListener('load', fit));
    window.addEventListener('resize', fit);
    go(0); requestAnimationFrame(fit); start();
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
