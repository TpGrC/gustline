// Halewood Watch — turns phones/laptops into AI cameras. Detection runs on the device; only events + snapshots are uploaded.
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', ...CORS } });
const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/health') return json({ ok: true });
    if (p === '/') return Response.redirect('https://halewoodsystems.com/watch/', 302);
    if (p === '/site' && req.method === 'POST') {
      const b = await req.json().catch(() => ({})); const id = rid(10), key = rid(24), ck = rid(16);
      const r = await env.SITE.get(env.SITE.idFromName(id)).fetch('https://do/init', { method: 'POST', body: JSON.stringify({ id, key, ck, name: clip(b.name || 'My place', 60) }) });
      return r.ok ? json({ id, key, ck }) : json({ error: 'init' }, 500);
    }
    const m = p.match(/^\/s\/([a-z0-9]{10})\/([a-z]+)(?:\/([a-z0-9]+))?$/);
    if (m) return env.SITE.get(env.SITE.idFromName(m[1])).fetch(new Request('https://do/' + m[2] + (m[3] ? '/' + m[3] : '') + url.search, req));
    return json({ error: 'not found' }, 404);
  }
};
export class Site {
  constructor(ctx, env) {
    this.ctx = ctx; this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS cams (id TEXT PRIMARY KEY, name TEXT, seen INTEGER, battery REAL, armed INTEGER, info TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS ev (id TEXT PRIMARY KEY, t INTEGER, cam TEXT, label TEXT, score REAL, img BLOB, seen INTEGER DEFAULT 0)');
  }
  get(k) { const r = [...this.sql.exec('SELECT v FROM meta WHERE k=?', k)][0]; return r ? JSON.parse(r.v) : null; }
  set(k, v) { this.sql.exec('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v', k, JSON.stringify(v)); }
  async fetch(req) {
    const url = new URL(req.url), parts = url.pathname.slice(1).split('/'), op = parts[0], now = Date.now();
    if (op === 'init') { if (this.get('cfg')) return new Response('exists', { status: 409 }); const b = await req.json(); this.set('cfg', { id: b.id, key: b.key, ck: b.ck, name: b.name, armed: true, ntfy: '', labels: ['person', 'car', 'truck', 'motorcycle', 'bicycle', 'dog'], created: now }); return new Response('ok'); }
    const cfg = this.get('cfg'); if (!cfg) return json({ error: 'site' }, 404);
    const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const key = url.searchParams.get('key') || b.key || '';
    const owner = key === cfg.key, cam = owner || key === cfg.ck;
    if (!cam) return json({ error: 'key' }, 403);
    const pub = () => ({ name: cfg.name, armed: cfg.armed, labels: cfg.labels, ntfy: owner ? cfg.ntfy : undefined });
    // ---- camera device
    if (op === 'hello') {   // camera registers / heartbeats, gets config
      const cid = clip(b.cam, 16).replace(/[^a-z0-9]/g, '') || rid(8);
      this.sql.exec('INSERT INTO cams (id,name,seen,battery,armed,info) VALUES (?,?,?,?,1,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, seen=excluded.seen, battery=excluded.battery, info=excluded.info', cid, clip(b.name || 'Camera', 40), now, b.battery == null ? null : +b.battery, clip(b.info, 120));
      const c = [...this.sql.exec('SELECT armed FROM cams WHERE id=?', cid)][0];
      return json({ cam: cid, ...pub(), camArmed: !!(c && c.armed) });
    }
    if (op === 'event' && req.method === 'POST') {
      const cid = clip(b.cam, 16); const c = [...this.sql.exec('SELECT armed,name FROM cams WHERE id=?', cid)][0];
      if (!c) return json({ error: 'cam' }, 400);
      if (!cfg.armed || !c.armed) return json({ ok: true, ignored: 'disarmed' });
      const img = typeof b.img === 'string' && b.img.length < 180000 ? b.img : null;
      const id = 'e' + now.toString(36) + rid(4);
      this.sql.exec('INSERT INTO ev (id,t,cam,label,score,img) VALUES (?,?,?,?,?,?)', id, now, cid, clip(b.label, 30), Math.min(1, +b.score || 0), img);
      const n = [...this.sql.exec('SELECT COUNT(*) c FROM ev')][0].c; if (n > 300) this.sql.exec('DELETE FROM ev WHERE id IN (SELECT id FROM ev ORDER BY t ASC LIMIT ?)', n - 300);
      if (cfg.ntfy) this.ctx.waitUntil(fetch('https://ntfy.sh/' + encodeURIComponent(cfg.ntfy), { method: 'POST', body: `${clip(b.label, 30)} detected by ${c.name} (${Math.round((+b.score || 0) * 100)}%)`, headers: { Title: `${cfg.name}: ${clip(b.label, 30)}`, Priority: b.label === 'person' ? 'high' : 'default', Tags: 'rotating_light', Click: 'https://halewoodsystems.com/watch/#dash' } }).catch(() => {}));
      return json({ ok: true, id });
    }
    // ---- owner dashboard
    if (!owner) return json({ error: 'owner only' }, 403);
    if (op === 'state') {
      const since = +url.searchParams.get('since') || 0;
      const cams = [...this.sql.exec('SELECT id,name,seen,battery,armed,info FROM cams ORDER BY name')].map(c => ({ ...c, online: now - c.seen < 90000 }));
      const evs = [...this.sql.exec('SELECT id,t,cam,label,score,seen,(img IS NOT NULL) hasimg FROM ev WHERE t>? ORDER BY t DESC LIMIT 100', since)];
      return json({ site: pub(), ck: cfg.ck, cams, events: evs, now });
    }
    if (op === 'img') { const r = [...this.sql.exec('SELECT img FROM ev WHERE id=?', parts[1] || '')][0]; return json({ img: r ? r.img : null }); }
    if (op === 'settings' && req.method === 'POST') {
      if (b.name != null) cfg.name = clip(b.name, 60); if (b.armed != null) cfg.armed = !!b.armed;
      if (b.ntfy != null) cfg.ntfy = clip(b.ntfy, 64).replace(/[^A-Za-z0-9_-]/g, '');
      if (Array.isArray(b.labels)) cfg.labels = b.labels.map(x => clip(x, 20)).slice(0, 20);
      this.set('cfg', cfg); return json({ ok: true, site: pub() });
    }
    if (op === 'cam' && req.method === 'POST') {
      if (b.remove) this.sql.exec('DELETE FROM cams WHERE id=?', clip(b.cam, 16));
      else { if (b.armed != null) this.sql.exec('UPDATE cams SET armed=? WHERE id=?', b.armed ? 1 : 0, clip(b.cam, 16)); if (b.name) this.sql.exec('UPDATE cams SET name=? WHERE id=?', clip(b.name, 40), clip(b.cam, 16)); }
      return json({ ok: true });
    }
    if (op === 'clear' && req.method === 'POST') { this.sql.exec('DELETE FROM ev'); return json({ ok: true }); }
    if (op === 'newck' && req.method === 'POST') { cfg.ck = rid(16); this.set('cfg', cfg); this.sql.exec('DELETE FROM cams'); return json({ ok: true, ck: cfg.ck }); }
    return json({ error: 'op' }, 404);
  }
}
