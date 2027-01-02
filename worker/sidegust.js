// ---- Sidegust (halewoodsystems.com/sidegust/): morning route check by email ----
// A driver or dispatcher saves a route + usual departure time. One hour before departure the worker plans
// the truck route (Valhalla, FOSSGIS), reads the hourly forecast along it (Open-Meteo) and emails the result.
// Double opt-in, max 5 routes per email, unsubscribe link in every email.
const APP = 'https://sidegust.com/app/';
// Gumroad product id of Sidegust Pro (empty until the product exists; then licence keys activate Pro)
export const SG_PID = 'p9H3PtsSvedUBHEr7omORQ==';
// Gumroad product id of Sidegust Fleet (company plan per number of vehicles)
export const SG_FPID = 'YOLIosu_VCuhhH2K1LwZ4g==';
// Gumroad product id of Sidegust Car (private drivers, €2.40/month): same rights as Pro
export const SG_CPID = 'tFX_0akunragfIvWupUPQQ==';
// owner accounts: always full Pro
const OWNERS = ['halewoodsystems@gmail.com', 'thomaslipknot1@gmail.com'];
// early testers (Jan 2027): SHA-256 of personal keys that give Pro for good; each key works for one account
const VIP_KEYS = [
  '59f166f98c840e59eb8e71150dbdc557de5c8f1e25561a6aaed67072bbe77e84',
  '3f6253c2cf135e3470389cd0d67d8b57e220e83ca9308ef920fd12bdf1230fb0',
  'e592935ad09a7c3954e8cb9a21215cb0beb580e1c09d61f056b6f008a14f74d1',
  'eda3ce9fbcd7b6306602de5634d86013d997a8fbde36ea74ca508a86be8baca1',
  'cadbf708d3b552714e7bcfd9dca98863bbd21e3c9017c2fe150a4012ad113f6e',
  '987f3f5f7cf887f76c66635c9af75b8555abe9ed03275fae97a9bbb04e749549',
  'c0e6ad82eb83aca02986f1cf42e8e3d104a9e57cc50f879f40ce3f9d839ea866',
  '733989f48602e39d9daa008d79e3e827aca7de17b68d2c7110575d7c03fdce4f',
  '2acb9c796d1ca9dcedf8e4413e49a394644f99eab17f2f827144700f7617ec98',
  'd121f3d72d8c50d4400fee341feeecc88c6883dcd4b22f411f5d8562cd8ad38d',
  'a617ac96ee506a557f692c88b0de4bc741bbfd84b0b3c3d87f94da9dd887d749',
  'fcda407c7e754dbf50bd4c14d6cd23b39db4e10d8b8d79e1d7745e4fcf90ddb6',
];

