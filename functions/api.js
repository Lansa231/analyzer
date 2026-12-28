/* Class Analyzer API — Cloudflare Pages Function (same address as the website, at /api) + D1.
   Firebase still handles logins; this Worker checks the Firebase login token and applies the same
   permission rules the site used in Firestore.
   Bindings needed: DB (D1 database), FIREBASE_PROJECT_ID (text), FIREBASE_SERVICE_ACCOUNT (secret, only for deleting logins).
   Save this file as  functions/api.js  in your GitHub repo. */
  
class Deny extends Error {} 
class Missing extends Error {}
const deny = m => { throw new Deny(m); };
const COLS = ['admins','teachers','students','changeRequests','nics','barcodes','pending','papers','marks','fileLists','settings','attendance','examiners','approvers','payments'];
const ONLINE_RE = /online/i;   // a center whose name contains "online" is the Online paper center (left out of all-center ranks)
const skeyOf = s => String((s && (s.skey || s.nic)) || '').toUpperCase();

/* ---------- Firebase login token check ---------- */
let keyCache = { t: 0, keys: null };
async function getKeys() {
  if (keyCache.keys && Date.now() - keyCache.t < 3600e3) return keyCache.keys;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  keyCache = { t: Date.now(), keys: (await r.json()).keys };
  return keyCache.keys;
}
const b64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), c => c.charCodeAt(0));
async function verify(tok, pid) {
  const [h, p, s] = String(tok).split('.');
  if (!s) throw new Error('bad token');
  const head = JSON.parse(new TextDecoder().decode(b64u(h))), pay = JSON.parse(new TextDecoder().decode(b64u(p)));
  if (head.alg !== 'RS256') throw new Error('alg');
  const jwk = (await getKeys()).find(k => k.kid === head.kid);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(s), new TextEncoder().encode(h + '.' + p));
  if (!ok || pay.aud !== pid || pay.iss !== 'https://securetoken.google.com/' + pid || pay.exp < Date.now() / 1000 || !pay.sub) throw new Error('invalid');
  return pay.sub;
}

/* ---------- database helpers ---------- */
const row = async (env, col, id) => { const r = await env.DB.prepare('SELECT data FROM docs WHERE col=?1 AND id=?2').bind(col, id).first(); return r ? JSON.parse(r.data) : null; };
const put = (env, col, id, data) => env.DB.prepare('INSERT INTO docs(col,id,data) VALUES(?1,?2,?3) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data').bind(col, id, JSON.stringify(data)).run();

/* ---------- who is calling ---------- */
function ctxOf(env, uid) {
  const c = { env, uid, m: {}, signedIn: !!uid };
  c.get = async (col, id) => { const k = col + '/' + id; if (!(k in c.m)) c.m[k] = await row(env, col, id); return c.m[k]; };
  c.isAdmin = async () => !!uid && !!(await c.get('admins', uid));
  c.teacher = async () => uid ? c.get('teachers', uid) : null;
  c.isTeacher = async () => { if (await c.isAdmin()) return true; const t = await c.teacher(); return !!t && t.verified === true; };
  c.examiner = async () => uid ? c.get('examiners', uid) : null;
  c.isExaminer = async () => { const e = await c.examiner(); return !!e && e.verified === true; };
  c.approver = async () => uid ? c.get('approvers', uid) : null;
  c.isApprover = async () => { const a = await c.approver(); return !!a && a.verified === true; };
  c.sameCenter = async cn => {
    if (await c.isAdmin()) return true;
    if (await c.isTeacher()) return ((await c.teacher()).center || '') === (cn || '');
    if (await c.isExaminer()) return ((await c.examiner()).center || '') === (cn || '');
    return false;
  };
  return c;
}

/* ---------- sign-up and login helpers (callable before login, so they never return private records) ---------- */
const WEB_API_KEY = 'AIzaSyDMg2pV6BZZi0dFCfteM1BSx_0Ac3P43s8';   // public Firebase web key, same as in index.html

