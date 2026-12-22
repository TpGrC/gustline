// Review Desk (by Halewood Systems) — AI replies to customer reviews + a QR feedback page that sends guests to Google.
// One Durable Object (SQLite) per business.
import { APP_HTML, HOME_HTML, START_HTML, REVIEW_HTML, ICONS } from './pages.js';

const TRIAL_DAYS = 14;
const PRICE = '€4.99';
const COMP = ['bluebay-demo', 'kafeneio-demo'];
const ID_RE = /^[a-z0-9-]{3,40}$/;
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Key' };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const html = (b) => new Response(b, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const MANIFEST = { name: 'Review Desk — Reviews', short_name: 'Review Desk', start_url: '/app', scope: '/app', display: 'standalone', background_color: '#1e1033', theme_color: '#1e1033',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] };
const SW_JS = `const C='reviewdesk-v1';self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/app'])));self.skipWaiting()});
self.addEventListener('activate',e=>self.clients.claim());self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.pathname.startsWith('/api/'))return;
e.respondWith(fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request)))});`;

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/') return html(HOME_HTML);
    if (p === '/start') return html(START_HTML);
    if (p === '/app' || p === '/app/') return html(APP_HTML);
    if (p === '/manifest.webmanifest') return new Response(JSON.stringify(MANIFEST), { headers: { 'Content-Type': 'application/manifest+json' } });
    if (p === '/sw.js') return new Response(SW_JS, { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache' } });
    if (ICONS[p]) return new Response(Uint8Array.from(atob(ICONS[p].b64), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': ICONS[p].type, 'Cache-Control': 'public, max-age=86400' } });
    let m = p.match(/^\/r\/([^/]+)\/?$/);
    if (m && ID_RE.test(m[1])) return html(REVIEW_HTML.replaceAll('__ID__', m[1]));
    m = p.match(/^\/api\/([^/]+)(\/.*)$/);
    if (m) {
      if (!ID_RE.test(m[1])) return json({ error: 'bad id' }, 400);
      const inner = new URL(req.url); inner.pathname = m[2];
      const h = new Headers(req.headers); h.set('X-Biz', m[1]); h.set('X-IP', req.headers.get('CF-Connecting-IP') || '');
      return env.BIZ.get(env.BIZ.idFromName(m[1])).fetch(new Request(inner, { method: req.method, headers: h, body: req.method === 'POST' ? await req.text() : undefined }));
    }
    return new Response('Not found', { status: 404 });
  },
};

async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function randomKey() { const a = new Uint8Array(18); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, 24); }

function defaultConfig(name, lang, type) {
  return { name: name || 'My Business', type: type || 'restaurant', lang: lang === 'el' ? 'el' : 'en', tone: 'warm', signoff: '', facts: '', googleUrl: '', tripadvisorUrl: '', otherUrl: '', color: '#7c3aed', ntfyTopic: '' };
}

const TONES = { warm: 'warm, friendly and personal', pro: 'professional and polite', casual: 'relaxed and casual, like a friendly local owner', luxury: 'elegant and refined, like a high-end hotel' };

export class Biz {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS feedback (id TEXT PRIMARY KEY, created TEXT, rating INTEGER, name TEXT, contact TEXT, message TEXT, read INTEGER DEFAULT 0)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS replies (id TEXT PRIMARY KEY, created TEXT, rating INTEGER, review TEXT, reply TEXT)');
  }
  get(k) { const r = [...this.sql.exec('SELECT v FROM kv WHERE k=?', k)]; return r.length ? JSON.parse(r[0].v) : null; }
  set(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv (k,v) VALUES (?,?)', k, JSON.stringify(v)); }

  async fetch(req) {
    const url = new URL(req.url), p = url.pathname, bizId = req.headers.get('X-Biz');
    const cfg = this.get('config');
    try {
      if (p === '/setup' && req.method === 'POST') {
        if (cfg) return json({ error: 'exists' }, 409);
        const b = await req.json().catch(() => ({}));
        const name = String(b.name || '').trim().slice(0, 60);
        if (name.length < 2) return json({ error: 'name' }, 400);
        const key = randomKey(); const c = defaultConfig(name, b.lang, b.type);
        c.ntfyTopic = 'reviewdesk-' + randomKey().slice(0, 12).toLowerCase();
        this.set('config', c); this.set('keyhash', await sha256(key)); this.set('created', Date.now());
        if (b.email) this.set('email', String(b.email).slice(0, 120));
        return json({ ok: true, adminKey: key });
      }
      if (!cfg) return json({ error: 'not found' }, 404);
      const st = await this.status(bizId);

      if (p === '/page') return json({ name: cfg.name, lang: cfg.lang, color: cfg.color, googleUrl: cfg.googleUrl, tripadvisorUrl: cfg.tripadvisorUrl, otherUrl: cfg.otherUrl });
      if (p === '/feedback' && req.method === 'POST') {
        const b = await req.json();
        const msg = String(b.message || '').trim().slice(0, 2000);
        if (msg.length < 3) return json({ error: 'message' }, 400);
        const ipKey = 'ip:' + (req.headers.get('X-IP') || '') + ':' + new Date().toISOString().slice(0, 10);
        const n = this.get(ipKey) || 0; if (n >= 5) return json({ error: 'limit' }, 429); this.set(ipKey, n + 1);
        const rating = Math.max(0, Math.min(5, parseInt(b.rating) || 0));
        this.sql.exec('INSERT INTO feedback (id,created,rating,name,contact,message) VALUES (?,?,?,?,?,?)', randomKey().slice(0, 10), new Date().toISOString(), rating,
          String(b.name || '').slice(0, 80), String(b.contact || '').slice(0, 120), msg);
        if (cfg.ntfyTopic) this.ctx.waitUntil(fetch('https://ntfy.sh/' + encodeURIComponent(cfg.ntfyTopic), { method: 'POST', body: (rating ? '★'.repeat(rating) + ' ' : '') + msg.slice(0, 300), headers: { Title: 'New private feedback', Tags: 'speech_balloon' } }).catch(() => {}));
        return json({ ok: true });
      }

      if (p.startsWith('/admin/')) {
        const key = req.headers.get('X-Key') || '';
        if (!key || (await sha256(key)) !== this.get('keyhash')) return json({ error: 'wrong key' }, 401);
        if (p === '/admin/get') {
          const fb = [...this.sql.exec('SELECT * FROM feedback ORDER BY created DESC LIMIT 200')];
          const rp = [...this.sql.exec('SELECT * FROM replies ORDER BY created DESC LIMIT 30')];
          return json({ config: cfg, feedback: fb, replies: rp, plan: { ...st, price: PRICE, buyUrl: this.env.BUY_URL || '' } });
        }
        if (p === '/admin/config' && req.method === 'POST') {
          const n = await req.json();
          if (!n || !n.name) return json({ error: 'name required' }, 400);
          const clean = (u) => (/^https:\/\/[^\s]+$/.test(u || '') ? String(u).slice(0, 400) : '');
          this.set('config', { ...cfg, name: String(n.name).slice(0, 60), lang: n.lang === 'el' ? 'el' : 'en', tone: TONES[n.tone] ? n.tone : 'warm', signoff: String(n.signoff || '').slice(0, 80),
            facts: String(n.facts || '').slice(0, 1500), googleUrl: clean(n.googleUrl), tripadvisorUrl: clean(n.tripadvisorUrl), otherUrl: clean(n.otherUrl), color: /^#[0-9a-f]{6}$/i.test(n.color) ? n.color : cfg.color, type: String(n.type || cfg.type).slice(0, 40) });
          return json({ ok: true });
        }
        if (p === '/admin/read' && req.method === 'POST') { const { id } = await req.json(); this.sql.exec('UPDATE feedback SET read=1 WHERE id=?', String(id || '')); return json({ ok: true }); }
        if (p === '/admin/delete' && req.method === 'POST') { const { id } = await req.json(); this.sql.exec('DELETE FROM feedback WHERE id=?', String(id || '')); return json({ ok: true }); }
        if (p === '/admin/reply' && req.method === 'POST') {
          if (!st.active) return json({ error: 'inactive' }, 402);
          return this.reply(cfg, await req.json());
        }
        if (p === '/admin/license' && req.method === 'POST') {
          const { license } = await req.json(); const ok = await this.checkLicense(String(license || '').trim());
          if (!ok) return json({ error: 'invalid' }, 400);
          this.set('license', String(license).trim()); this.set('licChecked', Date.now()); this.set('licOk', true);
          return json({ ok: true });
        }
      }
      return json({ error: 'not found' }, 404);
    } catch (e) { return json({ error: 'server error', detail: String(e && e.message || e) }, 500); }
  }

  async reply(cfg, b) {
    const review = String(b.review || '').trim().slice(0, 3000);
    if (review.length < 2 && !(b.rating > 0)) return json({ error: 'review' }, 400);
    const rating = Math.max(0, Math.min(5, parseInt(b.rating) || 0));
    const name = String(b.reviewer || '').trim().slice(0, 60);
    const sys = `You write public replies from the owner of "${cfg.name}" (a ${cfg.type}) to customer reviews on ${String(b.platform || 'Google').slice(0, 30)}.
Tone: ${TONES[cfg.tone] || TONES.warm}. Facts about the business you MAY use (never invent anything else, no discounts or promises unless listed here): ${cfg.facts || 'none'}.
Rules: write in the SAME language as the review (if the review is empty, use ${cfg.lang === 'el' ? 'Greek' : 'English'}). Thank the reviewer${name ? ' by first name (' + name + ')' : ''}. Mention 1 specific thing they said. For negative points: apologise sincerely, don't argue, don't blame the customer, offer to make it right and invite them to contact the business directly. Keep each reply 2-4 complete, well-punctuated sentences. Address the reviewer politely (formal 'Sie'/'vous'/'usted'/'εσείς' forms) unless the tone is casual. No hashtags, no emojis unless the review used them. Do not add a signature.
Give 3 different options. Reply ONLY with JSON: {"replies":["...","...","..."],"sentiment":"positive|mixed|negative","summary":"one short line in ${cfg.lang === 'el' ? 'Greek' : 'English'} about what the customer felt"}`;
    const user = `Rating: ${rating ? rating + '/5' : 'unknown'}\nReview: ${review || '(no text, rating only)'}`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const r = await this.env.AI.run(MODEL, { messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], max_tokens: 900, temperature: 0.7 });
        const text = (r && (r.response ?? r.result?.response)) || '';
        const j = (typeof text === 'string' ? text : JSON.stringify(text)).match(/\{[\s\S]*\}/);
        const o = j ? JSON.parse(j[0]) : null;
        if (o && Array.isArray(o.replies) && o.replies.length) {
          this.sql.exec('INSERT INTO replies VALUES (?,?,?,?,?)', randomKey().slice(0, 10), new Date().toISOString(), rating, review.slice(0, 600), (String(o.replies[0]).trim() + (cfg.signoff ? '\n' + cfg.signoff : '')).slice(0, 1200));
          const sig = (x) => String(x).trim() + (cfg.signoff ? '\n' + cfg.signoff : '');
          return json({ ok: true, replies: o.replies.slice(0, 3).map(sig), sentiment: o.sentiment || '', summary: o.summary || '' });
        }
      } catch {}
    }
    return json({ error: 'ai' }, 502);
  }

  async checkLicense(lic) {
    const pid = this.env.GUMROAD_PRODUCT_ID; if (!lic || !pid) return false;
    try {
      const j = await (await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: pid, license_key: lic, increment_uses_count: 'false' }) })).json();
      const pu = j.purchase || {};
      return !!(j.success && !pu.refunded && !pu.chargebacked && !pu.subscription_cancelled_at && !pu.subscription_failed_at && !pu.subscription_ended_at);
    } catch { return null; }
  }
  async status(id) {
    if (COMP.includes(id)) return { active: true, plan: 'free' };
    const trialEnds = (this.get('created') || Date.now()) + TRIAL_DAYS * 864e5;
    if (this.get('license')) {
      if (Date.now() - (this.get('licChecked') || 0) > 864e5) { const ok = await this.checkLicense(this.get('license')); if (ok !== null) this.set('licOk', ok); this.set('licChecked', Date.now()); }
      if (this.get('licOk')) return { active: true, plan: 'pro' };
    }
    const left = Math.ceil((trialEnds - Date.now()) / 864e5);
    return { active: left > 0, plan: 'trial', daysLeft: Math.max(0, left) };
  }
}
