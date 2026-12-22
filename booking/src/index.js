// Juno (by Halewood Systems) — AI appointment booking for local businesses.
// One Durable Object (SQLite) per shop. Widget, owner app (PWA), booking pages and landing page are served from here.
import { WIDGET_JS } from './widget.js';
import { APP_HTML, BOOK_HTML, HOME_HTML, START_HTML, ICONS } from './pages.js';

const TRIAL_DAYS = 14;
const PRICE = '€4.99';
const COMP = ['demo-barber', 'northside-demo'];

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SHOP_RE = /^[a-z0-9-]{3,40}$/;
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Key',
  'Access-Control-Max-Age': '86400',
};
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const html = (body) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

const MANIFEST = {
  name: 'Juno — Bookings', short_name: 'Juno', start_url: '/app', scope: '/app', display: 'standalone',
  background_color: '#0b1220', theme_color: '#0b1220', description: 'Your appointments, bookings and AI receptionist.',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
};
const SW_JS = `const C='juno-v1';
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/app','/icon-192.png'])));self.skipWaiting()});
self.addEventListener('activate',e=>self.clients.claim());
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.pathname.startsWith('/api/'))return;
e.respondWith(fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request)))});`;


export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/') return Response.redirect('https://halewoodsystems.com/juno/', 302);
    if (p === '/start') return Response.redirect('https://halewoodsystems.com/juno/#signup', 302);
    if (p === '/app' || p === '/app/') return html(APP_HTML);
    if (p === '/widget.js')
      return new Response(WIDGET_JS, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...CORS } });
    if (p === '/manifest.webmanifest') return new Response(JSON.stringify(MANIFEST), { headers: { 'Content-Type': 'application/manifest+json' } });
    if (p === '/sw.js') return new Response(SW_JS, { headers: { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache' } });
    if (ICONS[p]) return new Response(Uint8Array.from(atob(ICONS[p].b64), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': ICONS[p].type, 'Cache-Control': 'public, max-age=86400' } });
    if (p === '/account/signup' && req.method === 'POST') return accountSignup(req, env);
    if (p === '/account/login' && req.method === 'POST') return accountLogin(req, env);
    let m = p.match(/^\/(b|demo|admin)\/([^/]+)\/?$/);
    if (m) {
      if (!SHOP_RE.test(m[2])) return new Response('Not found', { status: 404 });
      if (m[1] === 'admin') return Response.redirect(url.origin + '/app#' + m[2], 302);
      return html(BOOK_HTML.replaceAll('__SHOP__', m[2]));
    }
    m = p.match(/^\/api\/([^/]+)(\/.*)$/);
    if (m) {
      if (!SHOP_RE.test(m[1])) return json({ error: 'bad shop id' }, 400);
      const stub = env.SHOP.get(env.SHOP.idFromName(m[1]));
      const inner = new URL(req.url);
      inner.pathname = m[2];
      const r2 = new Request(inner, req);
      const h = new Headers(r2.headers); h.set('X-Shop', m[1]);
      return stub.fetch(new Request(r2, { headers: h }));
    }
    return new Response('Not found', { status: 404 });
  },
};

// ---------- time helpers (shop local time) ----------
function localNow(tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const o = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${o.year}-${o.month}-${o.day}`, min: (+o.hour % 24) * 60 + +o.minute };
}
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const toHM = (n) => `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
const weekday = (d) => DAYS[new Date(d + 'T12:00:00Z').getUTCDay()];
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function randomKey() {
  const a = new Uint8Array(18); crypto.getRandomValues(a);
  return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, 24);
}

const TEMPLATES = {
  barber: { el: [['haircut', 'Κούρεμα', 30, '12€'], ['beard', 'Περιποίηση γενειάδας', 20, '8€'], ['combo', 'Κούρεμα + γένια', 45, '18€']],
            en: [['haircut', 'Haircut', 30, '€15'], ['beard', 'Beard trim', 20, '€10'], ['combo', 'Haircut + beard', 45, '€22']] },
  salon: { el: [['cut', 'Κούρεμα', 45, '15€'], ['color', 'Βαφή', 90, '35€'], ['blow', 'Χτένισμα', 30, '10€']],
           en: [['cut', 'Haircut', 45, '€25'], ['color', 'Colour', 90, '€60'], ['blow', 'Blow-dry', 30, '€20']] },
  nails: { el: [['mani', 'Μανικιούρ', 45, '15€'], ['gel', 'Ημιμόνιμο', 60, '20€'], ['pedi', 'Πεντικιούρ', 60, '20€']],
           en: [['mani', 'Manicure', 45, '€20'], ['gel', 'Gel polish', 60, '€30'], ['pedi', 'Pedicure', 60, '€30']] },
  health: { el: [['first', 'Πρώτη επίσκεψη', 45, '40€'], ['session', 'Συνεδρία', 30, '30€']],
            en: [['first', 'First visit', 45, '€60'], ['session', 'Session', 30, '€45']] },
  other: { el: [['appt', 'Ραντεβού', 30, '']], en: [['appt', 'Appointment', 30, '']] },
};

function defaultConfig(name, lang, type, tz) {
  const L = lang === 'en' ? 'en' : 'el';
  const svc = (TEMPLATES[type] || TEMPLATES.barber)[L].map(([id, n, minutes, price]) => ({ id, name: n, minutes, price }));
  return {
    name: name || 'Demo Barber Shop',
    lang: L,
    timezone: tz || 'Europe/Athens',
    color: '#1f6feb',
    greeting: '',
    phone: '',
    address: '',
    about: '',
    faq: '',
    slotMinutes: 30,
    daysAhead: 21,
    minNoticeMinutes: 60,
    hours: {
      mon: [['09:00', '14:00'], ['17:00', '21:00']],
      tue: [['09:00', '14:00'], ['17:00', '21:00']],
      wed: [['09:00', '14:00']],
      thu: [['09:00', '14:00'], ['17:00', '21:00']],
      fri: [['09:00', '14:00'], ['17:00', '21:00']],
      sat: [['09:00', '15:00']],
      sun: [],
    },
    closedDates: [],
    services: svc,
    ntfyTopic: '',
    capacity: 1,
  };
}

function publicConfig(c, st) {
  const { ntfyTopic, ...rest } = c;
  return { ...rest, active: st.active };
}
function validTz(tz) { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }

// ---------- Durable Object: one per shop ----------
export class Shop {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY, service TEXT, service_name TEXT, date TEXT, start INTEGER, dur INTEGER,
      name TEXT, phone TEXT, note TEXT, status TEXT, created TEXT)`);
  }
  get(k) { const r = [...this.sql.exec('SELECT v FROM kv WHERE k=?', k)]; return r.length ? JSON.parse(r[0].v) : null; }
  set(k, v) { this.sql.exec('INSERT OR REPLACE INTO kv (k,v) VALUES (?,?)', k, JSON.stringify(v)); }

  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname;
    const cfg = this.get('config');
    try {
      if (p === '/setup' && req.method === 'POST') {
        if (cfg) return json({ error: 'shop already exists' }, 409);
        const body = await req.json().catch(() => ({}));
        const name = String(body.name || '').trim().slice(0, 60);
        if (name.length < 2) return json({ error: 'name' }, 400);
        const key = randomKey();
        const c = defaultConfig(name, body.lang, body.type, validTz(body.timezone) ? body.timezone : 'Europe/Athens');
        c.phone = String(body.phone || '').slice(0, 30);
        c.ntfyTopic = 'juno-' + randomKey().slice(0, 12).toLowerCase();
        this.set('config', c);
        this.set('keyhash', await sha256(key));
        this.set('created', Date.now());
        if (body.email) this.set('email', String(body.email).slice(0, 120));
        return json({ ok: true, adminKey: key });
      }
      if (!cfg) return json({ error: 'shop not found' }, 404);
      const st = await this.status(req.headers.get('X-Shop'));

      if (p === '/config') return json(publicConfig(cfg, st));
      if (p === '/days') return json(this.days(cfg, url.searchParams.get('service')));
      if (p === '/slots') return json(this.slots(cfg, url.searchParams.get('date'), url.searchParams.get('service')));
      if (p === '/book' && req.method === 'POST') return st.active ? this.book(cfg, await req.json()) : json({ error: 'inactive' }, 402);
      if (p === '/chat' && req.method === 'POST') return st.active ? this.chat(cfg, await req.json()) : json({ reply: '', book: false });

      if (p.startsWith('/admin/')) {
        const key = req.headers.get('X-Key') || '';
        if (!key || (await sha256(key)) !== this.get('keyhash')) return json({ error: 'wrong key' }, 401);
        if (p === '/admin/bookings') {
          const from = isDate(url.searchParams.get('from')) ? url.searchParams.get('from') : addDays(localNow(cfg.timezone).date, -30);
          const rows = [...this.sql.exec('SELECT * FROM bookings WHERE date >= ? ORDER BY date, start LIMIT 500', from)];
          return json({ bookings: rows.map((r) => ({ ...r, time: toHM(r.start) })), config: cfg, plan: { ...st, price: PRICE, buyUrl: this.env.BUY_URL || '' } });
        }
        if (p === '/admin/config' && req.method === 'POST') {
          const next = await req.json();
          const err = validateConfig(next);
          if (err) return json({ error: err }, 400);
          this.set('config', { ...defaultConfig(), ...next, ntfyTopic: next.ntfyTopic === '' ? '' : cfg.ntfyTopic || next.ntfyTopic });
          return json({ ok: true });
        }
        if (p === '/admin/cancel' && req.method === 'POST') {
          const { id } = await req.json();
          this.sql.exec(`UPDATE bookings SET status='cancelled' WHERE id=?`, String(id || ''));
          return json({ ok: true });
        }
        if (p === '/admin/add' && req.method === 'POST') return this.book(cfg, await req.json(), true);
        if (p === '/admin/license' && req.method === 'POST') {
          const { license } = await req.json();
          const ok = await this.checkLicense(String(license || '').trim());
          if (!ok) return json({ error: 'invalid' }, 400);
          this.set('license', String(license).trim()); this.set('licChecked', Date.now()); this.set('licOk', true);
          return json({ ok: true, plan: await this.status(req.headers.get('X-Shop')) });
        }
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: 'server error', detail: String(e && e.message || e) }, 500);
    }
  }

  async checkLicense(lic) {
    const pid = this.env.GUMROAD_PRODUCT_ID;
    if (!lic || !pid) return false;
    try {
      const r = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST',
        body: new URLSearchParams({ product_id: pid, license_key: lic, increment_uses_count: 'false' }) });
      const j = await r.json();
      const pu = j.purchase || {};
      return !!(j.success && !pu.refunded && !pu.chargebacked && !pu.subscription_cancelled_at && !pu.subscription_failed_at && !pu.subscription_ended_at);
    } catch { return null; }
  }

  async status(shopId) {
    if (COMP.includes(shopId)) return { active: true, plan: 'free', trialEnds: 0 };
    const created = this.get('created') || Date.now();
    const trialEnds = created + TRIAL_DAYS * 864e5;
    const lic = this.get('license');
    if (lic) {
      if (Date.now() - (this.get('licChecked') || 0) > 864e5) {
        const ok = await this.checkLicense(lic);
        if (ok !== null) this.set('licOk', ok);
        this.set('licChecked', Date.now());
      }
      if (this.get('licOk')) return { active: true, plan: 'pro', trialEnds };
    }
    if (this.get('comp')) return { active: true, plan: 'free', trialEnds };
    const left = Math.ceil((trialEnds - Date.now()) / 864e5);
    return { active: left > 0, plan: 'trial', daysLeft: Math.max(0, left), trialEnds };
  }

  taken(date) {
    return [...this.sql.exec(`SELECT start, dur FROM bookings WHERE date=? AND status!='cancelled'`, date)];
  }

  slots(cfg, date, serviceId) {
    const svc = cfg.services.find((s) => s.id === serviceId) || cfg.services[0];
    if (!svc || !isDate(date)) return { slots: [] };
    const now = localNow(cfg.timezone);
    const last = addDays(now.date, cfg.daysAhead || 21);
    if (date < now.date || date > last || (cfg.closedDates || []).includes(date)) return { slots: [] };
    const step = Math.max(5, cfg.slotMinutes || 30);
    const dur = svc.minutes || step;
    const busy = this.taken(date);
    const out = [];
    for (const [a, b] of cfg.hours[weekday(date)] || []) {
      for (let t = toMin(a); t + dur <= toMin(b); t += step) {
        if (date === now.date && t < now.min + (cfg.minNoticeMinutes ?? 60)) continue;
        if (busy.filter((x) => x.start < t + dur && t < x.start + x.dur).length >= Math.max(1, cfg.capacity || 1)) continue;
        out.push(toHM(t));
      }
    }
    return { date, service: svc.id, slots: out };
  }

  days(cfg, serviceId) {
    const now = localNow(cfg.timezone);
    const out = [];
    for (let i = 0; i <= (cfg.daysAhead || 21) && out.length < 14; i++) {
      const d = addDays(now.date, i);
      const n = this.slots(cfg, d, serviceId).slots.length;
      if (n) out.push({ date: d, free: n });
    }
    return { days: out };
  }

  async book(cfg, b, byAdmin = false) {
    const svc = cfg.services.find((s) => s.id === b.service);
    const name = String(b.name || '').trim().slice(0, 80);
    const phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 16);
    if (!svc) return json({ error: 'service' }, 400);
    if (name.length < 2) return json({ error: 'name' }, 400);
    if (!byAdmin && phone.replace(/\D/g, '').length < 8) return json({ error: 'phone' }, 400);
    const free = this.slots(cfg, b.date, svc.id).slots;
    if (!byAdmin && !free.includes(b.time)) return json({ error: 'taken' }, 409);
    if (!isDate(b.date) || !/^\d{2}:\d{2}$/.test(b.time || '')) return json({ error: 'time' }, 400);
    if (!byAdmin) {
      const today = localNow(cfg.timezone).date;
      const recent = [...this.sql.exec(`SELECT COUNT(*) AS n FROM bookings WHERE phone=? AND date>=? AND status!='cancelled'`, phone, today)][0].n;
      if (recent >= 3) return json({ error: 'limit' }, 429);
    }
    const id = randomKey().slice(0, 10);
    this.sql.exec(`INSERT INTO bookings VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      id, svc.id, svc.name, b.date, toMin(b.time), svc.minutes || cfg.slotMinutes, name, phone,
      String(b.note || '').slice(0, 300), 'confirmed', new Date().toISOString());
    if (cfg.ntfyTopic) {
      const msg = `${svc.name} — ${b.date} ${b.time}\n${name} ${phone}${b.note ? '\n' + b.note : ''}`;
      this.ctx.waitUntil(fetch('https://ntfy.sh/' + encodeURIComponent(cfg.ntfyTopic), {
        method: 'POST', body: msg, headers: { Title: cfg.lang === 'en' ? 'New booking' : 'Neo rantevou', Tags: 'calendar' },
      }).catch(() => {}));
    }
    return json({ ok: true, id, service: svc.name, date: b.date, time: b.time });
  }

  async chat(cfg, body) {
    const msg = String(body.message || '').slice(0, 500);
    if (!msg) return json({ reply: '' });
    const hist = Array.isArray(body.history) ? body.history.slice(-6) : [];
    const now = localNow(cfg.timezone);
    const hours = DAYS.map((d) => `${d}: ${(cfg.hours[d] || []).map((x) => x.join('-')).join(', ') || 'closed'}`).join('; ');
    const services = cfg.services.map((s) => `${s.name} (${s.minutes} min, ${s.price || ''})`).join('; ');
    const closed = cfg.closedDates || [];
    const week = [0, 1, 2, 3, 4, 5, 6].map((i) => {
      const d = addDays(now.date, i);
      const h = closed.includes(d) ? [] : (cfg.hours[weekday(d)] || []);
      const label = i === 0 ? 'TODAY' : i === 1 ? 'TOMORROW' : '';
      return `${label ? label + ' ' : ''}${weekday(d)} ${d}: ${h.map((x) => x.join('-')).join(', ') || 'CLOSED'}`;
    }).join('\n');
    const system = `You are the friendly online assistant of "${cfg.name}". Today is ${now.date} (${weekday(now.date)}).
Shop info — address: ${cfg.address || 'n/a'}; phone: ${cfg.phone || 'n/a'}; opening hours: ${hours}; services and prices: ${services}; closed dates: ${(cfg.closedDates || []).join(', ') || 'none'}.
Exact schedule for the next 7 days (use this for any question about a specific day like today/tomorrow/Saturday; afternoon means after 14:00):
${week}
About: ${cfg.about || ''}
FAQ: ${cfg.faq || ''}
Rules: answer in the same language the customer writes in (Greek or English), in 1-3 short sentences. Only use the information above; if you don't know, say so and suggest calling the shop. Never invent prices, hours or availability. You cannot book directly: if the customer wants an appointment, tell them to tap the booking button and set "book" to true.
Reply ONLY with JSON: {"reply":"...","book":true|false}`;
    const messages = [{ role: 'system', content: system },
      ...hist.filter((h) => h && (h.role === 'user' || h.role === 'assistant')).map((h) => ({ role: h.role, content: String(h.content || '').slice(0, 500) })),
      { role: 'user', content: msg }];
    let text = '';
    try {
      const r = await this.env.AI.run(MODEL, { messages, max_tokens: 300, temperature: 0.3 });
      text = (r && (r.response ?? r.result?.response)) || '';
      if (typeof text !== 'string') text = JSON.stringify(text);
    } catch (e) {
      return json({ reply: cfg.lang === 'en' ? 'Sorry, I can’t answer right now. Please call the shop.' : 'Συγγνώμη, δεν μπορώ να απαντήσω τώρα. Καλέστε το κατάστημα.', book: false });
    }
    let out = { reply: text.trim(), book: false };
    const j = text.match(/\{[\s\S]*\}/);
    if (j) { try { const o = JSON.parse(j[0]); if (o.reply) out = { reply: String(o.reply), book: !!o.book }; } catch {} }
    return json(out);
  }
}