async function signupCheck(c, b) {
  const nic = String(b.nic || '').trim().toUpperCase(), bc = String(b.barcode || '').trim().toUpperCase();
  const has = async (col, id) => !!id && !!(await c.get(col, id));
  return {
    nicTaken: await has('nics', nic),
    bcTaken: await has('barcodes', bc),
    pendingKey: (await has('pending', nic)) ? nic : (bc && await has('pending', 'BC' + bc)) ? 'BC' + bc : null
  };
}

/* NIC / barcode login: the email is returned only when the password is correct */
async function loginEmail(c, b, origin) {
  const id = String(b.ident || '').trim().toUpperCase(), password = String(b.password || '');
  const rec = id ? (await c.get('nics', id)) || (await c.get('barcodes', id)) : null;
  if (!rec || !rec.email) return { fail: 'not-found' };
  if (!password) return { fail: 'auth/invalid-credential' };
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + (c.env.FIREBASE_API_KEY || WEB_API_KEY), {
    method: 'POST', headers: { 'Content-Type': 'application/json', Referer: origin + '/' },
    body: JSON.stringify({ email: rec.email, password, returnSecureToken: false })
  });
  if (r.ok) return { email: rec.email };
  const msg = String((await r.json().catch(() => ({}))).error?.message || '');
  if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND/.test(msg)) return { fail: 'auth/invalid-credential' };
  if (/TOO_MANY_ATTEMPTS/.test(msg)) return { fail: 'auth/too-many-requests' };
  return { fail: 'unavailable' };
}

/* ---------- examiner: released marks of one paper, own center only ---------- */
async function examinerMarks(c, b) {
  if (!c.signedIn || !(await c.isExaminer())) deny();
  const center = (await c.examiner()).center || '', pid = String(b.pid || '');
  const p = await c.get('papers', pid);
  if (!center || !p || p.published !== true) deny('Marks for this paper are not released yet.');
  const find = async (col, field, value) => ((await c.env.DB.prepare(`SELECT id,data FROM docs WHERE col=?1 AND COALESCE(json_extract(data,'$.${field}'),'')=?2`).bind(col, value).all()).results || [])
    .map(r => ({ id: r.id, ...JSON.parse(r.data) }));
  const people = {};   // student key -> name, barcode, school, center
  for (const a of await find('attendance', 'pid', pid)) people[a.nic] = { name: a.name, barcode: a.barcode };
  for (const s of await find('pending', 'center', center)) people[s.id] = { ...people[s.id], name: s.fullName, barcode: s.barcode, school: s.school, center };
  for (const s of await find('students', 'center', center)) people[skeyOf(s)] = { name: s.fullName, barcode: s.barcode, school: s.school, center };
  const marks = new Map(Object.entries(p.scores || {}).map(([nic, mark]) => [nic, { mark }]));
  for (const m of await find('marks', 'pid', pid)) marks.set(m.nic, m);
  const rows = [];
  for (const [nic, m] of marks) {
    const s = people[nic] || {};
    if (m.mark == null || (m.center || s.center) !== center) continue;   // where the paper was sat, else the student's center
    rows.push({ name: s.name || '', barcode: s.barcode || (nic.startsWith('BC') ? nic.slice(2) : ''), school: s.school || '', mark: m.mark });
  }
  return { rows: rows.sort((x, y) => y.mark - x.mark), max: p.max };
}

/* ---------- center alerts, paper questions and developer notifications ----------
   Stored under 'chatmsg', 'notices' and 'alertseen', which are not in COLS: only these operations can reach them. */