export class Sidegust {
  constructor(ctx) {
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS r(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, nm TEXT, f TEXT, t TEXT, load TEXT, h REAL, w REAL, dep TEXT, tzo INTEGER, days TEXT, tok TEXT UNIQUE, ok INTEGER DEFAULT 0, lastday TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, n INTEGER, win INTEGER);
      CREATE TABLE IF NOT EXISTS u(email TEXT PRIMARY KEY, created INTEGER, trial_end INTEGER, pro_key TEXT, pro_ok INTEGER DEFAULT 0, routes TEXT, uday TEXT, un INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS code(email TEXT PRIMARY KEY, code TEXT, exp INTEGER, tries INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sess(id TEXT PRIMARY KEY, email TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS vip(h TEXT PRIMARY KEY, email TEXT);`);
    try { this.sql.exec('ALTER TABLE u ADD COLUMN pw TEXT'); } catch (e) {}
    try { this.sql.exec('ALTER TABLE code ADD COLUMN pw TEXT'); } catch (e) {}
    for (const c of ["u ADD COLUMN kind TEXT DEFAULT 'driver'", 'u ADD COLUMN fleet TEXT', 'u ADD COLUMN frep TEXT', 'u ADD COLUMN fday TEXT', 'code ADD COLUMN kind TEXT', 'u ADD COLUMN fmax INTEGER DEFAULT 0', 'u ADD COLUMN fkey TEXT']) { try { this.sql.exec('ALTER TABLE ' + c); } catch (e) {} }
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tok(tk TEXT PRIMARY KEY, email TEXT, vid TEXT);
      CREATE TABLE IF NOT EXISTS pos(tk TEXT PRIMARY KEY, lat REAL, lon REAL, spd REAL, hd REAL, at INTEGER);`);
  }
  who(id) { const r = this.sql.exec('SELECT email FROM sess WHERE id=?', String(id || '')).toArray()[0]; return r ? this.sql.exec('SELECT * FROM u WHERE email=?', r.email).toArray()[0] : null; }
  state(u) { const now = Date.now(), own = OWNERS.includes(u.email), trial = u.trial_end > now; return { ok: true, email: u.email, trialEnd: u.trial_end, trial: trial && !own, pro: !!u.pro_ok || own, active: !!u.pro_ok || own || trial, kind: u.kind || 'driver', fleet: JSON.parse(u.fleet || '[]'), frep: JSON.parse(u.frep || 'null'), routes: JSON.parse(u.routes || '[]'), fleetPlan: own ? 100 : (u.fmax || 0), fleetMax: own ? 100 : u.fmax ? u.fmax : trial ? 25 : 1 }; }
  limit(k, max, win) {
    const now = Date.now(), r = this.sql.exec('SELECT n,win FROM rl WHERE k=?', k).toArray()[0];
    if (!r || now - r.win > win) { this.sql.exec('INSERT OR REPLACE INTO rl(k,n,win) VALUES(?,?,?)', k, 1, now); return true; }
    if (r.n >= max) return false; this.sql.exec('UPDATE rl SET n=n+1 WHERE k=?', k); return true;
  }
  async fetch(req) {
    const op = new URL(req.url).pathname.split('/').pop(), b = await req.json().catch(() => ({})), now = Date.now();
    const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
    if (op === 'new') {
      const e = String(b.email || '').trim().toLowerCase(), pt = p => p && isFinite(+p.lat) && isFinite(+p.lon) ? { lat: +(+p.lat).toFixed(4), lon: +(+p.lon).toFixed(4), name: String(p.name || '').slice(0, 80) } : null;
      const f = pt(b.f), t = pt(b.t), dep = /^\d{2}:\d{2}$/.test(String(b.dep)) ? String(b.dep) : null;
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(e) || !f || !t || !dep) return json({ ok: false, error: 'bad' }, 400);
      if (!this.limit('ip:' + (b.ip || '?'), 6, 864e5) || !this.limit('em:' + e, 6, 864e5)) return json({ ok: false, error: 'slow' }, 429);
      if (this.sql.exec('SELECT COUNT(*) n FROM r WHERE email=? AND ok=1', e).toArray()[0].n >= 5) return json({ ok: false, error: 'max' }, 400);
      const tok = crypto.randomUUID().replace(/-/g, '');
      this.sql.exec('INSERT INTO r(email,nm,f,t,load,h,w,dep,tzo,days,tok,at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', e, String(b.nm || '').slice(0, 80) || `${f.name.split(',')[0]} → ${t.name.split(',')[0]}`,
        JSON.stringify(f), JSON.stringify(t), ['loaded', 'car', 'van', 'bus', 'moto'].includes(b.load) ? b.load : 'empty', Math.min(5, Math.max(2, +b.h || 4)), Math.min(60, Math.max(3, +b.w || 40)), dep, Math.max(-840, Math.min(840, Math.round(+b.tzo || 0))), b.days === 'wd' ? 'wd' : 'all', tok, now);
      this.sql.exec('DELETE FROM r WHERE ok=0 AND at<?', now - 3 * 864e5);
      return json({ ok: true, tok, email: e });
    }
    if (op === 'lstart') { const e = String(b.email || '').trim().toLowerCase();
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(e)) return json({ ok: false, error: 'bad' }, 400);
      if (!this.limit('lip:' + (b.ip || '?'), 10, 36e5) || !this.limit('lem:' + e, 5, 36e5)) return json({ ok: false, error: 'slow' }, 429);
      const c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      this.sql.exec('INSERT OR REPLACE INTO code(email,code,exp,tries) VALUES(?,?,?,0)', e, c, now + 15 * 6e4); return json({ ok: true, email: e, code: c }); }
    if (op === 'lfinish') { const e = String(b.email || '').trim().toLowerCase(), r = this.sql.exec('SELECT * FROM code WHERE email=?', e).toArray()[0];
      if (!r || r.exp < now || r.tries >= 5) return json({ ok: false, error: 'expired' }, 400);
      if (String(b.code || '').trim() !== r.code) { this.sql.exec('UPDATE code SET tries=tries+1 WHERE email=?', e); return json({ ok: false, error: 'wrong' }, 400); }
      this.sql.exec('DELETE FROM code WHERE email=?', e);
      if (!this.sql.exec('SELECT email FROM u WHERE email=?', e).toArray()[0]) this.sql.exec('INSERT INTO u(email,created,trial_end) VALUES(?,?,?)', e, now, now + 14 * 864e5);
      const id = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      this.sql.exec('INSERT INTO sess(id,email,at) VALUES(?,?,?)', id, e, now); return json({ ...this.state(this.sql.exec('SELECT * FROM u WHERE email=?', e).toArray()[0]), session: id }); }
    if (op === 'pstart') { // sign up or reset password: keep the new password hash until the emailed code is entered
      const e = String(b.email || '').trim().toLowerCase(), pw = String(b.password || '');
      if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(e)) return json({ ok: false, error: 'bad' }, 400);
      if (pw.length < 8 || pw.length > 200) return json({ ok: false, error: 'short' }, 400);
      const ex = this.sql.exec('SELECT pw FROM u WHERE email=?', e).toArray()[0];
      if (b.mode === 'signup' && ex && ex.pw) return json({ ok: false, error: 'exists' }, 400);
      if (!this.limit('lip:' + (b.ip || '?'), 10, 36e5) || !this.limit('lem:' + e, 5, 36e5)) return json({ ok: false, error: 'slow' }, 429);
      const c = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
      this.sql.exec('INSERT OR REPLACE INTO code(email,code,exp,tries,pw,kind) VALUES(?,?,?,0,?,?)', e, c, now + 15 * 6e4, await pwHash(pw), b.kind === 'company' ? 'company' : null); return json({ ok: true, email: e, code: c }); }
    if (op === 'pfinish') { const e = String(b.email || '').trim().toLowerCase(), r = this.sql.exec('SELECT * FROM code WHERE email=?', e).toArray()[0];
      if (!r || r.exp < now || r.tries >= 5 || !r.pw) return json({ ok: false, error: 'expired' }, 400);
      if (String(b.code || '').trim() !== r.code) { this.sql.exec('UPDATE code SET tries=tries+1 WHERE email=?', e); return json({ ok: false, error: 'wrong' }, 400); }
      this.sql.exec('DELETE FROM code WHERE email=?', e);
      if (!this.sql.exec('SELECT email FROM u WHERE email=?', e).toArray()[0]) this.sql.exec('INSERT INTO u(email,created,trial_end) VALUES(?,?,?)', e, now, now + 14 * 864e5);
      this.sql.exec('UPDATE u SET pw=? WHERE email=?', r.pw, e); if (r.kind) this.sql.exec('UPDATE u SET kind=? WHERE email=?', r.kind, e); this.sql.exec('DELETE FROM sess WHERE email=?', e);
      const id = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      this.sql.exec('INSERT INTO sess(id,email,at) VALUES(?,?,?)', id, e, now); return json({ ...this.state(this.sql.exec('SELECT * FROM u WHERE email=?', e).toArray()[0]), session: id }); }
    if (op === 'plogin') { const e = String(b.email || '').trim().toLowerCase();
      if (!this.limit('pl:' + e, 8, 9e5) || !this.limit('plip:' + (b.ip || '?'), 30, 9e5)) return json({ ok: false, error: 'slow' }, 429);
      const u = this.sql.exec('SELECT * FROM u WHERE email=?', e).toArray()[0];
      if (!u || !u.pw || !(await pwCheck(String(b.password || ''), u.pw))) return json({ ok: false, error: 'wrong' }, 400);
      const id = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      this.sql.exec('INSERT INTO sess(id,email,at) VALUES(?,?,?)', id, e, now); return json({ ...this.state(u), session: id }); }
    if (op === 'askok') { const u = this.who(b.session); if (!u) return json({ ok: false, error: 'login' }); const st = this.state(u);
      return json({ ok: this.limit('ask:' + u.email, st.active ? 150 : 10, 864e5), error: 'limit' }); }
    if (op === 'setkind') { const u = this.who(b.session); if (!u) return json({ ok: false }, 401); this.sql.exec('UPDATE u SET kind=? WHERE email=?', b.kind === 'company' ? 'company' : 'driver', u.email); return json(this.state(this.sql.exec('SELECT * FROM u WHERE email=?', u.email).toArray()[0])); }
    if (op === 'fleet') { const u = this.who(b.session); if (!u) return json({ ok: false }, 401);
      if (Array.isArray(b.fleet)) { const mx = this.state(u).fleetMax, F = b.fleet.slice(0, mx), t = JSON.stringify(F);
        if (t.length < 200000) { this.sql.exec('UPDATE u SET fleet=? WHERE email=?', t, u.email); this.sql.exec('DELETE FROM tok WHERE email=?', u.email);
          for (const v of F) if (v && /^[a-z0-9]{16,40}$/.test(String(v.tk || ''))) this.sql.exec('INSERT OR REPLACE INTO tok(tk,email,vid) VALUES(?,?,?)', v.tk, u.email, String(v.id || '').slice(0, 30)); } }
      if (b.frep !== undefined) this.sql.exec('UPDATE u SET frep=? WHERE email=?', b.frep && /^\d{2}:\d{2}$/.test(String(b.frep.t)) ? JSON.stringify({ t: b.frep.t, tzo: Math.round(+b.frep.tzo || 0), wd: !!b.frep.wd }) : null, u.email);
      return json(this.state(this.sql.exec('SELECT * FROM u WHERE email=?', u.email).toArray()[0])); }
    if (op === 'reports') return json({ u: this.sql.exec("SELECT email, fleet, frep, fday, pro_ok, fmax, trial_end FROM u WHERE kind='company' AND frep IS NOT NULL AND fleet IS NOT NULL").toArray() });
    if (op === 'repmark') { this.sql.exec('UPDATE u SET fday=? WHERE email=?', String(b.day), String(b.email)); return json({ ok: true }); }
    if (op === 'pos') { const tk = String(b.tk || ''), la = +b.lat, lo = +b.lon; if (!/^[a-z0-9]{16,40}$/.test(tk) || !isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return json({ ok: false }, 400);
      if (!this.sql.exec('SELECT tk FROM tok WHERE tk=?', tk).toArray()[0]) return json({ ok: false, error: 'off' }, 404);
      if (!this.limit('pos:' + tk, 1, 15e3)) return json({ ok: true, slow: true });
      this.sql.exec('INSERT OR REPLACE INTO pos(tk,lat,lon,spd,hd,at) VALUES(?,?,?,?,?,?)', tk, +la.toFixed(5), +lo.toFixed(5), isFinite(+b.spd) ? Math.round(+b.spd) : null, isFinite(+b.hd) ? Math.round(+b.hd) : null, now);
      this.sql.exec('DELETE FROM pos WHERE at<?', now - 864e5); return json({ ok: true }); }
    if (op === 'positions') { const u = this.who(b.session); if (!u) return json({ ok: false }, 401);
      return json({ ok: true, p: this.sql.exec('SELECT tok.vid, pos.lat, pos.lon, pos.spd, pos.hd, pos.at FROM pos JOIN tok ON tok.tk=pos.tk WHERE tok.email=? AND pos.at>?', u.email, now - 864e5).toArray() }); }
    if (op === 'setfleetplan') { this.sql.exec('UPDATE u SET fkey=?, fmax=? WHERE email=?', String(b.key || ''), b.ok ? Math.max(1, Math.min(100, +b.max || 5)) : 0, String(b.email || '')); return json({ ok: true }); }
    if (op === 'fleetacct') { const u = this.who(b.session); return u ? json({ ok: true, email: u.email, key: u.fkey }) : json({ ok: false }, 401); }
    if (op === 'me') { const u = this.who(b.session); return u ? json(this.state(u)) : json({ ok: false }, 401); }
    if (op === 'logout') { this.sql.exec('DELETE FROM sess WHERE id=?', String(b.session || '')); return json({ ok: true }); }
    if (op === 'use') { const u = this.who(b.session); if (!u) return json({ ok: false }, 401); const st = this.state(u); if (st.active) return json({ ok: true, allowed: true });
      if (u.fmax) return json({ ok: true, allowed: true });
      const day = new Date().toISOString().slice(0, 10), n = u.uday === day ? u.un : 0; if (n >= 1) return json({ ok: true, allowed: false });
      this.sql.exec('UPDATE u SET uday=?, un=? WHERE email=?', day, n + 1, u.email); return json({ ok: true, allowed: true, left: 0 }); }
    if (op === 'routes') { const u = this.who(b.session); if (!u) return json({ ok: false }, 401); if (Array.isArray(b.routes)) { const t = JSON.stringify(b.routes.slice(0, 50)); if (t.length < 60000) this.sql.exec('UPDATE u SET routes=? WHERE email=?', t, u.email); } return json({ ok: true, routes: JSON.parse(this.sql.exec('SELECT routes FROM u WHERE email=?', u.email).toArray()[0].routes || '[]') }); }
    if (op === 'vipuse') { this.sql.exec('INSERT OR IGNORE INTO vip(h,email) VALUES(?,?)', String(b.h), String(b.email)); return json({ ok: this.sql.exec('SELECT email FROM vip WHERE h=?', String(b.h)).toArray()[0].email === b.email }); }
    if (op === 'setpro') { this.sql.exec('UPDATE u SET pro_key=?, pro_ok=? WHERE email=?', String(b.key || ''), b.ok ? 1 : 0, String(b.email || '')); return json({ ok: true }); }
    if (op === 'acct') { const u = this.who(b.session); return u ? json({ ok: true, email: u.email, key: u.pro_key }) : json({ ok: false }, 401); }
    if (op === 'confirm') { const r = this.sql.exec('SELECT id FROM r WHERE tok=?', String(b.tok || '')).toArray()[0]; if (!r) return json({ ok: false }); this.sql.exec('UPDATE r SET ok=1 WHERE id=?', r.id); return json({ ok: true }); }
    if (op === 'off') { this.sql.exec('DELETE FROM r WHERE tok=?', String(b.tok || '')); return json({ ok: true }); }
    if (op === 'list') return json({ r: this.sql.exec('SELECT r.* FROM r JOIN u ON u.email=r.email WHERE r.ok=1 AND (u.pro_ok=1 OR u.trial_end>? OR u.email IN (?,?)) ORDER BY r.id LIMIT 1000', now, ...OWNERS).toArray() });
    if (op === 'mark') { this.sql.exec('UPDATE r SET lastday=? WHERE id=?', String(b.day), +b.id); return json({ ok: true }); }
    return json({ ok: false }, 404);
  }
}
const enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function pwDerive(pw, salt) { const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']); return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 10000 }, k, 256)); }
async function pwHash(pw) { const salt = hex(crypto.getRandomValues(new Uint8Array(16))); return 'p1:' + salt + ':' + await pwDerive(pw, salt); }
async function pwCheck(pw, st) { const [, salt, h] = String(st).split(':'); if (!salt || !h) return false; const d = await pwDerive(pw, salt); let x = 0; for (let i = 0; i < h.length; i++) x |= h.charCodeAt(i) ^ d.charCodeAt(i); return x === 0 && d.length === h.length; }
const sgDO = (env, op, body) => env.SIDEGUST.get(env.SIDEGUST.idFromName('sidegust')).fetch('https://sg/' + op, { method: 'POST', body: JSON.stringify(body || {}) }).then(r => r.json());

async function send(env, to, subject, text, domain) {
  if (!env.RESEND_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.RESEND_KEY).trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `Sidegust <noreply@${domain}>`, to: [to], subject, text, reply_to: `support@${domain}` }) }).catch(() => null);
  return !!(r && r.ok);
}

