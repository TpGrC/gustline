// Windrova Business — weather API, solar forecast, risk alerts for companies.
// Routes: /v1/forecast /v1/solar /v1/risk (API key) and /biz/* (account + sites). Data: MET Norway (CC BY 4.0).
const UA = 'WindrovaBusiness/1.0 (+https://windrova.com/business/; support@halewoodsystems.com)';
const PLANS = { free: { calls: 1000, sites: 3 }, pro: { calls: 100000, sites: 50 }, demo: { calls: 3000, sites: 0 } };
const GUMROAD_PID = 'tU8Ef4ELNj4vZDb496TZ1A==';
async function verifyLicense(lic) {
  const r = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: GUMROAD_PID, license_key: String(lic).trim(), increment_uses_count: 'false' }) }).catch(() => null);
  if (!r) return null; const j = await r.json().catch(() => ({}));
  if (!j.success) return false; const p = j.purchase || {};
  return !(p.refunded || p.chargebacked || p.disputed || p.subscription_cancelled_at || p.subscription_ended_at || p.subscription_failed_at);
}
const ATTR = 'Weather data: MET Norway (CC BY 4.0), processed by Windrova';
const H = { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type,X-Api-Key', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Cache-Control': 'no-store' };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: H });
const num = (v, lo, hi) => { if (v === null || v === undefined || v === '') return null; v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; };
const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };
const okEmail = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i.test(e);
const biz = env => env.BUSINESS.get(env.BUSINESS.idFromName('main'));
const callDO = async (env, op, body) => (await biz(env).fetch('https://biz/' + op, { method: 'POST', body: JSON.stringify(body || {}) })).json();