const INBOX_OPS = ['centeralert', 'centeralert_cancel', 'chat_list', 'chat_send', 'chat_clear', 'inbox', 'notice_done', 'unread'];
async function inboxOp(c, b) {
  if (!c.signedIn) deny();
  const env = c.env, adm = await c.isAdmin();
  const find = async (col, field, value) => {
    const sql = 'SELECT id,data FROM docs WHERE col=?1' + (field ? ` AND COALESCE(json_extract(data,'$.${field}'),'')=?2` : '');
    const q = env.DB.prepare(sql);
    return ((await (field ? q.bind(col, value) : q.bind(col)).all()).results || []).map(r => ({ id: r.id, ...JSON.parse(r.data) }));
  };
  const remove = (col, id) => env.DB.prepare('DELETE FROM docs WHERE col=?1 AND id=?2').bind(col, id).run();

  if (['inbox', 'notice_done', 'chat_clear'].includes(b.op) && !adm) deny();
  if (b.op === 'notice_done') { await remove('notices', String(b.id)); return { ok: true }; }
  if (b.op === 'chat_clear') { for (const m of await find('chatmsg', 'uid', String(b.uid))) await remove('chatmsg', m.id); return { ok: true }; }
  if (b.op === 'inbox') {
    const threads = {};
    for (const m of (await find('chatmsg')).sort((x, y) => x.at - y.at)) {
      const t = threads[m.uid] ||= { uid: m.uid, unread: 0 };
      Object.assign(t, { name: m.name, barcode: m.barcode, center: m.center, last: m.text.slice(0, 80), at: m.at });
      if (m.from === 's' && !m.seen) t.unread++;
    }
    return { threads: Object.values(threads).sort((x, y) => y.at - x.at), notices: (await find('notices')).sort((x, y) => y.at - x.at) };
  }
  if (b.op === 'unread') {
    if (adm) return { count: (await find('chatmsg', 'from', 's')).filter(m => !m.seen).length + (await find('notices')).length };
    return { count: (await find('chatmsg', 'uid', c.uid)).filter(m => m.from === 'd' && !m.seen).length };
  }

  // the rest works on one student: developers choose who, students only ever get themselves
  const uid = adm ? String(b.uid || '') : c.uid;
  const s = uid && await c.get('students', uid);

  if (b.op === 'chat_list') {
    if (!uid) deny();
    const list = (await find('chatmsg', 'uid', uid)).sort((x, y) => x.at - y.at);
    for (const m of list) if (!m.seen && m.from === (adm ? 's' : 'd')) { const { id, ...data } = m; await put(env, 'chatmsg', id, { ...data, seen: true }); }
    return { messages: list.slice(-200).map(m => ({ id: m.id, from: m.from, text: m.text, paper: m.paper, at: m.at })) };
  }
  if (!s) deny('Student not found.');

  if (b.op === 'chat_send') {
    const text = String(b.text || '').trim().slice(0, 1000);
    if (!text) deny('Write a message first.');
    if (!adm && (await find('chatmsg', 'uid', uid)).filter(m => m.from === 's' && !m.seen).length >= 20) deny('Please wait for a reply before sending more messages.');
    const p = b.pid ? await c.get('papers', String(b.pid)) : null, at = Date.now();
    await put(env, 'chatmsg', `${uid}_${at}_${Math.random().toString(36).slice(2, 7)}`,
      { uid, from: adm ? 'd' : 's', text, paper: p ? p.title : '', at, seen: false, name: s.fullName || '', barcode: s.barcode || '', center: s.center || '' });
    return { ok: true };
  }

  // center alerts: marks a developer saved under a center the student is not registered at
  if (adm) return { alert: null };
  const seen = new Set((await find('alertseen', 'uid', uid)).map(x => x.key));
  const wrong = (await find('marks', 'nic', skeyOf(s)))
    .filter(m => m.devAt && m.center && s.center && m.center !== s.center && !seen.has(m.pid + '|' + m.center))
    .sort((x, y) => y.devAt - x.devAt);

  if (b.op === 'centeralert') {
    const request = await c.get('changeRequests', uid);
    for (const m of wrong) {
      if (request && request.status === 'pending' && request.toCenter === m.center) continue;   // already asked for it
      const p = await c.get('papers', m.pid);
      if (p) return { alert: { pid: m.pid, title: p.title || '', center: m.center } };
    }
    return { alert: null };
  }
  const hit = wrong.find(m => m.pid === String(b.pid));
  if (!hit) return { ok: true };
  const p = await c.get('papers', hit.pid);
  await put(env, 'notices', `${uid}_${hit.pid}`, { uid, name: s.fullName || '', barcode: s.barcode || '', registered: s.center, markCenter: hit.center, title: (p && p.title) || '', at: Date.now() });
  for (const m of wrong.filter(x => x.center === hit.center)) await put(env, 'alertseen', `${uid}_${m.pid}_${m.center}`, { uid, key: m.pid + '|' + m.center });
  return { ok: true };
}