export async function sgApi(req, env, url, cors, apiBase, domain) {
  const op = url.pathname.split('/').pop();
  const page = m => new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Sidegust</title><body style="font-family:system-ui;background:#0b0f14;color:#e8edf3;display:grid;place-items:center;min-height:90vh;text-align:center;padding:20px"><div><div style="font-size:22px;font-weight:800;margin-bottom:10px">Sidegust</div><p>${m}</p><p><a style="color:#ffb020" href="${APP}">Open Sidegust</a></p></div>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  const J = (o, st = 200) => cors(req, new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
  if (op === 'ask') { if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 })); return sgAsk(req, env, J); }
  if (op === 'pos' || op === 'positions') { if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 })); if (req.method !== 'POST') return J({ ok: false }, 405);
    const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); const r = await sgDO(env, op, b); return J(r, r.ok === false ? (op === 'pos' ? 404 : 401) : 200); }
  if (op === 'fleetpro') { if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 })); if (req.method !== 'POST') return J({ ok: false }, 405);
    const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); const a = await sgDO(env, 'fleetacct', b); if (!a.ok) return J(a, 401);
    if (!SG_FPID) return J({ ok: false, error: 'soon' }, 400);
    const key = String(b.key || a.key || '').trim(); if (!key) return J({ ok: false, error: 'nokey' }, 400);
    const r = await fleetVerify(key); if (!r) return J({ ok: false, error: 'net' }, 502);
    await sgDO(env, 'setfleetplan', { email: a.email, key, ok: r.ok, max: r.max }); return J({ ok: r.ok, max: r.max, error: r.ok ? undefined : 'invalid' }, r.ok ? 200 : 400); }
  if (op === 'setkind' || op === 'fleet') { if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 })); const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); const r = await sgDO(env, op, b); return J(r, r.ok === false ? 401 : 200); }
  if (['login', 'verify', 'signup', 'reset', 'confirmcode', 'signin', 'me', 'logout', 'use', 'routes', 'pro'].includes(op)) {
    if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }));
    if (req.method !== 'POST') return J({ ok: false }, 405);
    const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); b.ip = req.headers.get('CF-Connecting-IP') || '?';
    if (op === 'login') { const r = await sgDO(env, 'lstart', b); if (!r.ok) return J(r, r.error === 'slow' ? 429 : 400);
      const sent = await send(env, r.email, `Your Sidegust code: ${r.code}`, `Your Sidegust sign-in code is:\n\n${r.code}\n\nIt works for 15 minutes. If you did not ask for it, ignore this email.\n\nSidegust · Halewood Systems`, domain);
      return J({ ok: sent }); }
    if (op === 'signup' || op === 'reset') { const r = await sgDO(env, 'pstart', { ...b, mode: op }); if (!r.ok) return J(r, r.error === 'slow' ? 429 : 400);
      const sent = await send(env, r.email, `Your Sidegust code: ${r.code}`, `Your Sidegust ${op === 'signup' ? 'confirmation' : 'password reset'} code is:\n\n${r.code}\n\nIt works for 15 minutes. If you did not ask for it, ignore this email.\n\nSidegust · Halewood Systems`, domain);
      return J({ ok: sent }); }
    if (op === 'confirmcode') { const r = await sgDO(env, 'pfinish', b); return J(r, r.ok ? 200 : 400); }
    if (op === 'signin') { const r = await sgDO(env, 'plogin', b); return J(r, r.ok ? 200 : (r.error === 'slow' ? 429 : 400)); }
    if (op === 'verify') { const r = await sgDO(env, 'lfinish', b); return J(r, r.ok ? 200 : 400); }
    if (op === 'pro') { const a = await sgDO(env, 'acct', b); if (!a.ok) return J(a, 401);
      if (!SG_PID) return J({ ok: false, error: 'soon' }, 400);
      const key = String(b.key || a.key || '').trim(); if (!key) return J({ ok: false, error: 'nokey' }, 400);
      const vh = hex(await crypto.subtle.digest('SHA-256', enc.encode(key.toUpperCase())));
      if (VIP_KEYS.includes(vh)) { const g = await sgDO(env, 'vipuse', { h: vh, email: a.email }); if (g.ok) await sgDO(env, 'setpro', { email: a.email, key, ok: true }); return J({ ok: g.ok, error: g.ok ? undefined : 'used' }, g.ok ? 200 : 400); }
      let v = null; for (const pid of [SG_PID, SG_CPID]) { v = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: pid, license_key: key, increment_uses_count: 'false' }) }).then(r => r.json()).catch(() => null); if (v && v.success) break; }
      if (!v) return J({ ok: false, error: 'net' }, 502);
      const p = v.purchase || {}, ok = !!(v.success && !p.refunded && !p.chargebacked && !p.disputed && !p.subscription_ended_at && !p.subscription_failed_at && !p.subscription_cancelled_at);
      await sgDO(env, 'setpro', { email: a.email, key, ok }); return J({ ok, error: ok ? undefined : 'invalid' }, ok ? 200 : 400); }
    const r = await sgDO(env, op, b); return J(r, r.ok === false ? 401 : 200);
  }
  if (op === 'new') {
    if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }));
    const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); b.ip = req.headers.get('CF-Connecting-IP') || '?';
    const me = await sgDO(env, 'me', { session: b.session }); if (!me.ok) return J({ ok: false, error: 'login' }, 401); if (!me.active) return J({ ok: false, error: 'pro' }, 402); b.email = me.email;
    const r = await sgDO(env, 'new', b);
    if (r.ok) {
      const sent = await send(env, r.email, 'Confirm your Sidegust route check', `Tap the link to get a weather check for your route "${String(b.nm || '').slice(0, 80) || 'route'}" one hour before you leave (${b.dep}):\n\n${apiBase}/sg/confirm?t=${r.tok}\n\nIf you did not ask for this, ignore this email.\n\nSidegust · Halewood Systems`, domain);
      return cors(req, new Response(JSON.stringify({ ok: sent, mail: sent }), { headers: { 'Content-Type': 'application/json' } }));
    }
    return cors(req, new Response(JSON.stringify(r), { status: r.error === 'slow' ? 429 : 400, headers: { 'Content-Type': 'application/json' } }));
  }
  const tok = url.searchParams.get('t') || '';
  if (op === 'confirm') { const r = await sgDO(env, 'confirm', { tok }); return page(r.ok ? 'Your route check is on. We will email you one hour before you leave.' : 'This link is not valid any more.'); }
  if (op === 'off') { await sgDO(env, 'off', { tok }); return page('Your route check is switched off.'); }
  return new Response('not found', { status: 404 });
}

