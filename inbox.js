/* inbox.js — center-mismatch popup, "Ask about Papers" chat, developer Notifications tab */
import { request } from './d1-shim.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));
const when = t => new Date(t).toLocaleString([], { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' });
const fail = (el, e) => { if (el.isConnected) el.innerHTML = `<div class="err">${esc(e.message || e)}</div>`; };

document.head.insertAdjacentHTML('beforeend', `<style>
.ib-msgs{display:flex;flex-direction:column;gap:8px;height:52vh;overflow-y:auto;padding:8px 2px}
.ib-m{max-width:82%;padding:9px 12px;border-radius:14px;border:1px solid var(--line);white-space:pre-wrap;overflow-wrap:anywhere;align-self:flex-start}
.ib-m.me{align-self:flex-end;background:var(--brand);border-color:var(--brand);color:#fff}
.ib-m small{display:block;opacity:.75;font-size:.68rem;margin-top:3px}
.ib-row{display:block;width:100%;text-align:left;padding:10px 12px;margin:0 0 6px;border:1px solid var(--line);border-radius:12px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.ib-row .sub{margin:2px 0 0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.ib-pop{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:18px;background:rgba(3,7,30,.6)}
.ib-pop .card{max-width:420px;width:100%;margin:0}
</style>`);

/* one conversation; uid is set only on the developer side */
function chat(host, { uid, papers = [], head = '' }) {
  host.innerHTML = `${head}<div class="ib-msgs"><p class="sub">Loading…</p></div>
    ${uid ? '' : `<label>About which paper?</label><select class="ib-p"><option value="">General question</option>${papers.map(p => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('')}</select>`}
    <textarea class="ib-t" rows="3" maxlength="1000" placeholder="${uid ? 'Write a reply…' : 'Type your question…'}" style="width:100%;margin-top:8px"></textarea>
    <button type="button" class="btn btn-primary ib-s" style="width:auto">${uid ? 'Reply' : 'Send'}</button><div class="ib-e"></div>`;
  const box = host.querySelector('.ib-msgs'), text = host.querySelector('.ib-t'), send = host.querySelector('.ib-s'), err = host.querySelector('.ib-e');
  let last = '';
  const load = async () => {
    try {
      const { messages } = await request({ op: 'chat_list', uid });
      const sig = messages.map(m => m.id).join();
      err.innerHTML = '';
      if (sig === last && sig) return;
      last = sig;
      box.innerHTML = messages.map(m => `<div class="ib-m ${(m.from === 'd') === !!uid ? 'me' : ''}">${m.paper ? `<b>${esc(m.paper)}</b>\n` : ''}${esc(m.text)}<small>${m.from === 'd' ? 'Developer' : 'Student'} · ${when(m.at)}</small></div>`).join('')
        || '<p class="sub">No messages yet.</p>';
      box.scrollTop = box.scrollHeight;
    } catch (e) { fail(err, e); }
  };
  const submit = async () => {
    const v = text.value.trim();
    if (!v || send.disabled) return;
    send.disabled = true;
    try {
      await request({ op: 'chat_send', uid, text: v, pid: host.querySelector('.ib-p')?.value || '' });
      text.value = '';
      await load();
    } catch (e) { fail(err, e); }
    send.disabled = false;
  };
  send.onclick = submit;
  text.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(); } };
  load().then(refreshBadges);
  const timer = setInterval(() => { if (!box.isConnected) clearInterval(timer); else if (!document.hidden) load(); }, 15000);
}

/* ---------- student ---------- */
function student(pane, papers) {
  pane.innerHTML = '<div class="card"><h2>Ask about Papers</h2><p class="sub">Send your question and the developer will reply here.</p><div class="ib-c"></div></div>';
  chat(pane.querySelector('.ib-c'), { papers });
}

const asked = new Set();   // ask once per visit
async function checkCenter(changeCenter) {
  const me = getAuth().currentUser?.uid;
  if (!me || asked.has(me)) return;
  asked.add(me);
  let a; try { a = (await request({ op: 'centeralert' })).alert; } catch { asked.delete(me); return; }
  if (!a || getAuth().currentUser?.uid !== me) return;
  const paper = /paper/i.test(a.title) ? a.title : 'Paper ' + a.title;
  const pop = document.createElement('div');
  pop.className = 'ib-pop';
  pop.innerHTML = `<div class="card" role="dialog" aria-modal="true"><h2>Check your center</h2>
    <p>For <b>${esc(paper)}</b> your marks were added to <b>${esc(a.center)}</b>. Which center are you writing papers at?</p>
    <div class="row"><button type="button" class="btn btn-primary" style="width:auto">Request center change</button><button type="button" class="btn btn-ghost" style="width:auto">Cancel</button></div><div></div></div>`;
  document.body.appendChild(pop);
  const [go, no] = pop.querySelectorAll('button');
  go.onclick = () => { pop.remove(); changeCenter(a.center); };
  no.onclick = async () => {
    no.disabled = true;
    try { await request({ op: 'centeralert_cancel', pid: a.pid }); pop.remove(); }
    catch (e) { fail(pop.querySelector('.row + div'), e); no.disabled = false; no.textContent = 'Try again'; }
  };
}

/* ---------- developer: Notifications tab ---------- */
async function developer(host) {
  host.innerHTML = '<div class="card"><p class="sub">Loading…</p></div>';
  let d; try { d = await request({ op: 'inbox' }); } catch (e) { return fail(host, e); }
  if (!host.isConnected) return;
  host.innerHTML = `<div class="card"><h2>Center notifications (${d.notices.length})</h2>
      ${d.notices.map(n => `<div class="ib-row" style="cursor:default"><b>${esc(n.name)}</b> · ${esc(n.barcode)}<p>Pressed Cancel. ${esc(n.title)} marks are under <b>${esc(n.markCenter)}</b>, registered center is <b>${esc(n.registered || '—')}</b>. <span class="sub">${when(n.at)}</span></p>
        <button type="button" class="btn btn-ghost btn-sm" data-open="${esc(n.uid)}">Message student</button>
        <button type="button" class="btn btn-ghost btn-sm" data-done="${esc(n.id)}">Dismiss</button></div>`).join('') || '<p class="sub">Nothing new.</p>'}</div>
    <div class="card"><h2>Student chats</h2><input class="ib-q" placeholder="Search name or barcode">
      <div class="ib-l" style="max-height:40vh;overflow-y:auto;margin-top:8px">${d.threads.map(t => `<button type="button" class="ib-row" data-open="${esc(t.uid)}" data-q="${esc((t.name + ' ' + t.barcode).toLowerCase())}"><b>${esc(t.name)}</b> · ${esc(t.barcode)} · ${esc(t.center)}${t.unread ? ` <span class="side-badge">${t.unread}</span>` : ''}<p class="sub">${esc(t.last)} · ${when(t.at)}</p></button>`).join('') || '<p class="sub">No questions yet.</p>'}</div></div>
    <div class="card ib-c" hidden></div>`;
  const panel = host.querySelector('.ib-c');
  host.querySelector('.ib-q').oninput = e => { const v = e.target.value.trim().toLowerCase(); host.querySelectorAll('[data-q]').forEach(r => r.hidden = !r.dataset.q.includes(v)); };
  host.querySelectorAll('[data-done]').forEach(b => b.onclick = async () => {
    try { await request({ op: 'notice_done', id: b.dataset.done }); developer(host); refreshBadges(); } catch (e) { alert(e.message); }
  });
  host.querySelectorAll('[data-open]').forEach(b => b.onclick = () => {
    const uid = b.dataset.open, t = d.threads.find(x => x.uid === uid) || d.notices.find(x => x.uid === uid);
    panel.hidden = false;
    const wrap = document.createElement('div');   // fresh element, so the previous chat stops refreshing
    panel.replaceChildren(wrap);
    chat(wrap, { uid, head: `<h2>${esc(t.name)}</h2><button type="button" class="btn btn-danger btn-sm ib-clear">Clear chat</button>` });
    wrap.querySelector('.ib-clear').onclick = async () => {
      if (!confirm(`Delete the whole chat with ${t.name}? This removes it for the student too.`)) return;
      try { await request({ op: 'chat_clear', uid }); developer(host); refreshBadges(); } catch (e) { alert(e.message); }
    };
    b.querySelector('.side-badge')?.remove();
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ---------- unread badges on the sidebar buttons ---------- */
async function refreshBadges() {
  const btn = document.querySelector('[data-tab="notices"], [data-stab="ask"]');
  if (!btn || !getAuth().currentUser) return;
  try {
    const { count } = await request({ op: 'unread' });
    btn.querySelector('.side-badge')?.remove();
    if (count) btn.insertAdjacentHTML('beforeend', `<span class="side-badge">${count}</span>`);
  } catch {}
}
setInterval(() => { if (!document.hidden) refreshBadges(); }, 60000);

window.SKInbox = { student, developer, checkCenter, refreshBadges };
window.dispatchEvent(new Event('skinbox-ready'));