/* ---------- who may read what ---------- */
async function canRead(c, col, id, d) {
  switch (col) {
    case 'settings': return true;
    case 'nics': case 'barcodes':
      if (!c.signedIn) return false;
      if (d && d.uid === c.uid) return true;
      return (await c.isTeacher()) || (await c.isApprover());
    case 'pending':
      if (!c.signedIn) return false;
      if (await c.isApprover()) return true;
      return d ? await c.sameCenter(d.center) : await c.isTeacher();
    case 'payments': return (await c.isTeacher()) || (await c.isExaminer()) || (await c.isApprover());
    case 'admins': case 'teachers': case 'changeRequests': case 'examiners': case 'approvers':
      return c.signedIn && (c.uid === id || await c.isAdmin());
    case 'students':
      if (!c.signedIn) return false;
      if (c.uid === id) return true;
      if (await c.isApprover()) return true;
      return d ? await c.sameCenter(d.center) : await c.isTeacher();
    case 'papers':
      if (await c.isTeacher() || await c.isExaminer()) return true;
      return c.signedIn && (!d || d.published === true);
    case 'marks': {
      if (await c.isTeacher()) return true;
      if (!c.signedIn) return false;
      if (!d) return true;
      const s = await c.get('students', c.uid); if (!s || d.nic !== skeyOf(s)) return false;
      const p = await c.get('papers', d.pid); return !!p && p.published === true;
    }
    case 'attendance':
      return ((await c.isTeacher()) || (await c.isExaminer())) && (d ? await c.sameCenter(d.center) : true);
    case 'fileLists': {
      if (await c.isTeacher()) return true;
      if (!c.signedIn) return false;
      const s = await c.get('students', c.uid); return !!s && String(s.batch || '').split(' ')[0] === id;
    }
  }
  return false;
}

/* ---------- who may write what ---------- */
async function canWrite(c, col, id, ex, patch, final) {
  const isNew = !ex, adm = await c.isAdmin(), s = c.signedIn;
  const changed = Object.keys(patch).filter(k => JSON.stringify(patch[k]) !== JSON.stringify(ex && ex[k]));
  switch (col) {
    case 'admins': case 'fileLists': case 'settings': return adm;
    case 'examiners':
      if (adm) return true;
      if (!s || c.uid !== id) return false;
      if (isNew) return final.verified === false;
      // Examiner can update their own safe fields — never `verified`, `nic`, `center`, or `email`.
      return changed.every(k => ['nickname', 'fullName', 'gender', 'className', 'phone', 'mobile', 'school', 'whatsapp'].includes(k));
    case 'approvers':
      if (adm) return true;
      if (!s || c.uid !== id) return false;
      if (isNew) return final.verified === false;
      return changed.every(k => ['fullName', 'gender', 'mobile'].includes(k));
    case 'payments':
      if (adm) return true;
      return (await c.isApprover()) && final.paid === true
        && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(final.month || ''))
        && id === final.nic + '_' + final.month;
    case 'teachers':
      if (adm) return true;
      if (!s || c.uid !== id) return false;
      if (isNew) { if (final.verified !== false) return false; const reg = await c.get('settings', 'registration'); return !(reg && reg.teacherSignupOpen === false); }
      return (final.verified ?? false) === (ex.verified ?? false) && (final.nickname ?? '') === (ex.nickname ?? '');
    case 'students':
      if (adm) return true;
      if (isNew) {
        if (!(s && c.uid === id && final.verified === false && /^[A-Za-z0-9]{8}$/.test(String(final.barcode || '')))) return false;
        // a new account may not point at someone else's records
        const nic = String(final.nic || '').toUpperCase(), bc = String(final.barcode).toUpperCase();
        if (![nic, 'BC' + bc].includes(skeyOf(final))) return false;
        for (const [k, v] of [['nics', nic], ['barcodes', bc]]) { const o = v && await c.get(k, v); if (o && o.uid !== c.uid) return false; }
        return true;
      }
      if (s && c.uid === id && changed.every(k => ['mobile', 'whatsapp', 'school', 'payMethod'].includes(k))) return true;
      if (!(await c.isTeacher())) return false;
      return (await c.sameCenter(ex.center)) && (final.verified ?? false) === (ex.verified ?? false);
    case 'changeRequests': return adm || (s && c.uid === id && final.uid === c.uid && final.status === 'pending');
    case 'nics': case 'barcodes': return isNew && s && final.uid === c.uid;
    case 'pending': return await c.sameCenter(final.center || '');
    case 'papers': if (adm) return true; return !isNew && (await c.isTeacher()) && changed.every(k => k === 'published' || k === 'ranksPublished');
    case 'marks': return id === final.pid + '_' + final.nic && await c.sameCenter(final.center || '');
    case 'attendance': return id === final.pid + '_' + final.nic && await c.sameCenter(final.center || '');
  }
  return false;
}