const ASK_SYS = `You are Sidegust's assistant, inside the Sidegust app (halewoodsystems.com/sidegust) by Halewood Systems. Sidegust shows truck drivers and dispatchers the weather on every part of a truck route at the hour they pass (crosswind gusts, black ice, freezing rain, snow, fog, heavy rain), the safest departure time, where to stop and wait if the start time can't change, a safer alternative route, EU driving-time breaks (45 min after 4.5 h, 11 h rest after 9 h), weekend/night truck driving bans (Germany, Austria, France, Italy, Switzerland, Hungary, Czechia, Slovakia, Slovenia), fuel/cost/CO2, a message for the dispatcher, a printable trip report, saved routes ("My routes", check all for fleets) and an email check one hour before departure.
Accounts: email + password, 14-day free trial with everything, then 1 route check per day unless Pro (€4.99 per month per driver). Fleets get a price per truck: support@halewoodsystems.com. Forgot password: the "Forgot password?" link on the sign-in screen.
Rules: answer in the user's language, short and practical (max ~120 words). For the user's trip use ONLY the trip data given below; never invent forecasts, times, places or numbers. If there is no trip data, ask them to check a route first. Safety: always remind that official warnings and their own judgement come first when the question is about driving in danger. Don't give legal advice beyond the general rules above; say national rules and exemptions vary.`;
async function sgAsk(req, env, J) {
  if (req.method !== 'POST') return J({ ok: false }, 405);
  const b = JSON.parse(await req.text().catch(() => '{}') || '{}');
  const ok = await sgDO(env, 'askok', { session: b.session }); if (!ok.ok) return J({ ok: false, error: ok.error }, ok.error === 'login' ? 401 : 429);
  const q = String(b.q || '').slice(0, 600).trim(); if (!q) return J({ ok: false }, 400);
  const hist = (Array.isArray(b.hist) ? b.hist : []).slice(-6).map(m => ({ role: m.r === 'a' ? 'assistant' : 'user', content: String(m.t || '').slice(0, 800) }));
  const ctx = String(b.ctx || '').slice(0, 3500);
  try { const r = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: ASK_SYS + '\n\nTrip data:\n' + (ctx || '(no trip checked yet)') }, ...hist, { role: 'user', content: q }], max_tokens: 450, temperature: 0.3 });
    return J({ ok: true, a: String(r.response || '').trim() }); } catch (e) { return J({ ok: false, error: 'ai' }, 502); }
}
/* ---------- route + weather + risk (same rules as the app) ---------- */
const rad = x => x * Math.PI / 180, deg = x => x * 180 / Math.PI;
function hav(a, b) { const dl = rad(b[0] - a[0]), dn = rad(b[1] - a[1]), h = Math.sin(dl / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dn / 2) ** 2; return 2 * 6371 * Math.asin(Math.sqrt(h)); }
function brg(a, b) { const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0])), x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1])); return (deg(Math.atan2(y, x)) + 360) % 360; }
function poly6(s) { let i = 0, la = 0, lo = 0; const o = []; while (i < s.length) { let b, sh = 0, r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); la += r & 1 ? ~(r >> 1) : r >> 1; sh = 0; r = 0; do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32); lo += r & 1 ? ~(r >> 1) : r >> 1; o.push([la / 1e6, lo / 1e6]); } return o; }
async function route(a, b, h, w, car) {
  for (const radius of [2000, 6000]) {
    try { const q = { locations: [{ lat: a.lat, lon: a.lon, radius }, { lat: b.lat, lon: b.lon, radius }], costing: car ? COST(car) : 'truck', costing_options: car ? {} : { truck: { height: h, weight: w, length: 16.5 } }, units: 'kilometers', directions_type: 'none' };
      const j = await fetch('https://valhalla1.openstreetmap.de/route?json=' + encodeURIComponent(JSON.stringify(q)), { headers: { 'User-Agent': 'Sidegust/1.0 (halewoodsystems.com)' } }).then(r => r.json());
      if (j.trip) { let pts = []; j.trip.legs.forEach(l => pts = pts.concat(poly6(l.shape))); return { pts, sec: j.trip.summary.time }; } } catch (e) {}
    await new Promise(r => setTimeout(r, 1100));
  }
  const j = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lon},${a.lat};${b.lon},${b.lat}?overview=full&geometries=geojson`).then(r => r.json());
  if (!j.routes || !j.routes[0]) throw new Error('no route');
  return { pts: j.routes[0].geometry.coordinates.map(c => [c[1], c[0]]), sec: j.routes[0].duration * (car ? 1 : 1.18) };
}
function sample(P) {
  const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + hav(P[i - 1], P[i])); const tot = cum[cum.length - 1];
  const n = Math.max(8, Math.min(90, Math.round(tot / 15))), out = [];
  const at = d => { let lo = 0, hi = P.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (cum[m] <= d) lo = m; else hi = m - 1; } const j = lo; const s = cum[j + 1] - cum[j] || 1, f = Math.min(1, Math.max(0, (d - cum[j]) / s)); return [P[j][0] + (P[j + 1][0] - P[j][0]) * f, P[j][1] + (P[j + 1][1] - P[j][1]) * f]; };
  for (let i = 0; i <= n; i++) { const d = tot * i / n, p = at(d); out.push({ lat: p[0], lon: p[1], km: d, frac: d / tot, head: brg(at(Math.max(0, d - 1.5)), at(Math.min(tot, d + 1.5))) }); }
  return { pts: out, tot };
}
const RULES = { eu: { be: 16200, bl: 2700, dd: 32400, rs: 39600 }, us: { be: 28800, bl: 1800, dd: 39600, rs: 36000 }, ca: { be: 46800, bl: 0, dd: 46800, rs: 36000 }, au: { be: 18900, bl: 900, dd: 43200, rs: 25200 }, in: { be: 16200, bl: 1800, dd: 32400, rs: 36000 }, other: { be: 16200, bl: 2700, dd: 32400, rs: 39600 } };
function regionOf(p) { const la = p.lat, lo = p.lon; if (la > 24 && la < 50 && lo > -125 && lo < -66) return 'us'; if (la > 51 && la < 72 && lo > -170 && lo < -129) return 'us'; if (la >= 49 && la < 84 && lo > -141 && lo < -52) return 'ca'; if (la > -44 && la < -10 && lo > 112 && lo < 154) return 'au'; if (la > 6 && la < 36 && lo > 68 && lo < 98) return 'in'; if (la > 34 && la < 72 && lo > -25 && lo < 45) return 'eu'; return 'other'; }
let RG = RULES.eu;
function restAdd(s) { const R = RG; let drove = 0, day = 0, sb = 0, add = 0; for (let g = 0; g < 60; g++) { const nx = Math.min(R.be - sb, R.dd - day); if (drove + nx >= s - 1) break; drove += nx; day += nx; sb += nx; if (day >= R.dd - 1) { add += R.rs; day = 0; sb = 0; } else { add += R.bl; sb = 0; } } return add; }
const LIM = { empty: [45, 60], loaded: [60, 80], car: [65, 85], van: [40, 55], bus: [50, 70], moto: [35, 50] };
const COST = l => l === 'bus' ? 'bus' : l === 'moto' ? 'motorcycle' : (l === 'car' || l === 'van') ? 'auto' : 'truck';
function risk(W, i, head, load) {
  const H = W.hourly; if (i < 0 || i >= H.time.length) return null;
  const g = H.wind_gusts_10m[i] || 0, wd = H.wind_direction_10m[i] || 0, t = H.temperature_2m[i], pr = H.precipitation[i] || 0, sn = H.snowfall[i] || 0, vis = H.visibility[i], wc = H.weather_code[i];
  const cx = g * Math.abs(Math.sin(rad(wd - head))), L = LIM[load], o = []; let lv = 0; const up = (l, s) => { lv = Math.max(lv, l); o.push([l, s]); };
  if (cx >= L[1]) up(2, `Crosswind gusts ${Math.round(cx)} km/h`); else if (cx >= L[0]) up(1, `Crosswind gusts ${Math.round(cx)} km/h`);
  if (g >= 95) up(2, `Storm gusts ${Math.round(g)} km/h`); else if (g >= 75 && cx < L[0]) up(1, `Strong gusts ${Math.round(g)} km/h`);
  const prev = [1, 2, 3].reduce((s, k) => s + (H.precipitation[i - k] || 0), 0);
  if ([56, 57, 66, 67].includes(wc)) up(2, 'Freezing rain: glazed roads');
  else if (t != null && t <= 0.5 && sn < 0.05 && (pr >= 0.1 || prev >= 0.3)) up(2, `Black ice risk (${Math.round(t)}°C, wet road)`);
  if (sn >= 1) up(2, `Heavy snow ${sn.toFixed(1)} cm/h`); else if (sn >= 0.1) up(1, 'Snow on the road');
  if (vis != null && vis < 200) up(2, `Thick fog (${Math.round(vis)} m)`); else if (vis != null && vis < 1000) up(1, `Fog (${Math.round(vis)} m)`);
  if (pr >= 8 && sn < 0.1) up(2, `Very heavy rain ${pr.toFixed(0)} mm/h`); else if (pr >= 3 && sn < 0.1) up(1, `Heavy rain ${pr.toFixed(0)} mm/h`);
  return { lv, why: o.sort((a, b) => b[0] - a[0]) };
}
function evalTrip(sp, W, sec, load, dep) {
  const t0 = Date.parse(W[0].hourly.time[0] + ':00Z'); let worst = 0, score = 0, miss = false;
  const per = sp.pts.map((p, k) => { let s = sec * p.frac; s += restAdd(s); const e = dep + s * 1000, x = risk(W[k], Math.round((e - t0) / 36e5), p.head, load); if (!x) { miss = true; return { e, lv: -1, why: [] }; } worst = Math.max(worst, x.lv); score += x.lv === 2 ? 10 : x.lv; return { e, ...x }; });
  return { per, worst, score, miss, dep };
}
async function check(rt, depMs) {
  const f = JSON.parse(rt.f), t = JSON.parse(rt.t), car = ['car', 'van', 'bus', 'moto'].includes(rt.load) ? rt.load : false; RG = car && car !== 'bus' ? { be: 1e9, bl: 0, dd: 1e9, rs: 0 } : RULES[regionOf(f)] || RULES.eu; const R = await route(f, t, rt.h, rt.w, car), sp = sample(R.pts);
  const la = sp.pts.map(p => p.lat.toFixed(3)).join(','), lo = sp.pts.map(p => p.lon.toFixed(3)).join(',');
  let W = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&hourly=temperature_2m,precipitation,snowfall,weather_code,visibility,wind_speed_10m,wind_direction_10m,wind_gusts_10m&forecast_days=3&past_days=1&timezone=GMT`).then(r => r.json());
  if (!Array.isArray(W)) W = [W];
  const main = evalTrip(sp, W, R.sec, rt.load, depMs); let best = null;
  for (let k = -2; k <= 6; k++) { if (!k) continue; const x = evalTrip(sp, W, R.sec, rt.load, depMs + k * 36e5); if (!x.miss && x.score < (best ? best.score : main.score)) best = x; }
  const st = []; let cur = null;
  main.per.forEach((x, k) => { if (x.lv >= 1) { if (!cur) cur = { a: k, b: k, lv: x.lv, top: k }; else { cur.b = k; if (x.lv > cur.lv) { cur.lv = x.lv; cur.top = k; } } } else if (cur) { st.push(cur); cur = null; } }); if (cur) st.push(cur);
  return { f, t, sp, main, best, st };
}
const hm = (ms, tzo) => new Date(ms - tzo * 6e4).toISOString().slice(11, 16);

