// Menu Desk (by Halewood Systems) — QR menu that translates itself with AI, plus an AI waiter that answers guests.
// One Durable Object (SQLite) per venue.
import { APP_HTML, HOME_HTML, START_HTML, MENU_HTML, ICONS } from './pages.js';

const TRIAL_DAYS = 14;
const PRICE = '€4.99';
const COMP = ['taverna-demo', 'harbour-cafe-demo'];
const ID_RE = /^[a-z0-9-]{3,40}$/;
const MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
export const LANGS = { en: 'English', el: 'Greek', de: 'German', fr: 'French', it: 'Italian', es: 'Spanish', nl: 'Dutch', pl: 'Polish', ru: 'Russian', tr: 'Turkish', pt: 'Portuguese', sv: 'Swedish', zh: 'Chinese (Simplified)', ja: 'Japanese', ar: 'Arabic', he: 'Hebrew' };
const ALLERGENS = ['gluten', 'crustaceans', 'eggs', 'fish', 'peanuts', 'soy', 'milk', 'nuts', 'celery', 'mustard', 'sesame', 'sulphites', 'lupin', 'molluscs'];
const TAGS = ['vegan', 'vegetarian', 'gluten-free', 'spicy', 'signature'];
const UI_STRINGS = ['Menu', 'Allergens', 'Ask about the menu', 'Ask our AI waiter anything about the menu', 'Type your question…', 'Opening hours', 'Phone', 'Address', 'Wi-Fi', 'Contains', 'Prices include VAT',
  'Vegan', 'Vegetarian', 'Gluten-free', 'Spicy', 'Chef’s pick', 'Gluten', 'Crustaceans', 'Eggs', 'Fish', 'Peanuts', 'Soy', 'Milk', 'Tree nuts', 'Celery', 'Mustard', 'Sesame', 'Sulphites', 'Lupin', 'Molluscs',
  'Please tell your server about any allergies.', 'Sorry, I can’t answer right now. Please ask a member of staff.'];

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, X-Key' };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const html = (b) => new Response(b, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const MANIFEST = { name: 'Menu Desk — Menu manager', short_name: 'Menu Desk', start_url: '/app', scope: '/app', display: 'standalone', background_color: '#1c0f0a', theme_color: '#1c0f0a',
  icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] };