/* ---------- who may delete what ---------- */
async function canDelete(c, col, id, ex) {
  const adm = await c.isAdmin();
  switch (col) {
    case 'admins': return adm && !(ex && ex.owner === true) && c.uid !== id;
    case 'students': return ex ? ((await c.isTeacher()) && await c.sameCenter(ex.center)) : false;
    case 'changeRequests': case 'papers': case 'fileLists': case 'settings': return adm;
    case 'teachers': return adm && c.uid !== id && !(await c.get('admins', id));
    case 'examiners': case 'approvers': return adm && c.uid !== id;
    case 'payments': return adm || await c.isApprover();
    case 'nics': case 'barcodes': return await c.isTeacher();
    case 'pending': {
      if (!c.signedIn) return false;
      if (!ex || adm) return true;
      if (await c.isTeacher()) return await c.sameCenter(ex.center);
      const me = await c.get('students', c.uid);   // sign-up: a student may clear only their own placeholder
      return !!me && [String(me.nic || ''), 'BC' + (me.barcode || '')].map(x => x.toUpperCase()).includes(id.toUpperCase());
    }
    case 'marks': return ex ? ((await c.isTeacher()) && await c.sameCenter(ex.center)) : c.signedIn;
    case 'attendance': return ex ? await c.sameCenter(ex.center) : ((await c.isTeacher()) || (await c.isExaminer()));
  }
  return false;
}