export async function sgCron(env, apiBase, domain) {
  const L = await sgDO(env, 'list'); const now = Date.now(); let n = 0;
  for (const rt of (L.r || [])) {
    if (n >= 25) break;
    const loc = new Date(now - rt.tzo * 6e4), day = loc.toISOString().slice(0, 10), wd = loc.getUTCDay();
    if (rt.lastday === day || (rt.days === 'wd' && (wd === 0 || wd === 6))) continue;
    const [hh, mm] = rt.dep.split(':').map(Number), depMs = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), hh, mm) + rt.tzo * 6e4, lead = depMs - now;
    if (lead > 70 * 6e4 || lead < 20 * 6e4) continue;
    n++;
    try {
      const c = await check(rt, depMs), m = c.main, arr = m.per[m.per.length - 1].e;
      const head = m.worst === 2 ? '🔴 Danger on your route' : m.worst === 1 ? '🟡 Drive with care' : '🟢 Good to go';
      const lines = c.st.slice(0, 8).map(s => { const x = m.per[s.top]; return `${s.lv === 2 ? '🔴' : '🟡'} ${hm(m.per[s.a].e, rt.tzo)}${s.b > s.a ? '–' + hm(m.per[s.b].e, rt.tzo) : ''} · km ${Math.round(c.sp.pts[s.a].km)}${s.b > s.a ? '–' + Math.round(c.sp.pts[s.b].km) : ''}: ${x.why.map(w => w[1]).join(', ')}`; });
      const link = `${APP}?f=${c.f.lat},${c.f.lon},${encodeURIComponent(c.f.name)}&t=${c.t.lat},${c.t.lon},${encodeURIComponent(c.t.name)}&l=${rt.load}`;
      const txt = `${head}\n\n${rt.nm} (${rt.load} truck)\nLeave ${rt.dep} · arrive about ${hm(arr, rt.tzo)} · ${Math.round(c.sp.tot)} km\n\n${lines.length ? lines.join('\n') : 'No dangerous wind, ice, snow or fog expected at the times you pass.'}\n${c.best && m.worst ? `\nSafer: leave at ${hm(c.best.dep, rt.tzo)} (${c.best.worst === 0 ? 'all clear' : c.best.worst === 1 ? 'only care stretches' : 'fewer problems'}).\n` : ''}\nOpen the map: ${link}\n\nPlanning aid only. Always follow official road and weather warnings.\nStop these emails: ${apiBase}/sg/off?t=${rt.tok}\n\nSidegust · Halewood Systems`;
      if (await send(env, rt.email, `${head.slice(0, 2)} Sidegust: ${rt.nm} today ${rt.dep}`, txt, domain)) await sgDO(env, 'mark', { id: rt.id, day });
    } catch (e) {}
    await new Promise(r => setTimeout(r, 1200));
  }
}