// ---------- data ----------
async function met(lat, lon) {
  const la = lat.toFixed(2), lo = lon.toFixed(2);
  const ck = new Request(`https://cache.windrova/biz-met/${la}/${lo}`);
  let r = await caches.default.match(ck);
  if (!r) {
    const up = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${la}&lon=${lo}`, { headers: { 'User-Agent': UA } });
    if (!up.ok) throw new Error('upstream ' + up.status);
    r = new Response(await up.text(), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' } });
    await caches.default.put(ck, r.clone());
  }
  const j = await r.json();
  return j.properties.timeseries.map(t => {
    const d = t.data.instant.details, n1 = t.data.next_1_hours, n6 = t.data.next_6_hours;
    return {
      time: t.time, temp: d.air_temperature, wind: d.wind_speed != null ? +(d.wind_speed * 3.6).toFixed(1) : null,
      gust: d.wind_speed_of_gust != null ? +(d.wind_speed_of_gust * 3.6).toFixed(1) : null, dir: d.wind_from_direction,
      precip: n1 ? n1.details.precipitation_amount : n6 ? +(n6.details.precipitation_amount / 6).toFixed(2) : null,
      cloud: d.cloud_area_fraction, humidity: d.relative_humidity, pressure: d.air_pressure_at_sea_level,
      symbol: (n1 || n6 || { summary: {} }).summary.symbol_code || null, step: n1 ? 1 : 6
    };
  });
}

// Solar: clear-sky (Haurwitz) GHI x Kasten-Czeplak cloud factor, plane-of-array via simple isotropic model.
function sunPos(date, lat, lon) {
  const rad = Math.PI / 180, d = date / 864e5 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24, lst = (gmst * 15 + lon) * rad, ha = lst - ra;
  const la = lat * rad, alt = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
  return { alt, az: (az / rad + 360) % 360 };
}
function solar(series, lat, lon, kwp, tilt, azim, loss) {
  const rad = Math.PI / 180, out = [];
  for (const h of series.filter(x => x.step === 1)) {
    const t0 = Date.parse(h.time); let kw = 0, ghiAvg = 0;
    for (let k = 0; k < 4; k++) {           // average over the hour
      const s = sunPos(t0 + (k + 0.5) * 9e5, lat, lon); if (s.alt <= 0) continue;
      const z = Math.PI / 2 - s.alt, cz = Math.cos(z);
      const ghiClear = 1098 * cz * Math.exp(-0.057 / cz);
      const c = (h.cloud || 0) / 100, ghi = ghiClear * (1 - 0.75 * Math.pow(c, 3.4));
      const kt = ghiClear > 0 ? ghi / ghiClear : 0, dhi = ghi * Math.min(1, Math.max(0.1, 1 - 0.9 * kt * kt)) * (c > 0.5 ? 1 : 0.6 + 0.4 * c), dni = (ghi - dhi) / Math.max(cz, 0.05);
      const cosInc = Math.sin(s.alt) * Math.cos(tilt * rad) + Math.cos(s.alt) * Math.sin(tilt * rad) * Math.cos((s.az - azim) * rad);
      const poa = Math.max(0, dni * Math.max(0, cosInc)) + dhi * (1 + Math.cos(tilt * rad)) / 2 + ghi * 0.2 * (1 - Math.cos(tilt * rad)) / 2;
      const cellT = (h.temp ?? 20) + poa / 800 * 25, tempF = 1 - 0.004 * (cellT - 25);
      kw += kwp * (poa / 1000) * tempF * (1 - loss); ghiAvg += ghi;
    }
    out.push({ time: h.time, kw: +(kw / 4).toFixed(3), ghi: Math.round(ghiAvg / 4), cloud: h.cloud });
  }
  const days = {}; out.forEach(o => { const d = o.time.slice(0, 10); days[d] = +((days[d] || 0) + o.kw).toFixed(2); });
  return { hourly: out, daily_kwh: days };
}

const RULES = { wind: ['wind', '>', 'Sustained wind'], gust: ['gust', '>', 'Gusts'], rain: ['precip', '>', 'Rain'], frost: ['temp', '<', 'Temperature'], heat: ['temp', '>', 'Temperature'] };
const UNITS = { wind: 'km/h', gust: 'km/h', rain: 'mm/h', frost: '°C', heat: '°C' };
function risks(series, rules, hours) {
  const until = Date.now() + hours * 36e5, hits = [];
  for (const [rk, thr] of Object.entries(rules || {})) {
    if (thr === null || thr === undefined || thr === '' || !RULES[rk]) continue;
    const [f, op] = RULES[rk]; let ev = null;
    for (const h of series) {
      const t = Date.parse(h.time); if (t > until) break; const v = h[f]; if (v == null) continue;
      if (op === '>' ? v > thr : v < thr) { if (!ev) ev = { rule: rk, threshold: +thr, unit: UNITS[rk], start: h.time, end: h.time, peak: v }; ev.end = h.time; ev.peak = op === '>' ? Math.max(ev.peak, v) : Math.min(ev.peak, v); }
      else if (ev) { hits.push(ev); ev = null; }
    }
    if (ev) hits.push(ev);
  }
  return hits.sort((a, b) => a.start.localeCompare(b.start));
}
const DEFAULT_RULES = { wind: 50, gust: 70, rain: 10, frost: 0, heat: 38 };

// ---------- HTTP ----------
export async function handleBiz(req, env, ctx, url) {
  if (req.method === 'OPTIONS') return new Response(null, { headers: H });
  const p = url.pathname;
  try {
    if (p.startsWith('/v1/')) {
      const key = req.headers.get('X-Api-Key') || url.searchParams.get('key') || '';
      const lat = num(url.searchParams.get('lat'), -90, 90), lon = num(url.searchParams.get('lon'), -180, 180);
      if (lat === null || lon === null) return J({ error: 'lat and lon are required' }, 400);
      const q = await callDO(env, 'use', { key }); if (q.error) return J(q, q.error === 'quota' ? 429 : 401);
      const series = await met(lat, lon);
      const meta = { location: { lat, lon }, generated: new Date().toISOString(), attribution: ATTR, calls_left_today: q.left };
      if (p === '/v1/forecast') {
        const hours = num(url.searchParams.get('hours'), 1, 240) || 48, until = Date.now() + hours * 36e5;
        return J({ ...meta, units: { temp: '°C', wind: 'km/h', gust: 'km/h', dir: '° from', precip: 'mm/h', cloud: '%', humidity: '%', pressure: 'hPa' }, hourly: series.filter(h => Date.parse(h.time) <= until) });
      }
      if (p === '/v1/solar') {
        const kwp = num(url.searchParams.get('kwp'), 0.1, 100000) || 5, tilt = num(url.searchParams.get('tilt'), 0, 90) ?? 30, az = num(url.searchParams.get('azimuth'), 0, 360) ?? (lat >= 0 ? 180 : 0), loss = num(url.searchParams.get('loss'), 0, 0.5) ?? 0.14;
        return J({ ...meta, system: { kwp, tilt, azimuth: az, loss }, units: { kw: 'kW AC estimate', ghi: 'W/m²' }, ...solar(series, lat, lon, kwp, tilt, az, loss) });
      }
      if (p === '/v1/risk') {
        const rules = {}; for (const k of Object.keys(RULES)) { const v = url.searchParams.get(k); rules[k] = v === null ? DEFAULT_RULES[k] : num(v, -80, 500); }
        const hours = num(url.searchParams.get('hours'), 1, 240) || 48;
        return J({ ...meta, hours, rules, events: risks(series, rules, hours) });
      }
      return J({ error: 'unknown endpoint' }, 404);
    }
    const b = req.method === 'POST' || req.method === 'DELETE' ? await req.json().catch(() => ({})) : {};
    if (p === '/biz/signup' && req.method === 'POST') {
      const email = String(b.email || '').trim().toLowerCase(); if (!okEmail(email)) return J({ error: 'email' }, 400);
      const r = await callDO(env, 'signup', { email, company: String(b.company || '').slice(0, 80), ip: req.headers.get('CF-Connecting-IP') || '' });
      if (r.key && r.created && env.RESEND_KEY) ctx.waitUntil(mail(env, email, 'Your Windrova Business API key', `Welcome to Windrova Business.\n\nYour API key: ${r.key}\n\nDocs and console: https://windrova.com/business/\n\nKeep this key private.\n\nWindrova · Halewood Systems`));
      return J(r.created ? { key: r.key } : { sent: true });
    }
    if (p === '/biz/upgrade' && req.method === 'POST') {
      const ok = await verifyLicense(b.license || ''); if (ok === null) return J({ error: 'gumroad unreachable' }, 502);
      if (!ok) return J({ error: 'licence key not valid or subscription not active' }, 400);
      return J(await callDO(env, 'setplan', { key: b.key, plan: 'pro', license: String(b.license).trim() }));
    }
    if (p === '/biz/me') {
      const key = url.searchParams.get('key') || b.key; const m = await callDO(env, 'me', { key });
      if (m.license && Date.now() - (m.checked || 0) > 864e5) { const ok = await verifyLicense(m.license); if (ok !== null) { await callDO(env, 'setplan', { key, plan: ok ? 'pro' : 'free', license: ok ? m.license : null }); m.plan = ok ? 'pro' : 'free'; m.limits = PLANS[m.plan]; } }
      delete m.license; delete m.checked; return J(m);
    }
    if (p === '/biz/site' && req.method === 'POST') return J(await callDO(env, 'site', b));
    if (p === '/biz/site' && req.method === 'DELETE') return J(await callDO(env, 'sitedel', b));
    if (p === '/biz/test' && req.method === 'POST') { const r = await callDO(env, 'getsite', b); if (r.error) return J(r); const s = await met(r.site.lat, r.site.lon); return J({ events: risks(s, r.site.rules, 48) }); }
    return J({ error: 'not found' }, 404);
  } catch (e) { return J({ error: 'server', detail: String(e && e.message || e).slice(0, 160) }, 500); }
}