/* ---------- delete a Firebase login (needs the FIREBASE_SERVICE_ACCOUNT secret) ---------- */
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64s = s => b64(new TextEncoder().encode(s));
async function googleToken(env) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT), now = Math.floor(Date.now() / 1000);
  const head = b64s(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64s(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 }));
  const der = Uint8Array.from(atob(sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=' + head + '.' + claim + '.' + b64(sig) });
  const j = await r.json(); if (!j.access_token) throw new Error('Google refused the service account key');
  return j.access_token;
}
async function deleteLogin(env, uid) {
  const token = await googleToken(env);
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:delete`, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ localId: uid }) });
  if (!r.ok && r.status !== 400) throw new Error('Firebase answered HTTP ' + r.status);   // 400 = login already gone
}
const clean = d => { const o = {}; for (const [k, v] of Object.entries(d || {})) o[k] = (v && typeof v === 'object' && v.__ts) ? Date.now() : v; return o; };

/* ---------- request handler ---------- */
async function handle(b, uid, env, origin) {
  const c = ctxOf(env, uid), { op, col } = b; let id = b.id;
  if (op === 'signupcheck') return signupCheck(c, b);
  if (INBOX_OPS.includes(op)) return inboxOp(c, b);
  if (op === 'examinermarks') return examinerMarks(c, b);
  if (op === 'loginemail') return loginEmail(c, b, origin);
  if (op !== 'myranks' && op !== 'mymarks' && op !== 'deleteuser' && !COLS.includes(col)) deny('Unknown collection');

  if (op === 'get') {
    const d = await c.get(col, String(id));
    if (!(await canRead(c, col, String(id), d))) deny();
    return { data: d };
  }

  if (op === 'deleteuser') {
    if (!(await c.isAdmin())) deny();
    const target = String(b.uid || '');
    if (!target || target === c.uid || (await c.get('admins', target))) deny('Developers cannot be removed this way.');
    if ((await c.get('students', target)) || (await c.get('teachers', target)) || (await c.get('examiners', target)) || (await c.get('approvers', target))) deny('Remove the records first.');
    if (!env.FIREBASE_SERVICE_ACCOUNT) deny('FIREBASE_SERVICE_ACCOUNT is not set in Cloudflare.');
    try { await deleteLogin(env, target); } catch (e) { deny('Could not delete the Firebase login: ' + e.message); }
    return { ok: true };
  }

  if (op === 'myranks') {
    /* each student sees only their OWN rank, and only if they are in the top 150 of that paper across all centers (Online center ignored) */
    if (!c.signedIn) deny();
    const s = await c.get('students', c.uid); if (!s) deny();
    const key = skeyOf(s), batch = s.batch || '2027 A/L', ranks = {};
    const papers = (await env.DB.prepare("SELECT id,data FROM docs WHERE col='papers'").all()).results || [];
    for (const r of papers) {
      const p = JSON.parse(r.data);
      if (p.published !== true || p.ranksPublished !== true || (p.batch || '2027 A/L') !== batch) continue;
      const rows = ((await env.DB.prepare("SELECT data FROM docs WHERE col='marks' AND COALESCE(json_extract(data,'$.pid'),'')=?1").bind(r.id).all()).results || []).map(x => JSON.parse(x.data));
      const mine = rows.find(x => x.nic === key);
      if (!mine) { ranks[r.id] = null; continue; }
      const online = ONLINE_RE.test(s.center || '');
      const pool = rows.filter(x => ONLINE_RE.test(x.center || '') === online);
      const rank = 1 + pool.filter(x => x.mark > mine.mark).length;
      ranks[r.id] = (online || rank <= 150) ? rank : null;
    }
      return { ranks };
  }

  if (op === 'mymarks') {
    /* every mark this student has on a published paper in their batch,
       in ONE request — replaces the old per-paper getDoc loop */
    if (!c.signedIn) deny();
    const s = await c.get('students', c.uid);
    if (!s) deny();

    const batch = s.batch || '2027 A/L';

    // Aliases: a mark may have been stored under skey, NIC, barcode, or 'BC'+barcode
    // depending on when the record was created. Accept any of them.
    const aliases = new Set();
    const addA = v => { if (v) aliases.add(String(v).toUpperCase()); };
    addA(s.skey);
    addA(s.nic);
    addA(s.barcode);
    addA('BC' + (s.barcode || ''));

    // Only marks on published papers, same batch as the student
    const papers = (await env.DB.prepare("SELECT id,data FROM docs WHERE col='papers'").all()).results || [];
    const liveIds = new Set();
    for (const r of papers) {
      const p = JSON.parse(r.data);
      if (p.published === true && (p.batch || '2027 A/L') === batch) liveIds.add(r.id);
    }

    // Scan marks, resolve pid, and collect this student's scores
    const marks = {};
    const rows = (await env.DB.prepare("SELECT id,data FROM docs WHERE col='marks'").all()).results || [];
    for (const r of rows) {
      const m = JSON.parse(r.data);
      if (!aliases.has(String(m.nic || '').toUpperCase())) continue;

      // Resolve which paper this mark belongs to:
      //  • newer marks carry `pid`
      //  • older marks don't — their doc id is '<paperId>_<skey>', so split on '_'
      let pid = m.pid;
      if (!pid) {
        const idx = r.id.indexOf('_');
        if (idx > 0) pid = r.id.slice(0, idx);
      }
      if (!pid || !liveIds.has(pid)) continue;

      marks[pid] = m.mark;
    }
    return { marks };
  }

  if (op === 'list') {
    let wh = (b.where || []).filter(w => w.op === '==' && /^\w+$/.test(w.f));
    const only = (f, v) => { wh = [...wh.filter(w => w.f !== f), { f, op: '==', v }]; };
    if (col === 'students') {
      if (!(await c.isAdmin())) {
        if (await c.isTeacher()) only('center', (await c.teacher()).center || '');
        else if (await c.isExaminer()) only('center', (await c.examiner()).center || '');
        else if (await c.isApprover()) { /* approvers see every center */ }
        else deny();
      }
    } else if (col === 'pending') {
      if (!(await c.isAdmin())) { if (!(await c.isTeacher())) deny(); only('center', (await c.teacher()).center || ''); }
    } else if (col === 'papers') {
      if (!(await c.isTeacher()) && !(await c.isExaminer())) { if (!c.signedIn) deny(); only('published', true); }
    } else if (col === 'marks' || col === 'fileLists') {
      if (!(await c.isTeacher())) deny();
    } else if (col === 'attendance') {
      if (!(await c.isTeacher()) && !(await c.isExaminer())) deny();
      if (!(await c.isAdmin())) {
        if (await c.isTeacher()) only('center', (await c.teacher()).center || '');
        else only('center', (await c.examiner()).center || '');
      }
    } else if (col === 'payments') {
      if (!(await c.isAdmin()) && !(await c.isApprover())) deny();
    } else if (['admins', 'teachers', 'changeRequests', 'nics', 'barcodes', 'examiners', 'approvers'].includes(col)) {
      if (!(await c.isAdmin())) deny();
    } else deny();
    const params = [col]; let sql = 'SELECT id,data FROM docs WHERE col=?1';
    wh.forEach(w => { params.push(w.v === true ? 1 : w.v === false ? 0 : w.v); sql += ` AND COALESCE(json_extract(data,'$.${w.f}'),'')=?${params.length}`; });
    const r = await env.DB.prepare(sql).bind(...params).all();
    return { docs: (r.results || []).map(x => ({ id: x.id, data: JSON.parse(x.data) })) };
  }

  if (op === 'set' || op === 'update' || op === 'add') {
    if (op === 'add') id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
    id = String(id);
    const ex = await c.get(col, id), patch = clean(b.data);
    if (op === 'update' && !ex) throw new Missing('No such record.');
    const final = (op === 'update' || (op === 'set' && b.merge)) ? { ...(ex || {}), ...patch } : patch;
    if (JSON.stringify(final).length > 200000) deny('Record too large.');
    if (!(await canWrite(c, col, id, ex, patch, final))) deny();
    if (col === 'marks') { if (await c.isAdmin()) final.devAt = Date.now(); }   // triggers the student's center check
    await put(env, col, id, final);
    // a renamed student: carry the new name to their saved marks, attendance and payments
    if ((col === 'students' || col === 'pending') && ex && final.fullName && final.fullName !== ex.fullName)
      await env.DB.prepare("UPDATE docs SET data=json_set(data,'$.name',?1) WHERE col IN ('marks','attendance','payments') AND json_extract(data,'$.nic')=?2")
        .bind(String(final.fullName), col === 'students' ? skeyOf(final) : id).run();
    return { id };
  }

  if (op === 'delete') {
    id = String(id);
    const ex = await c.get(col, id);
    if (!(await canDelete(c, col, id, ex))) deny();
    await env.DB.prepare('DELETE FROM docs WHERE col=?1 AND id=?2').bind(col, id).run();
    return { ok: true };
  }

  deny('Unknown operation');
}

const worker = {
  async fetch(req, env) {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
    let b; try { b = await req.json(); } catch { return json({ error: 'Bad request' }, 400); }
    let uid = null; const a = req.headers.get('Authorization') || '';
    if (a.startsWith('Bearer ')) { try { uid = await verify(a.slice(7), env.FIREBASE_PROJECT_ID); } catch { return json({ error: 'Please log in again.', code: 'unauthenticated' }, 401); } }
    try { return json(await handle(b, uid, env, new URL(req.url).origin)); }
    catch (e) {
      if (e instanceof Deny) return json({ error: e.message || 'You do not have permission to do that.', code: 'permission-denied' }, 403);
      if (e instanceof Missing) return json({ error: e.message, code: 'not-found' }, 404);
      return json({ error: 'Server error', code: 'internal' }, 500);
    }
  }
};

export const onRequest = ({ request, env }) => worker.fetch(request, env);