function validateConfig(c) {
  if (!c || typeof c !== 'object') return 'config must be an object';
  if (!c.name || typeof c.name !== 'string') return 'name is required';
  if (!Array.isArray(c.services) || !c.services.length) return 'at least one service is required';
  for (const s of c.services) if (!s.id || !s.name || !(s.minutes > 0)) return 'each service needs id, name, minutes';
  if (!c.hours || typeof c.hours !== 'object') return 'hours missing';
  for (const d of DAYS) {
    for (const r of c.hours[d] || []) if (!Array.isArray(r) || r.length !== 2 || !/^\d{2}:\d{2}$/.test(r[0]) || !/^\d{2}:\d{2}$/.test(r[1])) return `bad hours for ${d}`;
  }
  return '';
}


// ---------- accounts (email + password) ----------
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
function slugify(name) {
  const map = {α:'a',β:'v',γ:'g',δ:'d',ε:'e',ζ:'z',η:'i',θ:'th',ι:'i',κ:'k',λ:'l',μ:'m',ν:'n',ξ:'x',ο:'o',π:'p',ρ:'r',σ:'s',ς:'s',τ:'t',υ:'y',φ:'f',χ:'ch',ψ:'ps',ω:'o',ά:'a',έ:'e',ή:'i',ί:'i',ό:'o',ύ:'y',ώ:'o',ϊ:'i',ϋ:'y',ΐ:'i',ΰ:'y'};
  let s = String(name).toLowerCase().split('').map((c) => map[c] ?? c).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  if (s.length < 3) s = 'shop';
  return s + '-' + randomKey().slice(0, 4).toLowerCase().replace(/[^a-z0-9]/g, 'x');
}
async function pbkdf2(password, saltB64) {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
function accStub(env, email) { return env.ACCOUNT.get(env.ACCOUNT.idFromName(email)); }
async function accountSignup(req, env) {
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  if (!EMAIL_RE.test(email)) return json({ error: 'email' }, 400);
  if (password.length < 8) return json({ error: 'password' }, 400);
  const acc = accStub(env, email);
  const ex = await (await acc.fetch('https://a/get')).json();
  if (ex.exists) return json({ error: 'exists' }, 409);
  let shop = '', key = '';
  for (let i = 0; i < 3 && !key; i++) {
    shop = slugify(b.name || 'shop');
    const r = await env.SHOP.get(env.SHOP.idFromName(shop)).fetch(new Request('https://s/setup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shop': shop },
      body: JSON.stringify({ name: b.name, type: b.type, lang: b.lang, phone: b.phone, email, timezone: b.timezone }) }));
    const j = await r.json();
    if (r.status === 400) return json({ error: j.error || 'name' }, 400);
    if (j.ok) key = j.adminKey;
  }
  if (!key) return json({ error: 'try again' }, 500);
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const r = await acc.fetch('https://a/create', { method: 'POST', body: JSON.stringify({ email, shop, key, salt, hash: await pbkdf2(password, salt) }) });
  if (r.status === 409) return json({ error: 'exists' }, 409);
  return json({ ok: true, shop, key });
}
async function accountLogin(req, env) {
  const b = await req.json().catch(() => ({}));
  const email = String(b.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return json({ error: 'wrong' }, 401);
  const acc = accStub(env, email);
  const g = await (await acc.fetch('https://a/get?full=1')).json();
  if (!g.exists) return json({ error: 'wrong' }, 401);
  if (g.locked) return json({ error: 'locked' }, 429);
  const ok = (await pbkdf2(String(b.password || ''), g.salt)) === g.hash;
  await acc.fetch('https://a/attempt', { method: 'POST', body: JSON.stringify({ ok }) });
  if (!ok) return json({ error: 'wrong' }, 401);
  return json({ ok: true, shop: g.shop, key: g.key });
}
export class Account {
  constructor(ctx) { this.st = ctx.storage; }
  async fetch(req) {
    const url = new URL(req.url);
    const a = await this.st.get('acc');
    if (url.pathname === '/get') {
      if (!a) return json({ exists: false });
      if (!url.searchParams.get('full')) return json({ exists: true });
      const f = (await this.st.get('fails')) || { n: 0, t: 0 };
      const locked = f.n >= 5 && Date.now() - f.t < 15 * 60 * 1000;
      return json({ exists: true, locked, ...a });
    }
    if (url.pathname === '/create') {
      if (a) return json({ error: 'exists' }, 409);
      const b = await req.json(); await this.st.put('acc', { email: b.email, shop: b.shop, key: b.key, salt: b.salt, hash: b.hash, created: Date.now() });
      return json({ ok: true });
    }
    if (url.pathname === '/attempt') {
      const b = await req.json(); const f = (await this.st.get('fails')) || { n: 0, t: 0 };
      if (b.ok) await this.st.delete('fails');
      else await this.st.put('fails', { n: (Date.now() - f.t < 15 * 60 * 1000 ? f.n : 0) + 1, t: Date.now() });
      return json({ ok: true });
    }
    return json({ error: 'nf' }, 404);
  }
}
