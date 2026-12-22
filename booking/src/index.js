// Halewood Booking — appointment chatbot for local shops.
// One Durable Object (SQLite) per shop. Widget, admin page and demo page are served from here.
import { WIDGET_JS } from './widget.js';
import { ADMIN_HTML, DEMO_HTML, HOME_HTML } from './pages.js';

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

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/' ) return html(HOME_HTML);
    if (p === '/widget.js')
      return new Response(WIDGET_JS, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=300', ...CORS } });
    let m = p.match(/^\/(demo|admin)\/([^/]+)\/?$/);
    if (m) {
      if (!SHOP_RE.test(m[2])) return new Response('Not found', { status: 404 });
      return html((m[1] === 'demo' ? DEMO_HTML : ADMIN_HTML).replaceAll('__SHOP__', m[2]));
    }
    m = p.match(/^\/api\/([^/]+)(\/.*)$/);
    if (m) {
      if (!SHOP_RE.test(m[1])) return json({ error: 'bad shop id' }, 400);
      const stub = env.SHOP.get(env.SHOP.idFromName(m[1]));
      const inner = new URL(req.url);
      inner.pathname = m[2];
      return stub.fetch(new Request(inner, req));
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

function defaultConfig(name) {
  return {
    name: name || 'Demo Barber Shop',
    lang: 'el',
    timezone: 'Europe/Athens',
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
    services: [
      { id: 'haircut', name: 'Κούρεμα', minutes: 30, price: '12€' },
      { id: 'beard', name: 'Περιποίηση γενειάδας', minutes: 20, price: '8€' },
      { id: 'combo', name: 'Κούρεμα + γένια', minutes: 45, price: '18€' },
    ],
    ntfyTopic: '',
  };
}

function publicConfig(c) {
  const { ntfyTopic, ...rest } = c;
  return rest;
}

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
        const key = randomKey();
        this.set('config', defaultConfig(body.name));
        this.set('keyhash', await sha256(key));
        return json({ ok: true, adminKey: key });
      }
      if (!cfg) return json({ error: 'shop not found' }, 404);

      if (p === '/config') return json(publicConfig(cfg));
      if (p === '/days') return json(this.days(cfg, url.searchParams.get('service')));
      if (p === '/slots') return json(this.slots(cfg, url.searchParams.get('date'), url.searchParams.get('service')));
      if (p === '/book' && req.method === 'POST') return this.book(cfg, await req.json());
      if (p === '/chat' && req.method === 'POST') return this.chat(cfg, await req.json());

      if (p.startsWith('/admin/')) {
        const key = req.headers.get('X-Key') || '';
        if (!key || (await sha256(key)) !== this.get('keyhash')) return json({ error: 'wrong key' }, 401);
        if (p === '/admin/bookings') {
          const from = isDate(url.searchParams.get('from')) ? url.searchParams.get('from') : addDays(localNow(cfg.timezone).date, -30);
          const rows = [...this.sql.exec('SELECT * FROM bookings WHERE date >= ? ORDER BY date, start LIMIT 500', from)];
          return json({ bookings: rows.map((r) => ({ ...r, time: toHM(r.start) })), config: cfg });
        }
        if (p === '/admin/config' && req.method === 'POST') {
          const next = await req.json();
          const err = validateConfig(next);
          if (err) return json({ error: err }, 400);
          this.set('config', { ...defaultConfig(), ...next });
          return json({ ok: true });
        }
        if (p === '/admin/cancel' && req.method === 'POST') {
          const { id } = await req.json();
          this.sql.exec(`UPDATE bookings SET status='cancelled' WHERE id=?`, String(id || ''));
          return json({ ok: true });
        }
        if (p === '/admin/add' && req.method === 'POST') return this.book(cfg, await req.json(), true);
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: 'server error', detail: String(e && e.message || e) }, 500);
    }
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
        if (busy.some((x) => x.start < t + dur && t < x.start + x.dur)) continue;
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
        method: 'POST', body: msg, headers: { Title: 'New booking', Tags: 'calendar' },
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
