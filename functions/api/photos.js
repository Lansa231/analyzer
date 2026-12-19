/* Toplist photos API — Cloudflare Pages Function, route: /api/photos
   FREE VERSION: no R2 and no card needed. Photos are stored in your existing D1 database (`docs` table):
     col 'photos'    -> one small record per photo (batch, size, caption, ...)
     col 'photodata' -> the image itself, cut into pieces of ~500 KB (D1 rows are limited to 2 MB)
   api.js never exposes these two collections, so nothing else can read or change them.
   Bindings needed: DB and FIREBASE_PROJECT_ID (both already set). Nothing new to add.
   Save this file as  functions/api/photos.js  in your GitHub repo. api.js is NOT changed.

   GET    /api/photos?batch=2027%20A/L   -> list (students always get their OWN batch only)
   GET    /api/photos?file=<key>         -> the image itself (unguessable key, cached by the browser)
   POST   /api/photos                    -> upload (developers only, multipart: file, batch, caption, w, h)
   DELETE /api/photos?id=<id>            -> remove (developers only) */

const MAX_STORED = 1.5 * 1024 * 1024;   // the browser shrinks photos to fit this before uploading
const CHUNK = 500000;                   // characters of base64 per D1 row

class Deny extends Error { constructor(m, status = 403) { super(m); this.status = status; } }

/* ---------- Firebase login token check (same logic as api.js) ---------- */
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
async function authUid(req, env) {
  const a = req.headers.get('Authorization') || '';
  if (!a.startsWith('Bearer ')) return null;
  try { return await verify(a.slice(7), env.FIREBASE_PROJECT_ID); } catch { return null; }
}

/* ---------- helpers ---------- */
const getRow = async (env, col, id) => {
  const r = await env.DB.prepare('SELECT data FROM docs WHERE col=?1 AND id=?2').bind(col, id).first();
  return r ? JSON.parse(r.data) : null;
};
const isAdmin = (env, uid) => getRow(env, 'admins', uid).then(Boolean);
const partId = (key, i) => key + '_' + String(i).padStart(2, '0');

function toBase64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

/* Look at the first bytes of the file so nobody can upload a disguised page or script. */
function sniff(b) {
  if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/* ---------- actions ---------- */
async function sendFile(env, key) {
  if (!/^[a-f0-9]{32}$/.test(key || '')) throw new Deny('Not found.', 404);
  const r = await env.DB.prepare("SELECT data FROM docs WHERE col='photodata' AND id GLOB ?1 ORDER BY id").bind(key + '_*').all();
  const rows = r.results || [];
  if (!rows.length) throw new Deny('Not found.', 404);
  let type = 'application/octet-stream', bin = '';
  for (const x of rows) { const o = JSON.parse(x.data); type = o.t || type; bin += atob(o.d); }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Response(out, { headers: {
    'Content-Type': type,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Disposition': 'inline'
  } });
}

async function list(env, uid, batchParam) {
  let batch;
  const teacher = await getRow(env, 'teachers', uid);
  if ((await isAdmin(env, uid)) || (teacher && teacher.verified === true)) batch = batchParam;   // staff may pick any batch
  else {
    const s = await getRow(env, 'students', uid);                                                  // students: own batch only
    if (!s) throw new Deny('You do not have permission to see these photos.');
    batch = s.batch || '2027 A/L';
  }
  if (!batch) throw new Deny('Choose a batch.', 400);
  const r = await env.DB.prepare("SELECT id,data FROM docs WHERE col='photos' AND json_extract(data,'$.batch')=?1").bind(batch).all();
  const photos = (r.results || []).map(x => ({ id: x.id, ...JSON.parse(x.data) })).sort((a, b) => (b.at || 0) - (a.at || 0));
  return { photos };
}

async function upload(req, env, uid) {
  if (!(await isAdmin(env, uid))) throw new Deny('Only developers can upload photos.');
  if (Number(req.headers.get('content-length') || 0) > MAX_STORED + 300 * 1024) throw new Deny('That photo is too large (limit 1.5 MB after shrinking).', 413);
  const form = await req.formData();
  const f = form.get('file'), batch = String(form.get('batch') || '').trim();
  if (!f || typeof f === 'string') throw new Deny('No photo was received.', 400);
  if (!/^[\w\s\/.-]{1,30}$/.test(batch)) throw new Deny('Choose a batch.', 400);
  if (f.size > MAX_STORED) throw new Deny('That photo is too large (limit 1.5 MB after shrinking).', 413);
  const buf = await f.arrayBuffer();
  const type = sniff(new Uint8Array(buf, 0, Math.min(16, buf.byteLength)));
  if (!type) throw new Deny('Only JPG, PNG, WEBP or GIF photos are allowed.', 415);

  const key = crypto.randomUUID().replace(/-/g, '');                 // 32 hex, unguessable
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 20);
  const dim = v => { const n = parseInt(v, 10); return n > 0 && n <= 30000 ? n : 0; };
  const b64 = toBase64(buf);
  const parts = [];
  for (let i = 0; i < b64.length; i += CHUNK) parts.push(b64.slice(i, i + CHUNK));
  const rec = {
    batch, key, type, size: f.size,
    w: dim(form.get('w')), h: dim(form.get('h')),
    caption: String(form.get('caption') || '').slice(0, 80),
    byUid: uid, at: Date.now()
  };
  const ins = 'INSERT INTO docs(col,id,data) VALUES(?1,?2,?3)';
  await env.DB.batch([   // all-or-nothing: no half-saved photos
    ...parts.map((c, i) => env.DB.prepare(ins).bind('photodata', partId(key, i), JSON.stringify({ t: type, d: c }))),
    env.DB.prepare(ins).bind('photos', id, JSON.stringify(rec))
  ]);
  return { id };
}

async function remove(env, uid, id) {
  if (!(await isAdmin(env, uid))) throw new Deny('Only developers can remove photos.');
  if (!/^[a-f0-9]{20}$/.test(id || '')) throw new Deny('Bad photo id.', 400);
  const row = await getRow(env, 'photos', id);
  if (!row) throw new Deny('Photo not found.', 404);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM docs WHERE col='photodata' AND id GLOB ?1").bind(row.key + '_*'),
    env.DB.prepare("DELETE FROM docs WHERE col='photos' AND id=?1").bind(id)
  ]);
  return { ok: true };
}

/* ---------- entry point ---------- */
export async function onRequest({ request, env }) {
  const url = new URL(request.url), method = request.method;
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  try {
    if (method === 'GET' && url.searchParams.has('file')) return await sendFile(env, url.searchParams.get('file'));
    const uid = await authUid(request, env);
    if (!uid) throw new Deny('Please log in again.', 401);
    if (method === 'GET') return json(await list(env, uid, url.searchParams.get('batch')));
    if (method === 'POST') return json(await upload(request, env, uid));
    if (method === 'DELETE') return json(await remove(env, uid, url.searchParams.get('id')));
    return json({ error: 'Method not allowed' }, 405);
  } catch (e) {
    if (e instanceof Deny) return json({ error: e.message }, e.status);
    return json({ error: 'Server error' }, 500);
  }
}