async function mail(env, to, subject, text) {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.RESEND_KEY).trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Windrova Business <noreply@halewoodsystems.com>', to: [to], subject, text, reply_to: 'support@halewoodsystems.com' }) }).catch(() => null);
  return !!(r && r.ok);
}

// ---------- alerts cron (called from the worker's scheduled handler) ----------
export async function bizCron(env) {
  if (new Date().getUTCMinutes() >= 20) return;               // the worker cron runs every 20 min: alerts once an hour
  const r = await callDO(env, 'allsites', {}); if (!r.sites) return;
  for (const s of r.sites) {
    try {
      const ev = risks(await met(s.lat, s.lon), s.rules, 48);
      const fresh = ev.filter(e => !(s.sent || {})[e.rule + e.start.slice(0, 10)]);
      if (!fresh.length) continue;
      const lines = fresh.map(e => `• ${RULES[e.rule][2]} ${RULES[e.rule][1]} ${e.threshold} ${e.unit}: ${fmt(e.start)} → ${fmt(e.end)} UTC, peak ${e.peak} ${e.unit}`);
      const text = `Windrova Business alert for ${s.name}\n\n${lines.join('\n')}\n\nLocation: ${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}\nManage alerts: https://windrova.com/business/\n\n${ATTR}`;
      if (s.email && env.RESEND_KEY) await mail(env, s.email, `⚠ Weather alert: ${s.name} — ${fresh.map(e => RULES[e.rule][2]).join(', ')}`, text);
      if (s.ntfy) await fetch('https://ntfy.sh/' + encodeURIComponent(s.ntfy), { method: 'POST', body: lines.join('\n'), headers: { Title: `Weather alert: ${s.name}`, Priority: 'high', Tags: 'warning' } }).catch(() => {});
      await callDO(env, 'marksent', { id: s.id, keys: fresh.map(e => e.rule + e.start.slice(0, 10)) });
    } catch (e) {}
  }
}
const fmt = t => t.slice(5, 16).replace('T', ' ');