const SW_JS = `const C='menudesk-v1';self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(['/app'])));self.skipWaiting()});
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
    let m = p.match(/^\/m\/([^/]+)\/?$/);
    if (m && ID_RE.test(m[1])) return html(MENU_HTML.replaceAll('__ID__', m[1]));
    m = p.match(/^\/api\/([^/]+)(\/.*)$/);
    if (m) {
      if (!ID_RE.test(m[1])) return json({ error: 'bad id' }, 400);
      const inner = new URL(req.url); inner.pathname = m[2];
      const h = new Headers(req.headers); h.set('X-Biz', m[1]);
      return env.BIZ.get(env.BIZ.idFromName(m[1])).fetch(new Request(inner, { method: req.method, headers: h, body: req.method === 'POST' ? await req.text() : undefined }));
    }
    return new Response('Not found', { status: 404 });
  },
};

async function sha256(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function randomKey() { const a = new Uint8Array(18); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/[+/=]/g, '').slice(0, 24); }
const uid = () => randomKey().slice(0, 8).toLowerCase();

function sampleMenu(type, lang) {
  const el = lang === 'el';
  const it = (name, desc, price, tags = [], allergens = []) => ({ id: uid(), name, desc, price, tags, allergens });
  if (type === 'cafe') return [
    { id: uid(), name: el ? 'Καφέδες' : 'Coffee', items: [it('Espresso', el ? 'Διπλός, από κόκκους της ημέρας' : 'Double shot, house roast', '2.50', ['vegan']), it('Freddo Cappuccino', el ? 'Κρύος espresso με αφρόγαλα' : 'Iced espresso with cold milk foam', '3.50', ['vegetarian'], ['milk'])] },
    { id: uid(), name: el ? 'Γλυκά' : 'Sweets', items: [it(el ? 'Μπουγάτσα' : 'Bougatsa', el ? 'Τραγανό φύλλο με κρέμα και κανέλα' : 'Crispy filo pie with custard and cinnamon', '4.00', ['vegetarian', 'signature'], ['gluten', 'milk', 'eggs'])] },
  ];
  return [
    { id: uid(), name: el ? 'Ορεκτικά' : 'Starters', items: [
      it(el ? 'Τζατζίκι' : 'Tzatziki', el ? 'Στραγγιστό γιαούρτι, αγγούρι, σκόρδο, ελαιόλαδο' : 'Strained yoghurt, cucumber, garlic, olive oil', '4.50', ['vegetarian', 'gluten-free'], ['milk']),
      it(el ? 'Χωριάτικη σαλάτα' : 'Greek salad', el ? 'Ντομάτα, αγγούρι, κρεμμύδι, ελιές, φέτα' : 'Tomato, cucumber, onion, olives, feta', '8.00', ['vegetarian', 'gluten-free'], ['milk']),
      it(el ? 'Γίγαντες φούρνου' : 'Baked giant beans', el ? 'Σε σάλτσα ντομάτας με άνηθο' : 'In tomato sauce with dill', '6.00', ['vegan']) ] },
    { id: uid(), name: el ? 'Κυρίως' : 'Mains', items: [
      it(el ? 'Μουσακάς' : 'Moussaka', el ? 'Μελιτζάνα, κιμάς, μπεσαμέλ' : 'Aubergine, minced beef, béchamel', '11.00', ['signature'], ['milk', 'gluten', 'eggs']),
      it(el ? 'Καλαμαράκια τηγανητά' : 'Fried calamari', el ? 'Με λεμόνι' : 'With lemon', '12.00', [], ['molluscs', 'gluten']) ] },
  ];
}

function defaultConfig(name, lang, type) {
  const L = LANGS[lang] ? lang : 'en';
  return { name: name || 'My Restaurant', type: type || 'restaurant', lang: L, langs: L === 'el' ? ['en', 'de', 'fr', 'it'] : ['el', 'de', 'fr', 'it'], currency: '€', color: '#c2410c',
    phone: '', address: '', hours: '', wifi: '', note: '', categories: sampleMenu(type, L), ntfyTopic: '' };
}

function collectStrings(c) {
  const s = new Set();
  const add = (x) => { if (x && typeof x === 'string' && x.trim()) s.add(x.trim()); };
  c.categories.forEach((cat) => { add(cat.name); cat.items.forEach((i) => { add(i.name); add(i.desc); }); });
  add(c.hours); add(c.note); UI_STRINGS.forEach(add);
  return [...s].slice(0, 600);
}

function validate(c) {
  if (!c || typeof c !== 'object') return 'bad config';
  if (!c.name || typeof c.name !== 'string') return 'name required';
  if (!Array.isArray(c.categories)) return 'categories missing';
  let n = 0;
  for (const cat of c.categories) { if (!Array.isArray(cat.items)) return 'items missing'; n += cat.items.length; }
  if (n > 250) return 'too many items (max 250)';
  if (!Array.isArray(c.langs) || c.langs.some((l) => !LANGS[l]) || c.langs.length > 12) return 'bad languages';
  return '';
}

export class Biz {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql; this.sql.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)'); }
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
        const key = randomKey();
        const c = defaultConfig(name, b.lang, b.type);
        c.phone = String(b.phone || '').slice(0, 30);
        c.ntfyTopic = 'menudesk-' + randomKey().slice(0, 12).toLowerCase();
        this.set('config', c); this.set('keyhash', await sha256(key)); this.set('created', Date.now()); this.set('tr', {});
        if (b.email) this.set('email', String(b.email).slice(0, 120));
        return json({ ok: true, adminKey: key });
      }
      if (!cfg) return json({ error: 'not found' }, 404);
      const st = await this.status(bizId);

      if (p === '/menu') {
        const lang = url.searchParams.get('lang') || cfg.lang;
        const tr = (this.get('tr') || {})[lang] || {};
        const T = (x) => (lang === cfg.lang || !x ? x : tr[x.trim()] || x);
        const ui = {}; UI_STRINGS.forEach((u) => { if (lang !== 'en' && tr[u]) ui[u] = tr[u]; });
        const { ntfyTopic, ...pub } = cfg;
        return json({ ...pub, active: st.active, lang, langs: [cfg.lang, ...cfg.langs.filter((l) => l !== cfg.lang)], ui, hours: T(cfg.hours), note: T(cfg.note),
          categories: cfg.categories.map((c) => ({ ...c, name: T(c.name), items: c.items.filter((i) => !i.hidden).map((i) => ({ ...i, name: T(i.name), desc: T(i.desc) })) })) });
      }
      if (p === '/chat' && req.method === 'POST') return st.active ? this.chat(cfg, await req.json()) : json({ reply: '' });

      if (p.startsWith('/admin/')) {
        const key = req.headers.get('X-Key') || '';
        if (!key || (await sha256(key)) !== this.get('keyhash')) return json({ error: 'wrong key' }, 401);
        if (p === '/admin/get') {
          const tr = this.get('tr') || {}; const strings = collectStrings(cfg);
          const progress = {}; for (const l of cfg.langs) progress[l] = strings.filter((s) => (tr[l] || {})[s]).length;
          return json({ config: cfg, plan: { ...st, price: PRICE, buyUrl: this.env.BUY_URL || '' }, total: strings.length, progress });
        }
        if (p === '/admin/config' && req.method === 'POST') {
          const next = await req.json(); const err = validate(next);
          if (err) return json({ error: err }, 400);
          next.categories.forEach((c) => { c.id = c.id || uid(); c.items.forEach((i) => { i.id = i.id || uid(); i.allergens = (i.allergens || []).filter((a) => ALLERGENS.includes(a)); i.tags = (i.tags || []).filter((t) => TAGS.includes(t)); }); });
          this.set('config', { ...next, ntfyTopic: cfg.ntfyTopic });
          return json({ ok: true });
        }
        if (p === '/admin/translate' && req.method === 'POST') {
          if (!st.active) return json({ error: 'inactive' }, 402);
          const { lang } = await req.json();
          if (!LANGS[lang] || lang === cfg.lang) return json({ error: 'lang' }, 400);
          return json(await this.translate(cfg, lang));
        }
        if (p === '/admin/license' && req.method === 'POST') {
          const { license } = await req.json(); const ok = await this.checkLicense(String(license || '').trim());
          if (!ok) return json({ error: 'invalid' }, 400);
          this.set('license', String(license).trim()); this.set('licChecked', Date.now()); this.set('licOk', true);
          return json({ ok: true, plan: await this.status(bizId) });
        }
      }
      return json({ error: 'not found' }, 404);
    } catch (e) { return json({ error: 'server error', detail: String(e && e.message || e) }, 500); }
  }

  async translate(cfg, lang) {
    const all = this.get('tr') || {}; const tr = all[lang] || {};
    const todo = collectStrings(cfg).filter((s) => !tr[s]);
    const chunk = todo.slice(0, 45);
    if (!chunk.length) return { ok: true, done: true, left: 0 };
    const sys = `You translate restaurant menus from ${LANGS[cfg.lang]} to ${LANGS[lang]}. Keep dish names that are famous in their original form (e.g. Tzatziki, Moussaka, Souvlaki, Espresso) transliterated, and add nothing. Keep it short and natural for tourists. Reply ONLY with a JSON array of strings, same length and order as the input.`;
    let out = null;
    for (let attempt = 0; attempt < 2 && !out; attempt++) {
      try {
        const r = await this.env.AI.run(MODEL, { messages: [{ role: 'system', content: sys }, { role: 'user', content: JSON.stringify(chunk) }], max_tokens: 3000, temperature: 0.1 });
        const text = (r && (r.response ?? r.result?.response)) || '';
        const j = (typeof text === 'string' ? text : JSON.stringify(text)).match(/\[[\s\S]*\]/);
        const arr = j ? JSON.parse(j[0]) : null;
        if (Array.isArray(arr) && arr.length === chunk.length) out = arr;
      } catch {}
    }
    if (!out) return { ok: false, error: 'ai' };
    chunk.forEach((s, i) => { if (typeof out[i] === 'string' && out[i].trim()) tr[s] = out[i].trim(); });
    all[lang] = tr; this.set('tr', all);
    return { ok: true, done: todo.length <= chunk.length, left: Math.max(0, todo.length - chunk.length) };
  }

  async chat(cfg, b) {
    const msg = String(b.message || '').slice(0, 400); if (!msg) return json({ reply: '' });
    const menu = cfg.categories.map((c) => `## ${c.name}\n` + c.items.filter((i) => !i.hidden).map((i) => `- ${i.name} (${cfg.currency}${i.price})${i.desc ? ': ' + i.desc : ''}${i.tags?.length ? ' [' + i.tags.join(', ') + ']' : ''}${i.allergens?.length ? ' {allergens: ' + i.allergens.join(', ') + '}' : ''}`).join('\n')).join('\n');
    const sys = `You are the friendly AI waiter of "${cfg.name}". Answer guests' questions using ONLY this menu and info. Reply in the guest's language (their UI language code is "${String(b.lang || 'en').slice(0, 5)}"), in 1-3 short sentences. Never invent dishes, prices or ingredients. For allergies always add that they should confirm with staff.
Info — hours: ${cfg.hours || 'n/a'}; phone: ${cfg.phone || 'n/a'}; address: ${cfg.address || 'n/a'}; notes: ${cfg.note || ''}
MENU:
${menu}`;
    const hist = Array.isArray(b.history) ? b.history.slice(-6).filter((h) => h && (h.role === 'user' || h.role === 'assistant')).map((h) => ({ role: h.role, content: String(h.content || '').slice(0, 400) })) : [];
    try {
      const r = await this.env.AI.run(MODEL, { messages: [{ role: 'system', content: sys }, ...hist, { role: 'user', content: msg }], max_tokens: 250, temperature: 0.3 });
      return json({ reply: String((r && (r.response ?? r.result?.response)) || '').trim() });
    } catch { return json({ reply: '' }); }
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