// Gumroad ping for a Sidegust Pro sale: verify the key, then switch Pro on for the buyer's email if they have an account
export async function sgPing(env, key, pid) {
  const v = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: pid || SG_PID, license_key: key, increment_uses_count: 'false' }) }).then(r => r.json()).catch(() => null);
  const p = v && v.purchase || {}; if (!v || !v.success || !p.email) return;
  const ok = !p.refunded && !p.chargebacked && !p.disputed && !p.subscription_ended_at && !p.subscription_failed_at && !p.subscription_cancelled_at;
  await sgDO(env, 'setpro', { email: String(p.email).trim().toLowerCase(), key, ok });
}

// Sidegust Fleet (company plan, Gumroad membership with tiers "5 vehicles", "10 vehicles", "25 vehicles", "50 vehicles")
async function fleetVerify(key) {
  const v = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: SG_FPID, license_key: key, increment_uses_count: 'false' }) }).then(r => r.json()).catch(() => null);
  if (!v) return null; const p = v.purchase || {};
  const ok = !!(v.success && !p.refunded && !p.chargebacked && !p.disputed && !p.subscription_ended_at && !p.subscription_failed_at && !p.subscription_cancelled_at);
  const m = String(p.variants || '').match(/(\d+)\s*vehicle/i), max = m ? Math.min(100, +m[1]) : Math.max(1, +p.quantity || 5);
  return { ok, max, email: String(p.email || '').trim().toLowerCase() };
}
export async function sgFleetPing(env, key) { const r = await fleetVerify(key); if (r && r.email) await sgDO(env, 'setfleetplan', { email: r.email, key, ok: r.ok, max: r.max }); }