// ---------- storage ----------
export class Business {
  constructor(ctx, env) {
    this.ctx = ctx; this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS acc (key TEXT PRIMARY KEY, email TEXT UNIQUE, company TEXT, plan TEXT, created INTEGER, day TEXT, calls INTEGER, total INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS site (id TEXT PRIMARY KEY, key TEXT, name TEXT, lat REAL, lon REAL, rules TEXT, email TEXT, ntfy TEXT, sent TEXT, created INTEGER)`);
    try { this.sql.exec('ALTER TABLE acc ADD COLUMN license TEXT'); } catch (e) {}
    try { this.sql.exec('ALTER TABLE acc ADD COLUMN checked INTEGER'); } catch (e) {}
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rl (ip TEXT, day TEXT, n INTEGER, PRIMARY KEY (ip, day))`);
  }
  one(q, ...a) { return [...this.sql.exec(q, ...a)][0]; }
  acc(key) { return key ? this.one('SELECT * FROM acc WHERE key=?', String(key)) : null; }
  async fetch(req) {
    const op = new URL(req.url).pathname.slice(1), b = await req.json().catch(() => ({}));
    const day = new Date().toISOString().slice(0, 10), R = o => new Response(JSON.stringify(o));
    if (op === 'signup') {
      const ex = this.one('SELECT key FROM acc WHERE email=?', b.email);
      if (ex) return R({ created: false });
      const rl = this.one('SELECT n FROM rl WHERE ip=? AND day=?', b.ip, day);
      if (rl && rl.n >= 5) return R({ error: 'rate' });
      this.sql.exec('INSERT INTO rl (ip,day,n) VALUES (?,?,1) ON CONFLICT(ip,day) DO UPDATE SET n=n+1', b.ip, day);
      const key = 'wb_' + rid(28);
      this.sql.exec('INSERT INTO acc (key,email,company,plan,created,day,calls,total) VALUES (?,?,?,?,?,?,0,0)', key, b.email, b.company, 'free', Date.now(), day);
      return R({ created: true, key });
    }
    if (op === 'use') {
      if (b.key === 'demo' && !this.acc('demo')) this.sql.exec("INSERT INTO acc (key,email,company,plan,created,day,calls,total) VALUES ('demo','demo@windrova.com','demo','demo',?,?,0,0)", Date.now(), day);
      const a = this.acc(b.key); if (!a) return R({ error: 'invalid api key' });
      const lim = PLANS[a.plan] || PLANS.free; const calls = a.day === day ? a.calls : 0;
      if (calls >= lim.calls) return R({ error: 'quota', limit: lim.calls });
      this.sql.exec('UPDATE acc SET day=?, calls=?, total=total+1 WHERE key=?', day, calls + 1, a.key);
      return R({ ok: true, left: lim.calls - calls - 1 });
    }
    if (op === 'me') {
      const a = this.acc(b.key); if (!a) return R({ error: 'invalid api key' });
      const lim = PLANS[a.plan] || PLANS.free;
      const sites = [...this.sql.exec('SELECT id,name,lat,lon,rules,email,ntfy FROM site WHERE key=? ORDER BY created', a.key)].map(s => ({ ...s, rules: JSON.parse(s.rules) }));
      return R({ email: a.email, company: a.company, plan: a.plan, license: a.license, checked: a.checked, limits: lim, today: a.day === day ? a.calls : 0, total: a.total, sites });
    }
    if (op === 'site') {
      const a = this.acc(b.key); if (!a) return R({ error: 'invalid api key' });
      const lat = num(b.lat, -90, 90), lon = num(b.lon, -180, 180); if (lat === null || lon === null) return R({ error: 'position' });
      const rules = {}; for (const k of Object.keys(RULES)) { const v = num(b.rules && b.rules[k], -80, 500); if (v !== null) rules[k] = v; }
      const email = b.email && okEmail(String(b.email)) ? String(b.email).toLowerCase() : null, ntfy = b.ntfy ? String(b.ntfy).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) : null;
      const name = String(b.name || 'Site').slice(0, 60);
      if (b.id) { this.sql.exec('UPDATE site SET name=?,lat=?,lon=?,rules=?,email=?,ntfy=? WHERE id=? AND key=?', name, lat, lon, JSON.stringify(rules), email, ntfy, String(b.id), a.key); return R({ ok: true }); }
      const n = this.one('SELECT COUNT(*) c FROM site WHERE key=?', a.key).c; if (n >= (PLANS[a.plan] || PLANS.free).sites) return R({ error: 'site limit' });
      const id = rid(10); this.sql.exec('INSERT INTO site (id,key,name,lat,lon,rules,email,ntfy,sent,created) VALUES (?,?,?,?,?,?,?,?,?,?)', id, a.key, name, lat, lon, JSON.stringify(rules), email, ntfy, '{}', Date.now());
      return R({ ok: true, id });
    }
    if (op === 'setplan') { const a = this.acc(b.key); if (!a || a.key === 'demo') return R({ error: 'invalid api key' }); if (b.license) { const o = this.one('SELECT key FROM acc WHERE license=? AND key<>?', b.license, a.key); if (o) return R({ error: 'licence already used by another account' }); } this.sql.exec('UPDATE acc SET plan=?, license=?, checked=? WHERE key=?', b.plan, b.license || null, Date.now(), a.key); return R({ ok: true, plan: b.plan }); }
    if (op === 'sitedel') { const a = this.acc(b.key); if (!a) return R({ error: 'invalid api key' }); this.sql.exec('DELETE FROM site WHERE id=? AND key=?', String(b.id), a.key); return R({ ok: true }); }
    if (op === 'getsite') { const a = this.acc(b.key); if (!a) return R({ error: 'invalid api key' }); const s = this.one('SELECT * FROM site WHERE id=? AND key=?', String(b.id), a.key); if (!s) return R({ error: 'site' }); return R({ site: { ...s, rules: JSON.parse(s.rules) } }); }
    if (op === 'allsites') return R({ sites: [...this.sql.exec('SELECT * FROM site')].map(s => ({ ...s, rules: JSON.parse(s.rules), sent: JSON.parse(s.sent || '{}') })) });
    if (op === 'marksent') {
      const s = this.one('SELECT sent FROM site WHERE id=?', String(b.id)); if (!s) return R({});
      const sent = JSON.parse(s.sent || '{}'); (b.keys || []).forEach(k => sent[k] = Date.now());
      const cut = Date.now() - 3 * 864e5; for (const k in sent) if (sent[k] < cut) delete sent[k];
      this.sql.exec('UPDATE site SET sent=? WHERE id=?', JSON.stringify(sent), String(b.id)); return R({ ok: true });
    }
    return R({ error: 'op' });
  }
}