// Company plan: one email a day with the weather check for every vehicle's trip
export async function sgFleetCron(env, apiBase, domain) {
  const L = await sgDO(env, 'reports'); const now = Date.now();
  for (const u of (L.u || [])) {
    const own = OWNERS.includes(u.email); if (!(u.pro_ok || u.fmax || own || u.trial_end > now)) continue;
    const rp = JSON.parse(u.frep || 'null'); if (!rp) continue;
    const loc = new Date(now - rp.tzo * 6e4), day = loc.toISOString().slice(0, 10), wd = loc.getUTCDay();
    if (u.fday === day || (rp.wd && (wd === 0 || wd === 6))) continue;
    const [hh, mm] = rp.t.split(':').map(Number), at = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), hh, mm) + rp.tzo * 6e4;
    if (now < at || now > at + 50 * 6e4) continue;
    await sgDO(env, 'repmark', { email: u.email, day });
    const fleet = JSON.parse(u.fleet || '[]').filter(v => v.trip && v.trip.f && v.trip.t).slice(0, 25), lines = []; let worst = 0;
    for (const v of fleet) {
      try {
        const [th, tm] = String(v.trip.dep || '06:00').split(':').map(Number); let dep = Date.UTC(loc.getUTCFullYear(), loc.getUTCMonth(), loc.getUTCDate(), th, tm) + rp.tzo * 6e4; if (dep < now - 36e5) dep += 864e5;
        const c = await check({ f: JSON.stringify(v.trip.f), t: JSON.stringify(v.trip.t), h: v.h || 4, w: v.w || 40, load: v.load || 'empty' }, dep), m = c.main; worst = Math.max(worst, m.worst);
        const top = c.st.slice(0, 3).map(s => m.per[s.top].why[0] ? `${m.per[s.top].why[0][1]} at ${hm(m.per[s.a].e, rp.tzo)} (km ${Math.round(c.sp.pts[s.a].km)})` : '').filter(Boolean);
        lines.push(`${['🟢', '🟡', '🔴'][m.worst]} ${v.name}${v.plate ? ' (' + v.plate + ')' : ''}: ${c.f.name.split(',')[0]} → ${c.t.name.split(',')[0]}, leave ${hm(dep, rp.tzo)}, arrive ~${hm(m.per[m.per.length - 1].e, rp.tzo)}${top.length ? '\n    ' + top.join('\n    ') : ''}${c.best && m.worst ? `\n    Safer: leave at ${hm(c.best.dep, rp.tzo)}` : ''}`);
      } catch (e) { lines.push(`⚪ ${v.name}: could not check`); }
      await new Promise(r => setTimeout(r, 1200));
    }
    if (!lines.length) continue;
    const red = lines.filter(l => l.startsWith('🔴')).length, yel = lines.filter(l => l.startsWith('🟡')).length;
    await send(env, u.email, `${['🟢', '🟡', '🔴'][worst]} Sidegust fleet report: ${red} danger, ${yel} care, ${lines.length - red - yel} clear`, `Sidegust fleet report for ${day}\n\n${lines.join('\n\n')}\n\nOpen the fleet board: ${APP}\n\nPlanning aid only. Always follow official road and weather warnings.\nSidegust · Halewood Systems`, domain);
  }
}
