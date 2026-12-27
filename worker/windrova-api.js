import { Sidegust, sgApi, sgCron, sgPing, SG_PID, sgFleetCron, SG_FPID, sgFleetPing, SG_CPID } from './sidegust.js';
export { Sidegust };
import { handleBiz, bizCron, Business } from './business.js';
export { Business };
// Windrova API relay (Cloudflare Worker, free plan).
// - /met?lat=..&lon=..      MET Norway forecast, identified + cached 10 min (shared by all visitors)
// - /admin                  private dashboard (needs secret ADMIN_PASSWORD)
// - /health                 quick check
const ALLOW = ['https://windrova.com', 'https://www.windrova.com', 'https://halewoodsystems.com', 'https://sidegust.com', 'https://www.sidegust.com', 'http://127.0.0.1:8799'];
const UA = 'Windrova/2.3 (+https://windrova.com; github.com/TpGrC/gustline)';

// Share links with a weather preview: /s?lat=..&lon=..&z=..&l=..&n=Name -> OG tags (WhatsApp/Viber/Telegram/X) then opens the map
async function shareCard(url) {
  const lat = num(url.searchParams.get('lat'), -90, 90), lon = num(url.searchParams.get('lon'), -180, 180);
  if (lat === null || lon === null) return Response.redirect('https://windrova.com/', 302);
  const z = Math.max(2, Math.min(14, parseInt(url.searchParams.get('z')) || 9)), l = (url.searchParams.get('l') || 'wind').replace(/[^a-z0-9_]/gi, '').slice(0, 12);
  const name = (url.searchParams.get('n') || `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`).slice(0, 60);
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const target = `https://windrova.com/#${lat.toFixed(3)},${lon.toFixed(3)},${z},${l}`;
  let desc = 'Live wind, rain and temperature map. Free, no login, no ads.';
  try {
    const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}`, { headers: { 'User-Agent': 'windrova.com contact halewoodsystems@gmail.com' }, cf: { cacheTtl: 900, cacheEverything: true } });
    const ts = (await r.json()).properties.timeseries, d = ts[0].data.instant.details, dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    const kt = v => Math.round(v * 1.94384), dn = a => dirs[Math.round(a / 45) % 8];
    let rain = 0, wmax = 0; for (const x of ts.slice(0, 24)) { const n1 = x.data.next_1_hours; if (n1) rain += n1.details.precipitation_amount || 0; wmax = Math.max(wmax, x.data.instant.details.wind_speed); }
    desc = `Now ${Math.round(d.air_temperature)}°C, wind ${kt(d.wind_speed)} kt ${dn(d.wind_from_direction)}. Next 24 h: up to ${kt(wmax)} kt, ${rain >= 0.2 ? rain.toFixed(1) + ' mm rain' : 'dry'}.`;
  } catch (e) {}
  const title = `Weather in ${name} | Windrova`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Windrova"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(target)}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="https://windrova.com/og-image.png">
<meta http-equiv="refresh" content="0;url=${esc(target)}"><link rel="canonical" href="${esc(target)}"></head><body style="background:#0d1117;color:#fff;font-family:sans-serif"><p><a style="color:#4da3ff" href="${esc(target)}">Open ${esc(name)} on Windrova</a></p><script>location.replace(${JSON.stringify(target)})</script></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=900' } });
}

// NOAA NDBC ocean buoys + coastal stations (public domain), latest observation of each
async function buoys(req, ctx) {
  const key = new Request('https://cache.windrova/ndbc-v1'), c = caches.default;
  const hit = await c.match(key); if (hit) return cors(req, hit);
  let out = { updated: new Date().toISOString(), source: 'NOAA NDBC', s: [] };
  try {
    const txt = await (await fetch('https://www.ndbc.noaa.gov/data/latest_obs/latest_obs.txt', { headers: { 'User-Agent': 'windrova.com contact halewoodsystems@gmail.com' } })).text();
    const lines = txt.split('\n'), hdr = lines[0].replace(/^#/, '').trim().split(/\s+/), ix = n => hdr.indexOf(n), now = Date.now();
    const v = (a, n) => { const i = ix(n); if (i < 0) return null; const x = a[i]; return x === undefined || x === 'MM' ? null : +x; };
    for (const ln of lines.slice(2)) {
      const a = ln.trim().split(/\s+/); if (a.length < 10) continue;
      const t = Date.UTC(+a[ix('YYYY')], +a[ix('MM')] - 1, +a[ix('DD')], +a[ix('hh')], +a[ix('mm')]); if (!(now - t < 6 * 3600e3)) continue;
      const ws = v(a, 'WSPD'), gs = v(a, 'GST');
      out.s.push([a[0], +a[1], +a[2], v(a, 'WDIR'), ws == null ? null : Math.round(ws * 19.4384) / 10, gs == null ? null : Math.round(gs * 19.4384) / 10, v(a, 'WVHT'), v(a, 'DPD'), v(a, 'ATMP'), v(a, 'WTMP'), Math.round(t / 60000)]);
    }
  } catch (e) { out.error = 'unavailable'; }
  const res = new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
  if (out.s.length) ctx.waitUntil(c.put(key, res.clone()));
  return cors(req, res);
}

/* public webcams near a point, from OpenStreetMap (ODbL) via Overpass: features tagged contact:webcam / webcam (URL), or surveillance:type=webcam with a website; links only, no images; cached 3 days per 0.05 deg cell */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
async function webcams(req, url, ctx) {
  const la = +url.searchParams.get('lat'), lo = +url.searchParams.get('lon');
  const j0 = (o, st) => cors(req, new Response(JSON.stringify(o), { status: st || 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=' + (st ? 60 : 86400) } }));
  if (!(Math.abs(la) <= 90 && Math.abs(lo) <= 180)) return j0({ error: 'lat/lon' }, 400);
  const cl = Math.round(la * 20) / 20, co = Math.round(lo * 20) / 20, R = 30000;
  const ck = new Request(`https://cache.windrova/webcams-v1/${cl},${co}`);
  const hit = await caches.default.match(ck); if (hit) return cors(req, hit);
  const q = `[out:json][timeout:25];(nwr["contact:webcam"~"^https?://"](around:${R},${cl},${co});nwr["webcam"~"^https?://"](around:${R},${cl},${co});nwr["surveillance:type"="webcam"](around:${R},${cl},${co}););out center tags 120;`;
  let j = null;
  for (const ep of OVERPASS) {
    try {
      const r = await fetch(ep, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (r.ok) { j = await r.json(); break; }
    } catch (e) {}
  }
  if (!j) return j0({ error: 'unavailable' }, 502);
  const ok = u => typeof u === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(u.trim()) && u.length < 400 ? u.trim() : null;
  const seen = new Set(), out = [];
  for (const e of j.elements || []) {
    const g = e.tags || {}, y = e.lat != null ? e.lat : e.center && e.center.lat, x = e.lon != null ? e.lon : e.center && e.center.lon;
    if (y == null || x == null) continue;
    const u = ok(g['contact:webcam']) || ok(g.webcam) || (g['surveillance:type'] === 'webcam' ? ok(g['contact:website']) || ok(g.website) || ok(g.url) : null);
    if (!u || seen.has(u)) continue; seen.add(u);
    const nm = String(g.name || g['name:en'] || g.description || g.operator || '').replace(/[<>"]/g, '').slice(0, 80);
    const kind = g.tourism || g.natural || g.amenity || g.leisure || g.man_made || g.place || g.aeroway || g.harbour && 'harbour' || '';
    out.push([+(+y).toFixed(5), +(+x).toFixed(5), nm, u, String(kind).slice(0, 24)]);
  }
  const res = new Response(JSON.stringify({ updated: new Date().toISOString(), source: 'OpenStreetMap contributors (ODbL)', r: R / 1000, f: ['lat', 'lon', 'name', 'url', 'kind'], s: out.slice(0, 60) }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } });
  const sv = new Response(res.clone().body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=259200' } });
  ctx.waitUntil(caches.default.put(ck, sv));
  return cors(req, res);
}

function cors(req, res) {
  const o = req.headers.get('Origin') || '';
  const h = new Headers(res.headers);
  h.set('Access-Control-Allow-Origin', ALLOW.includes(o) ? o : 'https://windrova.com');
  h.set('Vary', 'Origin');
  return new Response(res.body, { status: res.status, headers: h });
}

async function cached(req, ctx, key, upstream, ttl, init = {}) {
  const cache = caches.default;
  const ck = new Request('https://cache.windrova/' + key);
  let res = await cache.match(ck);
  if (!res) {
    const r = await fetch(upstream, { headers: { 'User-Agent': UA, ...(init.headers || {}) } });
    if (!r.ok) return new Response(JSON.stringify({ error: r.status }), { status: 502, headers: { 'Content-Type': 'application/json' } });
    res = new Response(r.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } });
    ctx.waitUntil(cache.put(ck, res.clone()));
  }
  return cors(req, res);
}



const MA_COUNTRIES = {andorra:'020',austria:'040',belgium:'056','bosnia-herzegovina':'070',bulgaria:'100',croatia:'191',cyprus:'196',czechia:'203',denmark:'208',estonia:'233',finland:'246',france:'250',germany:'276',greece:'300',hungary:'348',iceland:'352',ireland:'372',israel:'376',italy:'380',latvia:'428',lithuania:'440',luxembourg:'442',malta:'470',moldova:'498',montenegro:'499',netherlands:'528','republic-of-north-macedonia':'807',norway:'578',poland:'616',portugal:'620',romania:'642',serbia:'688',slovakia:'703',slovenia:'705',spain:'724',sweden:'752',switzerland:'756',ukraine:'804','united-kingdom':'826'};
/* live airport weather stations (METAR) from aviationweather.gov (NOAA), compact JSON, cached 10 min */
async function metars(req, ctx) {
  const ck = new Request('https://cache.windrova/metar-v1');
  let res = await caches.default.match(ck);
  if (!res) {
    try {
      const r = await fetch('https://aviationweather.gov/data/cache/metars.cache.csv.gz', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error('metar ' + r.status);
      let text;
      const raw = await r.arrayBuffer(); const b = new Uint8Array(raw);
      if (b[0] === 0x1f && b[1] === 0x8b) text = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      else text = new TextDecoder().decode(raw);
      const lines = text.split('\n'); let hi = lines.findIndex(l => l.startsWith('raw_text'));
      if (hi < 0) throw new Error('no header');
      const H = lines[hi].split(','), ix = k => H.indexOf(k);
      const I = { id: ix('station_id'), t: ix('observation_time'), la: ix('latitude'), lo: ix('longitude'), tc: ix('temp_c'), dp: ix('dewpoint_c'), wd: ix('wind_dir_degrees'), ws: ix('wind_speed_kt'), wg: ix('wind_gust_kt'), vis: ix('visibility_statute_mi'), slp: ix('sea_level_pressure_mb'), wx: ix('wx_string'), fc: ix('flight_category') };
      const out = [], now = Date.now(), n = v => v === '' || v == null ? null : +v;
      for (let i = hi + 1; i < lines.length; i++) {
        const c = lines[i].split(','); if (c.length < 10) continue;
        const la = n(c[I.la]), lo = n(c[I.lo]), tc = n(c[I.tc]); if (la == null || lo == null || tc == null) continue;
        const ts = Date.parse(c[I.t]); if (!(now - ts < 3 * 3600e3)) continue;
        out.push([c[I.id], +la.toFixed(3), +lo.toFixed(3), tc, n(c[I.dp]), c[I.wd] === 'VRB' ? -1 : n(c[I.wd]), n(c[I.ws]), n(c[I.wg]), n(c[I.vis]), n(c[I.slp]), (c[I.wx] || '').slice(0, 20), c[I.fc] || '', Math.round(ts / 60000)]);
      }
      res = new Response(JSON.stringify({ updated: new Date().toISOString(), source: 'NOAA Aviation Weather Center (METAR)', f: ['id', 'lat', 'lon', 't', 'dew', 'wdir', 'wkt', 'gkt', 'vis_mi', 'slp', 'wx', 'cat', 'min'], s: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
      ctx.waitUntil(caches.default.put(ck, res.clone()));
    } catch (e) { return cors(req, new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { 'Content-Type': 'application/json' } })); }
  }
  return cors(req, res);
}

/* last 48 h of METAR observations for up to 3 stations (NOAA AWC data API), used by Windrova Smart to score models; cached 30 min */
async function metarHist(req, url, ctx) {
  const ids = (url.searchParams.get('ids') || '').toUpperCase().split(',').filter(x => /^[A-Z0-9]{3,5}$/.test(x)).slice(0, 3);
  if (!ids.length) return cors(req, new Response('{"error":"ids"}', { status: 400, headers: { 'Content-Type': 'application/json' } }));
  const ck = new Request('https://cache.windrova/metarhist-v1/' + ids.sort().join(','));
  let res = await caches.default.match(ck);
  if (!res) {
    try {
      const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${ids.join(',')}&format=json&hours=48`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) throw new Error('awc ' + r.status);
      const j = await r.json(), out = {};
      for (const o of Array.isArray(j) ? j : []) {
        const id = o.icaoId || o.stationId; if (!id) continue;
        const ts = o.obsTime ? o.obsTime * 1000 : Date.parse(o.reportTime || ''); if (!ts) continue;
        const tc = o.temp == null ? null : +o.temp, wk = o.wspd == null || o.wspd === 'VRB' ? null : +o.wspd;
        if (tc == null && wk == null) continue;
        (out[id] = out[id] || []).push([Math.round(ts / 60000), tc, wk, o.elev == null ? null : +o.elev]);
      }
      for (const k in out) out[k].sort((a, b) => a[0] - b[0]);
      res = new Response(JSON.stringify({ f: ['min', 't', 'wkt', 'elev'], s: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1800' } });
      ctx.waitUntil(caches.default.put(ck, res.clone()));
    } catch (e) { return cors(req, new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { 'Content-Type': 'application/json' } })); }
  }
  return cors(req, res);
}

/* last 24 h at one live station for the popup chart: METAR (NOAA AWC) or NDBC buoy (realtime2, public domain); cached 20 min */
async function stnHist(req, url, ctx) {
  const k = url.searchParams.get('k') === 'b' ? 'b' : 'm', id = (url.searchParams.get('id') || '').toUpperCase();
  const bad = () => cors(req, new Response('{"error":"id"}', { status: 400, headers: { 'Content-Type': 'application/json' } }));
  if (!(k === 'm' ? /^[A-Z0-9]{3,5}$/ : /^[A-Z0-9]{4,7}$/).test(id)) return bad();
  const ck = new Request(`https://cache.windrova/stnhist-v1/${k}/${id}`);
  let res = await caches.default.match(ck);
  if (!res) {
    try {
      const out = [], since = Date.now() - 24 * 3600e3;
      if (k === 'm') {
        const r = await fetch(`https://aviationweather.gov/api/data/metar?ids=${id}&format=json&hours=24`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('awc ' + r.status);
        const j = await r.json();
        for (const o of Array.isArray(j) ? j : []) {
          const ts = o.obsTime ? o.obsTime * 1000 : Date.parse(o.reportTime || ''); if (!ts || ts < since) continue;
          const n = v => v == null || v === '' || isNaN(+v) ? null : +v;
          out.push([Math.round(ts / 60000), n(o.wspd), n(o.wgst), n(o.wdir), n(o.temp), null]);
        }
      } else {
        const r = await fetch(`https://www.ndbc.noaa.gov/data/realtime2/${id}.txt`, { headers: { 'User-Agent': 'windrova.com contact halewoodsystems@gmail.com' }, signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error('ndbc ' + r.status);
        const lines = (await r.text()).split('\n');
        for (const ln of lines) {
          if (!ln || ln[0] === '#') continue;
          const c = ln.trim().split(/\s+/); if (c.length < 15) continue;
          const ts = Date.UTC(+c[0], +c[1] - 1, +c[2], +c[3], +c[4]); if (!(ts >= since)) break;
          const n = (v, f) => v == null || v === 'MM' || isNaN(+v) ? null : Math.round(+v * f * 10) / 10;
          out.push([Math.round(ts / 60000), n(c[6], 1.94384), n(c[7], 1.94384), n(c[5], 1), n(c[13], 1), n(c[8], 1)]);
        }
      }
      out.sort((a, b) => a[0] - b[0]);
      res = new Response(JSON.stringify({ f: ['min', 'wkt', 'gkt', 'wdir', 't', 'wvht'], k, id, o: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=1200' } });
      ctx.waitUntil(caches.default.put(ck, res.clone()));
    } catch (e) { return cors(req, new Response(JSON.stringify({ error: String(e) }), { status: 502, headers: { 'Content-Type': 'application/json' } })); }
  }
  return cors(req, res);
}

async function warnings(req, ctx) {
  const ck = new Request('https://cache.windrova/warnings-v1');
  let res = await caches.default.match(ck);
  if (!res) {
    const now = Date.now(), out = {};
    await Promise.all(Object.entries(MA_COUNTRIES).map(async ([slug, iso]) => {
      try {
        const r = await fetch('https://feeds.meteoalarm.org/api/v1/warnings/feeds-' + slug, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
        if (!r.ok) return;
        const j = await r.json(), items = [];
        for (const w of j.warnings || []) {
          const infos = (w.alert && w.alert.info) || [];
          const info = infos.find(i => /^en/i.test(i.language || '')) || infos[0]; if (!info) continue;
          const on = Date.parse(info.onset || info.effective), ex = Date.parse(info.expires);
          if (!(ex > now) || on > now + 48 * 3600e3) continue;
          const lv = ((info.parameter || []).find(p => p.valueName === 'awareness_level') || {}).value || '';
          const ty = ((info.parameter || []).find(p => p.valueName === 'awareness_type') || {}).value || '';
          const level = parseInt(lv, 10) || 1; if (level < 2) continue;
          items.push({ level, type: ty.split(';')[1] ? ty.split(';')[1].trim() : info.event, area: (info.area || []).map(a => a.areaDesc).join(', ').slice(0, 120), onset: info.onset || info.effective, expires: info.expires, active: on <= now, text: String(info.description || '').slice(0, 300) });
        }
        if (items.length) { items.sort((a, b) => b.level - a.level || Date.parse(a.onset) - Date.parse(b.onset)); out[iso] = { level: items[0].level, items: items.slice(0, 40) }; }
      } catch (e) {}
    }));
    res = new Response(JSON.stringify({ updated: new Date().toISOString(), source: 'MeteoAlarm (EUMETNET)', countries: out }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=900' } });
    ctx.waitUntil(caches.default.put(ck, res.clone()));
  }
  return cors(req, res);
}

/* ================= Private dashboard (/admin) — only for the owner ================= */
const CHECKS = [
  { id: 'windrova', name: 'Windrova website', url: 'https://windrova.com/' },
  { id: 'gfs', name: 'Windrova forecast data · GFS', url: 'https://windrova.com/data/latest.json', fresh: [12, 18] },
  { id: 'ecmwf', name: 'Windrova forecast data · ECMWF', url: 'https://windrova.com/data/ecmwf/latest.json', fresh: [22, 30] },
  { id: 'gem', name: 'Windrova forecast data · GEM', url: 'https://windrova.com/data/gem/latest.json', fresh: [22, 30] },
  { id: 'met', name: 'MET Norway (place forecasts source)', url: 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=38&lon=23' },
  { id: 'halewood', name: 'Halewood Systems website', url: 'https://halewoodsystems.com/' },
  { id: 'slipgate', name: 'Slipgate (itch.io)', url: 'https://halewood-systems.itch.io/slipgate' },
];

async function runCheck(c) {
  const t0 = Date.now();
  try {
    const r = await fetch(c.url.includes('?') ? c.url : c.url + '?nocache=' + t0, { headers: { 'User-Agent': UA }, cf: { cacheTtl: 0 } });
    const ms = Date.now() - t0;
    const out = { id: c.id, name: c.name, url: c.url, code: r.status, ms, state: r.ok ? 'up' : 'down', note: r.ok ? '' : 'HTTP ' + r.status };
    // 429 / 403 = the site answered but limits automatic checks (itch.io does this): it's online
    if (r.status === 429 || r.status === 403) { out.state = 'up'; out.note = 'online (site limits automatic checks)'; }
    if (r.ok && c.fresh) {
      const j = await r.json();
      const age = (Date.now() / 1000 - (j.runTime || 0)) / 3600;
      out.note = `model run ${j.run || '?'} · ${age.toFixed(1)} h old`;
      out.age = age;
      if (age > c.fresh[1]) out.state = 'down'; else if (age > c.fresh[0]) out.state = 'warn';
    } else if (ms > 4000 && out.state === 'up') { out.state = 'warn'; out.note = 'slow'; }
    return out;
  } catch (e) { return { id: c.id, name: c.name, url: c.url, state: 'down', ms: Date.now() - t0, note: String(e) }; }
}

async function lastWorkflow(env) {
  try {
    const h = { 'User-Agent': UA, Accept: 'application/vnd.github+json' };
    if (env.GH_TOKEN) h.Authorization = 'Bearer ' + String(env.GH_TOKEN).trim();
    const r = await fetch('https://api.github.com/repos/TpGrC/gustline/actions/workflows/forecast.yml/runs?per_page=5', { headers: h });
    if (!r.ok) return { error: 'GitHub ' + r.status };
    const j = await r.json();
    return { runs: (j.workflow_runs || []).map(x => ({ when: x.created_at, event: x.event, status: x.status, result: x.conclusion, url: x.html_url })) };
  } catch (e) { return { error: String(e) }; }
}

async function traffic(env) {
  const ACC = env.CF_ACCOUNT_ID || 'e2e39f7d447e8d78abfea9d4b2d7ec83';
  if (!env.CF_API_TOKEN) return { setup: true };
  const q = `query($a:String!,$s:Time!,$e:Time!){viewer{accounts(filter:{accountTag:$a}){
    hosts:rumPageloadEventsAdaptiveGroups(limit:20,filter:{datetime_geq:$s,datetime_lt:$e},orderBy:[count_DESC]){count sum{visits} dimensions{requestHost}}
    countries:rumPageloadEventsAdaptiveGroups(limit:10,filter:{datetime_geq:$s,datetime_lt:$e},orderBy:[count_DESC]){count dimensions{countryName}}
    pages:rumPageloadEventsAdaptiveGroups(limit:10,filter:{datetime_geq:$s,datetime_lt:$e},orderBy:[count_DESC]){count dimensions{requestHost requestPath}}
    refs:rumPageloadEventsAdaptiveGroups(limit:10,filter:{datetime_geq:$s,datetime_lt:$e},orderBy:[count_DESC]){count dimensions{refererHost}}
  }}}`;
  const ask = async (hours) => {
    const e = new Date(), s = new Date(e - hours * 3600e3);
    const r = await fetch('https://api.cloudflare.com/client/v4/graphql', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.CF_API_TOKEN).trim(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, variables: { a: String(ACC).trim(), s: s.toISOString(), e: e.toISOString() } }) });
    const j = await r.json();
    if (j.errors && j.errors.length) throw new Error(j.errors.map(x => x.message).join('; '));
    return j.data.viewer.accounts[0];
  };
  try { const [d1, d7] = await Promise.all([ask(24), ask(24 * 7)]); return { d1, d7 }; } catch (e) { return { error: String(e) }; }
}


async function earnings(env) {
  if (!env.STRIPE_KEY) return { setup: true };
  const h = { Authorization: 'Bearer ' + String(env.STRIPE_KEY).trim() };
  try {
    const since = Math.floor(Date.now() / 1000) - 30 * 86400;
    const [b, c] = await Promise.all([
      fetch('https://api.stripe.com/v1/balance', { headers: h }).then(r => r.json()),
      fetch('https://api.stripe.com/v1/charges?limit=100&created[gte]=' + since, { headers: h }).then(r => r.json()),
    ]);
    if (b.error) throw new Error(b.error.message);
    if (c.error) throw new Error(c.error.message);
    const paid = (c.data || []).filter(x => x.paid && !x.refunded);
    const eur = a => (a / 100).toLocaleString('en-GB', { style: 'currency', currency: 'EUR' });
    const sum = arr => arr.reduce((t, x) => t + x.amount, 0);
    const week = paid.filter(x => x.created > Date.now() / 1000 - 7 * 86400);
    return {
      available: eur(sum((b.available || []).filter(x => x.currency === 'eur'))),
      pending: eur(sum((b.pending || []).filter(x => x.currency === 'eur'))),
      d30: eur(sum(paid)), n30: paid.length, d7: eur(sum(week)), n7: week.length,
      last: paid.slice(0, 8).map(x => ({ when: x.created, amount: eur(x.amount), what: x.description || (x.metadata && x.metadata.product) || 'Payment' })),
    };
  } catch (e) { return { error: String(e) }; }
}

async function sessionSig(env, ts) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode('hm|' + String(env.ADMIN_PASSWORD).trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(String(ts))));
}
async function cookieOk(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const m = /(?:^|;\s*)hm=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('Cookie') || '');
  if (!m || Date.now() - +m[1] > 30 * 864e5) return false;
  return (await sessionSig(env, m[1])) === m[2];
}
function authOk(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const h = req.headers.get('Authorization') || '';
  if (!h.startsWith('Basic ')) return false;
  try { const [, pw] = atob(h.slice(6)).split(':'); return pw === String(env.ADMIN_PASSWORD).trim(); } catch (e) { return false; }
}

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function adminPage(req, env) {
  if (!env.ADMIN_PASSWORD) return new Response('Set the ADMIN_PASSWORD secret first.', { status: 503 });
  if (!authOk(req, env)) return new Response('Login required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Halewood dashboard"' } });
  const [checks, wf, tr, money, kl] = await Promise.all([Promise.all(CHECKS.map(runCheck)), lastWorkflow(env), traffic(env), earnings(env), kyro(env, 'list').then(r => r.json()).catch(e => ({ error: String(e) }))]);
  const mailUnread = env.MAILBOX ? await box(env, { op: 'list', box: 'in' }).then(r => r.unread).catch(() => 0) : 0;
  const bad = checks.filter(c => c.state !== 'up');
  const report = bad.length ? `Halewood dashboard problem report (${new Date().toISOString()}):\n` + bad.map(c => `- ${c.name}: ${c.state.toUpperCase()} ${c.note || ''} (${c.url}, HTTP ${c.code ?? '-'}, ${c.ms} ms)`).join('\n') +
    (wf.runs ? `\nLast forecast workflow runs:\n` + wf.runs.map(r => `  ${r.when} ${r.event} ${r.status}/${r.result}`).join('\n') : '') : '';
  const dot = s => s === 'up' ? '#2fd27a' : s === 'warn' ? '#ffbe3c' : '#ff5a5a';
  const rows = checks.map(c => `<tr><td><span class="d" style="background:${dot(c.state)}"></span>${esc(c.name)}</td><td>${c.state === 'up' ? 'Operational' : c.state === 'warn' ? 'Warning' : 'DOWN'}</td><td>${esc(c.note)}</td><td class="r">${c.ms} ms</td></tr>`).join('');
  const wfRows = wf.runs ? wf.runs.map(r => `<tr><td>${esc(new Date(r.when).toLocaleString('en-GB', { timeZone: 'Europe/Athens' }))}</td><td>${esc(r.event)}</td><td style="color:${r.result === 'success' ? '#2fd27a' : r.status !== 'completed' ? '#ffbe3c' : '#ff5a5a'}">${esc(r.result || r.status)}</td></tr>`).join('') : `<tr><td colspan="3">${esc(wf.error)}</td></tr>`;
  let traf;
  if (tr.setup) traf = `<p class="m">Visitor counting isn't connected yet (needs the CF_API_TOKEN secret).</p>`;
  else if (tr.error) traf = `<p class="m">Couldn't load traffic: ${esc(tr.error)}</p>`;
  else {
    const sum = (a, host) => (a.hosts || []).filter(x => !host || x.dimensions.requestHost.replace(/^www\./, '') === host).reduce((t, x) => [t[0] + x.count, t[1] + (x.sum.visits || 0)], [0, 0]);
    const card = (label, host) => { const a = sum(tr.d1, host), b = sum(tr.d7, host); return `<div class="k"><b>${label}</b><div class="big">${b[1]}</div><div class="m">visits · 7 days</div><div class="m">${a[1]} visits · ${a[0]} page views today (24 h)</div></div>`; };
    const list = (arr, f) => (arr || []).map(x => `<tr><td>${esc(f(x.dimensions) || '(direct)')}</td><td class="r">${x.count}</td></tr>`).join('') || '<tr><td class="m">No data yet</td></tr>';
    traf = `<div class="kp">${card('All sites')}${card('windrova.com', 'windrova.com')}${card('halewoodsystems.com', 'halewoodsystems.com')}</div>
      <div class="two"><div><h3>Top pages · 7 days</h3><table>${list(tr.d7.pages, d => d.requestHost + d.requestPath)}</table></div>
      <div><h3>Countries · 7 days</h3><table>${list(tr.d7.countries, d => d.countryName)}</table></div>
      <div><h3>Where visitors came from · 7 days</h3><table>${list(tr.d7.refs, d => d.refererHost)}</table></div></div>`;
  }
  let earn;
  if (money.setup) earn = `<p class="m">Earnings aren't connected yet (needs the STRIPE_KEY secret).</p>`;
  else if (money.error) earn = `<p class="m">Couldn't load earnings: ${esc(money.error)}</p>`;
  else earn = `<div class="kp"><div class="k"><b>Last 7 days</b><div class="big">${money.d7}</div><div class="m">${money.n7} payments</div></div>
      <div class="k"><b>Last 30 days</b><div class="big">${money.d30}</div><div class="m">${money.n30} payments</div></div>
      <div class="k"><b>Stripe balance</b><div class="big">${money.available}</div><div class="m">${money.pending} on the way</div></div></div>
      <h3>Latest payments</h3><table>${money.last.map(x => `<tr><td>${esc(new Date(x.when * 1000).toLocaleString('en-GB', { timeZone: 'Europe/Athens' }))}</td><td>${esc(x.what)}</td><td class="r">${x.amount}</td></tr>`).join('') || '<tr><td class="m">No payments yet</td></tr>'}</table>`;
  let kyroHtml;
  if (kl.error) kyroHtml = `<p class="m">Couldn't load licences: ${esc(kl.error)}</p>`;
  else {
    const L = kl.licences || [], pcs = L.reduce((t, x) => t + Object.keys(x.pcs || {}).length, 0);
    kyroHtml = `<div class="kp"><div class="k"><b>Activated keys</b><div class="big">${L.length}</div><div class="m">${pcs} PCs in total · max 3 per key</div></div><div class="k"><b>Keys sold</b><div class="big">${(kl.sales || []).length}</div><div class="m">keys ready to sell: ${Object.entries(kl.pool || {}).map(([p, n]) => p + ' ' + n).join(' · ')}</div></div><div class="k"><b>Blocked keys</b><div class="big">${(kl.blocked || []).length}</div><div class="m">blocked keys stop working on every PC</div></div></div>
      <h3>Keys</h3><div class="scroll"><table>${L.sort((a, b) => b.first - a.first).map(x => { const n = Object.keys(x.pcs || {}).length, bl = (kl.blocked || []).includes(x.serial), last = Math.max(...Object.values(x.pcs || {}).map(p => p.seen || 0), 0);
        return `<tr><td>Key #${x.serial}${bl ? ' <b style="color:#ff8080">BLOCKED</b>' : ''}</td><td>${n}/3 PCs</td><td class="m">last seen ${last ? esc(new Date(last).toLocaleDateString('en-GB')) : '-'}</td><td class="r"><a href="/admin/kyro?op=${bl ? 'unblock' : 'block'}&serial=${x.serial}">${bl ? 'Unblock' : 'Block'}</a> · <a href="/admin/kyro?op=reset&serial=${x.serial}">Reset PCs</a></td></tr>`; }).join('') || '<tr><td class="m">No activations yet</td></tr>'}</table></div>`;
  }
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><meta http-equiv="refresh" content="120"><title>Halewood dashboard</title>
<style>body{margin:0;background:#07090d;color:#e9eef5;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}main{max-width:1100px;margin:0 auto;padding:28px 18px 60px}
h1{font-size:24px;margin:0}h2{font-size:18px;margin:34px 0 12px}h3{font-size:14px;color:#8a97a8;margin:18px 0 8px;font-weight:600}
.top{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.m{color:#8a97a8;font-size:13px}
.sum{margin-top:18px;padding:16px 18px;border-radius:12px;font-weight:600}.ok{background:rgba(47,210,122,.12);color:#2fd27a}.bad{background:rgba(255,90,90,.12);color:#ff8080}
table{width:100%;border-collapse:collapse;background:#11161e;border:1px solid #1e2632;border-radius:12px;overflow:hidden}td{padding:11px 14px;border-bottom:1px solid #1e2632;vertical-align:top}tr:last-child td{border:0}.r{text-align:right;white-space:nowrap}
.d{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:10px}.scroll{overflow-x:auto}
.kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:14px}.k{background:#11161e;border:1px solid #1e2632;border-radius:12px;padding:16px}.big{font-size:34px;font-weight:800}
.two{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px}
button{background:#2f7bff;color:#fff;border:0;border-radius:10px;padding:12px 18px;font-weight:600;font-size:15px;cursor:pointer;min-height:44px}pre{white-space:pre-wrap;background:#11161e;border:1px solid #1e2632;border-radius:12px;padding:14px;font-size:13px;color:#c9d3df}
a{color:#7fb0ff}</style></head><body><main>
<div class="top"><div><h1>Halewood dashboard</h1><div class="m">Checked ${new Date().toLocaleString('en-GB', { timeZone: 'Europe/Athens' })} (Athens) · refreshes every 2 minutes</div></div><a href="/admin/mail" style="margin-right:14px">✉ Mail${mailUnread ? ` (${mailUnread} new)` : ''}</a><a href="">Refresh now</a></div>
<div class="sum ${bad.length ? 'bad' : 'ok'}">${bad.length ? `⚠ ${bad.length} problem${bad.length > 1 ? 's' : ''} found` : '✓ All systems operational'}</div>
${bad.length ? `<h2>Fix it with AI</h2><p class="m">Copy this report and paste it to Claude.</p><pre id="rep">${esc(report)}</pre><button onclick="navigator.clipboard.writeText(document.getElementById('rep').textContent).then(()=>this.textContent='Copied ✓')">Copy problem report</button>` : ''}
<h2>Status</h2><div class="scroll"><table>${rows}</table></div>
<h2>Traffic</h2>${traf}
<h2>Earnings</h2>${earn}
<h2 id="kyrofix">Kyrofix licences</h2>${kyroHtml}
<h2>Windrova forecast updates (GitHub)</h2><div class="scroll"><table>${wfRows}</table></div>
<p class="m" style="margin-top:30px">Only you can open this page (password protected).</p>
</main></body></html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

/* Cron: GitHub sometimes skips scheduled runs. If the forecast is getting old, start the update ourselves. */
async function watchdog(env) {
  if (!env.GH_TOKEN) return;
  try {
    const r = await fetch('https://windrova.com/data/latest.json?nocache=' + Date.now(), { headers: { 'User-Agent': UA } });
    const j = await r.json();
    const age = (Date.now() / 1000 - j.runTime) / 3600;
    if (age < 10.5) return;
    const w = await lastWorkflow(env);
    if (w.runs && w.runs.some(x => x.status !== 'completed')) return;   // one is already running
    await fetch('https://api.github.com/repos/TpGrC/gustline/actions/workflows/forecast.yml/dispatches', {
      method: 'POST', headers: { 'User-Agent': UA, Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + String(env.GH_TOKEN).trim() },
      body: JSON.stringify({ ref: 'main' }) });
  } catch (e) { }
}


/* Cron: GitHub runs the WildfireLive data job only a few times a day. Start it when the fire data is older than 40 minutes. */
async function fireWatchdog(env) {
  if (!env.GH_TOKEN) return;
  try {
    const j = await fetch('https://raw.githubusercontent.com/TpGrC/halewood-site/fire-data/fires.json?nocache=' + Date.now(), { headers: { 'User-Agent': UA } }).then(r => r.json());
    if ((Date.now() / 1000 - j.t) / 60 < 40) return;
    const H = { 'User-Agent': UA, Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + String(env.GH_TOKEN).trim() };
    const runs = await fetch('https://api.github.com/repos/TpGrC/halewood-site/actions/workflows/fires.yml/runs?per_page=3', { headers: H }).then(r => r.json()).catch(() => ({}));
    if (runs.workflow_runs && runs.workflow_runs.some(x => x.status !== 'completed')) return;
    await fetch('https://api.github.com/repos/TpGrC/halewood-site/actions/workflows/fires.yml/dispatches', { method: 'POST', headers: H, body: JSON.stringify({ ref: 'main' }) });
  } catch (e) { }
}

/* ================= Kyrofix licences: online activation, max 3 PCs per key, blockable keys ================= */
// Public half of the Halewood key that signs Kyrofix licence keys (the private half never leaves the owner's PC).
const KYRO_KEY_PUB = '3264b14662072bd73bcb2d78abb98422e2e8bf855c41e439e40afbc449f4b970';
// Gumroad product ids (public). A buyer's Gumroad licence key is exchanged for a Kyrofix key at halewoodsystems.com/activate/
const KYRO_PRODUCTS = { driver: 'SNpQyqRhBmnQhAtpDi9gEg==', cleaner: 'AEeC8eQQjzKvx-J_A15b1A==', backup: 'fTQozJDwsFyjDSiV7EV5kw==' , space: '', shredder: '', photo: '' };
const KYRO_NAMES = { driver: 'Kyrofix Driver Updater Pro', cleaner: 'Kyrofix Cleaner Pro', backup: 'Kyrofix Backup Pro', space: 'Kyrofix Space Pro', shredder: 'Kyrofix Shredder Pro', photo: 'Kyrofix Photo Cleaner Pro' };
async function gumroadCheck(license) {
  for (const [prod, pid] of Object.entries(KYRO_PRODUCTS)) {
    if (!pid) continue;
    const r = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: pid, license_key: license, increment_uses_count: 'false' }) }).catch(() => null);
    if (!r) return { error: 'net' };
    const j = await r.json().catch(() => ({}));
    if (j.success && j.purchase) return { prod, p: j.purchase };
  }
  return null;
}
async function redeem(req, env) {
  const body = await req.json().catch(() => ({}));
  const license = String(body.license || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 64);
  if (license.length < 16) return { ok: false, reason: 'bad' };
  const g = await gumroadCheck(license);
  if (!g) return { ok: false, reason: 'bad' };
  if (g.error) return { ok: false, reason: 'net' };
  const p = g.p;
  if (p.refunded || p.chargebacked || p.disputed) { await kyro(env, 'refund', { license }); return { ok: false, reason: 'refunded' }; }
  const lifetime = /life/i.test(String(p.variants || '') + ' ' + String(p.variants_and_quantity || ''));
  const r = await (await kyro(env, 'redeem', { license, product: g.prod, lifetime, created: Date.parse(p.sale_timestamp || p.created_at) || Date.now(), email: String(p.email || '').slice(0, 120) })).json();
  return r.ok ? { ...r, name: KYRO_NAMES[g.prod] } : r;
}
const KYRO_MAX_PCS = 3, KYRO_TOKEN_DAYS = 30, KYRO_STALE_DAYS = 45;
const hex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
const toHex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ED = { name: 'Ed25519' };

function b32decode(s) {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits = 0, val = 0; const out = [];
  for (const ch of s) { const i = A.indexOf(ch); if (i < 0) continue; val = (val << 5) | i; bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8; } }
  return new Uint8Array(out);
}

async function readKey(key) {
  let s = String(key || '').trim().toUpperCase();
  if (s.startsWith('KYRO')) s = s.slice(4);
  s = s.replace(/[^A-Z2-7]/g, '');
  const raw = b32decode(s);
  if (raw.length !== 72) return null;
  const payload = raw.slice(0, 8), sig = raw.slice(8);
  const pub = await crypto.subtle.importKey('raw', hex(KYRO_KEY_PUB), ED, false, ['verify']);
  const msg = new Uint8Array([...new TextEncoder().encode('KYROFIX'), ...payload]);
  if (!(await crypto.subtle.verify(ED, pub, sig, msg))) return null;
  const dv = new DataView(payload.buffer, payload.byteOffset, 8);
  const expDays = dv.getUint16(2), serial = dv.getUint32(4);
  const expires = expDays ? Date.UTC(2026, 0, 1) + expDays * 864e5 : 0;
  return { serial, expires };
}

export class Licenses {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async signer() {
    let k = await this.ctx.storage.get('signer');
    if (!k) {
      const kp = await crypto.subtle.generateKey(ED, true, ['sign', 'verify']);
      k = { priv: toHex(await crypto.subtle.exportKey('pkcs8', kp.privateKey)), pub: toHex(await crypto.subtle.exportKey('raw', kp.publicKey)) };
      await this.ctx.storage.put('signer', k);
    }
    return k;
  }
  async fetch(req) {
    const url = new URL(req.url), op = url.pathname.split('/').pop();
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
    if (op === 'pubkey') return json({ pub: (await this.signer()).pub });
    if (op === 'list') {
      const all = await this.ctx.storage.list({ prefix: 'lic:' });
      const blocked = (await this.ctx.storage.get('blocked')) || [];
      const pool = {}; for (const p of Object.keys(KYRO_PRODUCTS)) pool[p] = ((await this.ctx.storage.get('pool:' + p)) || []).length;
      const sales = [...(await this.ctx.storage.list({ prefix: 'gr:' })).values()].map(x => ({ product: x.product, lifetime: x.lifetime, when: x.when, serial: x.serial }));
      return json({ blocked, licences: [...all.values()], pool, sales });
    }
    if (op === 'block' || op === 'unblock') {
      const s = Number(body.serial); let b = (await this.ctx.storage.get('blocked')) || [];
      b = b.filter(x => x !== s); if (op === 'block') b.push(s);
      await this.ctx.storage.put('blocked', b); return json({ ok: true, blocked: b });
    }
    if (op === 'pool') {
      // key pool made on the owner's PC; upload is signed with the Kyrofix signing key, so nobody else can add keys
      const data = String(body.data || ''), sig = String(body.sig || '');
      const pub = await crypto.subtle.importKey('raw', hex(KYRO_KEY_PUB), ED, false, ['verify']);
      const ok = await crypto.subtle.verify(ED, pub, hex(sig), new Uint8Array([...new TextEncoder().encode('KYROPOOL'), ...new TextEncoder().encode(data)])).catch(() => false);
      if (!ok) return json({ ok: false, reason: 'sig' }, 403);
      const d = JSON.parse(data), last = (await this.ctx.storage.get('poolts')) || 0;
      if (!(d.ts > last)) return json({ ok: false, reason: 'replay' }, 403);
      await this.ctx.storage.put('poolts', d.ts);
      const out = {};
      for (const prod of Object.keys(KYRO_PRODUCTS)) {
        const cur = (await this.ctx.storage.get('pool:' + prod)) || [];
        for (const key of (d.keys[prod] || [])) if (!cur.includes(key) && await readKey(key)) cur.push(key);
        await this.ctx.storage.put('pool:' + prod, cur); out[prod] = cur.length;
      }
      return json({ ok: true, pool: out });
    }
    if (op === 'redeem') {
      const id = 'gr:' + body.license;
      const had = await this.ctx.storage.get(id);
      if (had) return json({ ok: true, ...had });
      const pool = (await this.ctx.storage.get('pool:' + body.product)) || [];
      if (!pool.length) return json({ ok: false, reason: 'empty' });
      const key = pool.shift(), k = await readKey(key);
      const rec = { key, product: body.product, lifetime: !!body.lifetime, expires: body.lifetime ? null : new Date(body.created + 365 * 864e5).toISOString().slice(0, 10) };
      if (!body.lifetime) await this.ctx.storage.put('exp:' + k.serial, body.created + 365 * 864e5);
      await this.ctx.storage.put(id, { ...rec, serial: k.serial, email: body.email, when: Date.now() });
      await this.ctx.storage.put('pool:' + body.product, pool);
      return json({ ok: true, ...rec });
    }
    if (op === 'refund') {   // refunded or charged back on Gumroad: the key stops working everywhere
      const had = await this.ctx.storage.get('gr:' + body.license);
      if (had) { let b = (await this.ctx.storage.get('blocked')) || []; if (!b.includes(had.serial)) b.push(had.serial); await this.ctx.storage.put('blocked', b); }
      return json({ ok: true });
    }
    if (op === 'reset') { await this.ctx.storage.delete('lic:' + Number(body.serial)); return json({ ok: true }); }
    // activate / deactivate need a real Halewood-signed key
    const k = await readKey(body.key);
    const mid = String(body.mid || '').replace(/[^a-f0-9]/g, '').slice(0, 64);
    if (!k || mid.length < 16) return json({ ok: false, reason: 'bad' });
    const soldExp = await this.ctx.storage.get('exp:' + k.serial);   // 1-year sale: expiry kept here, key itself has none
    if (soldExp && (!k.expires || soldExp < k.expires)) k.expires = soldExp;
    if (k.expires && k.expires < Date.now()) return json({ ok: false, reason: 'expired', expires: new Date(k.expires).toISOString().slice(0, 10) });
    if (((await this.ctx.storage.get('blocked')) || []).includes(k.serial)) return json({ ok: false, reason: 'blocked' });
    const id = 'lic:' + k.serial, now = Date.now();
    const rec = (await this.ctx.storage.get(id)) || { serial: k.serial, first: now, pcs: {} };
    if (op === 'deactivate') { delete rec.pcs[mid]; await this.ctx.storage.put(id, rec); return json({ ok: true }); }
    if (!rec.pcs[mid]) {
      const ids = Object.keys(rec.pcs);
      if (ids.length >= KYRO_MAX_PCS) {
        // a PC not seen for 45 days (old or reinstalled Windows) frees its place automatically
        const old = ids.sort((a, b) => rec.pcs[a].seen - rec.pcs[b].seen)[0];
        if (now - rec.pcs[old].seen > KYRO_STALE_DAYS * 864e5) delete rec.pcs[old];
        else return json({ ok: false, reason: 'limit', max: KYRO_MAX_PCS });
      }
      rec.pcs[mid] = { first: now };
    }
    rec.pcs[mid].seen = now; rec.pcs[mid].ver = String(body.ver || '').slice(0, 12);
    await this.ctx.storage.put(id, rec);
    // short-lived token for this PC only; the app renews it online every few weeks
    const exp = Math.min(now + KYRO_TOKEN_DAYS * 864e5, k.expires || Infinity);
    const payload = new TextEncoder().encode(JSON.stringify({ s: k.serial, m: mid, e: Math.floor(exp / 1000), k: k.expires ? Math.floor(k.expires / 1000) : 0 }));
    const sg = await this.signer();
    const priv = await crypto.subtle.importKey('pkcs8', hex(sg.priv), ED, false, ['sign']);
    const sig = await crypto.subtle.sign(ED, priv, new Uint8Array([...new TextEncoder().encode('KYROTOKEN'), ...payload]));
    return json({ ok: true, token: b64u(payload) + '.' + b64u(sig), serial: k.serial, expires: k.expires ? new Date(k.expires).toISOString().slice(0, 10) : null, pcs: Object.keys(rec.pcs).length, max: KYRO_MAX_PCS });
  }
}

function kyro(env, op, body) {
  const stub = env.LICENSES.get(env.LICENSES.idFromName('main'));
  return stub.fetch('https://do/' + op, body ? { method: 'POST', body: JSON.stringify(body) } : {});
}

const num = (v, lo, hi) => { const n = parseFloat(v); return isFinite(n) && n >= lo && n <= hi ? n : null; };



/* ---------- Archstride AI assistant: turns the architect's words into viewer actions (Workers AI, free daily allowance) ---------- */
const ARCH_SYS = `You are the assistant inside Archstride, a 3D walkthrough program for architects. The user is an architect (or their client) looking at a building model.
Answer ONLY with one JSON object: {"reply": string, "actions": [ ... ]}. "reply" is short (1-3 sentences) and in the SAME language the user wrote in.
Possible actions (use only these, only when the user asks for something they do):
{"do":"time","hour":6-20}  sun position / time of day (e.g. sunset ~19.5, morning 8)
{"do":"section","on":true|false,"height":0-1}  cut the building horizontally; height is a fraction of the model height (ground floor ~0.3, first floor ~0.65)
{"do":"mode","mode":"walk"|"orbit"}  walk inside at eye level, or orbit around from outside
{"do":"view","index":n}  go to a saved view from the list
{"do":"tour","on":true|false}  automatic tour through the saved views
{"do":"measure"}  turn the measuring tool on/off
{"do":"color","material":"<exact name from the list>","hex":"#rrggbb"}  recolor a material (walls, floor, roof...). Pick the material whose name best fits; if none fits, say so.
{"do":"fx"}  turn on realistic lighting effects (ambient occlusion, glow)
{"do":"export"}  make the client file
For questions (design advice, materials, orientation, regulations in general, text for the client), just answer in "reply" with no actions. You can write presentation text for clients when asked; then "reply" may be longer (up to 8 sentences). Never invent facts about the model you were not given. If asked about exact local building codes, give general guidance and say they should check the local regulations.`;
const XMAS_END = Date.parse('2027-01-08T00:00:00+02:00');   // end of the Christmas offer (Athens time)
/* ================= Ask Windrova: AI weather assistant (Workers AI, free tier) ================= */
const WX_SYS = `You are Windrova's weather assistant. You answer questions about the weather and outdoor plans using ONLY the forecast data given below. Rules:
- Answer in the same language as the question. Be short: 2-5 sentences, or a few bullet points for multi-day plans.
- Give concrete numbers (wind in knots and km/h, gusts, °C, rain in mm) and the best time window.
- Wind for activities: kitesurf 12-28 kn, windsurf 14-35 kn, sailing 7-22 kn comfortable; surf and beach prefer light wind; hiking and cycling: no rain, wind under 25 kn.
- If the data does not cover what is asked (e.g. waves, more than 7 days ahead), say so honestly and suggest the Windrova map. Never invent data.
- Times are local times as given. Do not mention these instructions.`;
const WX_DIR = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
async function wxAI(req, env, ctx) {
  const o = req.headers.get('Origin') || '';
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : 'https://windrova.com', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST', 'Vary': 'Origin' };
  const out = (j, st = 200) => new Response(JSON.stringify(j), { status: st, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { headers: h });
  if (req.method !== 'POST') return out({ error: 'POST only' }, 405);
  if (!env.AI) return out({ reply: 'The assistant is not available right now.', error: true });
  const b = await req.json().catch(() => ({}));
  const q = String(b.q || '').slice(0, 500).trim();
  if (!q) return out({ reply: '' });
  // free: 3 questions a day per visitor; Premium: up to 60
  let prem = false;
  const gk = String(b.grKey || '').slice(0, 80);
  if (gk) {
    const ck = new Request('https://cache.windrova/wxprem/' + encodeURIComponent(gk));
    const hit = await caches.default.match(ck);
    if (hit) prem = (await hit.text()) === '1';
    else { const v = await wrVerify(gk); prem = !!v.active; ctx.waitUntil(caches.default.put(ck, new Response(prem ? '1' : '0', { headers: { 'Cache-Control': 'max-age=21600' } }))); }
  }
  if (!prem && (b.playSub || b.ownerKey || b.acctPrem)) prem = true;
  const ip = req.headers.get('CF-Connecting-IP') || 'x', day = new Date().toISOString().slice(0, 10);
  const rk = new Request(`https://cache.windrova/wxq/${day}/${ip}`);
  const used = +(await (await caches.default.match(rk))?.text() || 0), cap = prem ? 60 : (Date.now() < XMAS_END ? 15 : 3);   // Christmas offer: 15 a day for everyone until 7 Jan 2027
  if (used >= cap) return out({ limit: true, premium: prem, reply: '' });
  // where: a place named in the question, else the point the user has open / the map centre
  let lat = num(b.lat, -90, 90), lon = num(b.lon, -180, 180), place = '', geo = false;
  const dbg = [];
  let pn = String(b.askedPlace || '').slice(0, 80);
  if (!b.skipExtract) try {
    const x = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: 'Extract the place the user asks about (city, beach, island, spot), written in English with its country if you know it. Reply with JSON only: {"place":"Paros, Greece"} or {"place":""} if no place is named.' }, { role: 'user', content: q }], max_tokens: 40, temperature: 0 });
    const rr = x && x.response;
    if (rr && typeof rr === 'object') pn = String(rr.place || ''); else { const t = String(rr || ''); try { pn = String(JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).place || ''); } catch (e) { dbg.push('parse:' + t.slice(0, 80)); } }
    pn = pn.trim();
  } catch (e) { dbg.push('ex:' + String(e && e.message).slice(0, 120)); }
  if (pn && !b.skipExtract) {
    const g = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(pn)}&limit=1`, { headers: { 'User-Agent': UA } }).then(r => r.ok ? r.json() : (dbg.push('photon:' + r.status), null)).catch(e => (dbg.push('photon:' + e), null));
    const f = g && g.features && g.features[0];
    if (f) { geo = true; lon = f.geometry.coordinates[0]; lat = f.geometry.coordinates[1]; place = [f.properties.name, f.properties.state, f.properties.country].filter(Boolean).join(', '); }
    else return out({ geocode: pn, dbg });  // let the browser find the place, then ask again
  }
  if (b.skipExtract && b.pname) { place = String(b.pname).slice(0, 80); geo = true; }
  if (lat === null || lon === null) return out({ reply: 'Tap a place on the map or name a place in your question.', needPlace: true });
  if (!place) place = String(b.pname || '').slice(0, 80) || `${(+lat).toFixed(2)}°, ${(+lon).toFixed(2)}°`;
  const la = lat.toFixed(2), lo = lon.toFixed(2);
  const mk = new Request(`https://cache.windrova/met/${la}/${lo}`);
  let mr = await caches.default.match(mk);
  if (!mr) { const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${la}&lon=${lo}`, { headers: { 'User-Agent': UA } }); if (!r.ok) return out({ reply: 'Forecast unavailable right now, try again soon.', error: true }); mr = new Response(r.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } }); ctx.waitUntil(caches.default.put(mk, mr.clone())); }
  const fc = await mr.json();
  const off = Number.isFinite(+b.tzo) && Math.abs(+b.tzo) <= 840 && !geo ? +b.tzo : Math.round(lon / 15) * 60; // minutes east of UTC
  const lines = [];
  for (const x of fc.properties.timeseries) {
    const t = new Date(Date.parse(x.time) + off * 60000), hh = t.getUTCHours(), hrs = (Date.parse(x.time) - Date.now()) / 36e5;
    if (hrs < -1 || hrs > 170) continue;
    if (hrs > 60 ? hh % 6 : hh % 3) continue;
    const d = x.data.instant.details, n = x.data.next_6_hours || x.data.next_1_hours || {}, kn = v => Math.round(v * 1.94384);
    lines.push(`${t.toUTCString().slice(0, 11)} ${String(hh).padStart(2, '0')}h: wind ${kn(d.wind_speed)}kn${d.wind_speed_of_gust != null ? ' gust ' + kn(d.wind_speed_of_gust) + 'kn' : ''} from ${WX_DIR[Math.round(d.wind_from_direction / 45) % 8]}, ${Math.round(d.air_temperature)}°C, cloud ${Math.round(d.cloud_area_fraction)}%, rain ${n.details ? n.details.precipitation_amount : 0}mm${n.summary ? ' (' + n.summary.symbol_code.replace(/_/g, ' ') + ')' : ''}`);
  }
  const now = new Date(Date.now() + off * 60000).toUTCString().slice(0, 22);
  const hist = (Array.isArray(b.history) ? b.history : []).slice(-4).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 600) }));
  try {
    const r = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: `${WX_SYS}\n\nPlace: ${place || 'selected point'} (${la}, ${lo}). Local time now: ${now}.\nForecast (local time):\n${lines.join('\n')}` }, ...hist, { role: 'user', content: q }], max_tokens: 400, temperature: 0.3 });
    ctx.waitUntil(caches.default.put(rk, new Response(String(used + 1), { headers: { 'Cache-Control': 'max-age=90000' } })));
    return out({ dbg, reply: String(r && r.response || '').trim().slice(0, 2500), place: place || null, lat: +la, lon: +lo, left: cap - used - 1, premium: prem });
  } catch (e) {
    const busy = /limit|quota|429|neuron/i.test(String(e && e.message));
    return out({ reply: busy ? 'The assistant has reached today\'s limit. Try again tomorrow.' : 'The assistant is not available right now.', error: true });
  }
}

async function archAI(req, env) {
  const o = req.headers.get('Origin') || '';
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': o || '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST', 'Vary': 'Origin' };
  if (req.method === 'OPTIONS') return new Response(null, { headers: h });
  if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: h });
  if (!env.AI) return new Response(JSON.stringify({ reply: 'AI is not available right now.', actions: [] }), { headers: h });
  const b = await req.json().catch(() => ({}));
  const q = String(b.q || '').slice(0, 1200).trim();
  if (!q) return new Response(JSON.stringify({ reply: '', actions: [] }), { headers: h });
  const c = b.ctx || {};
  const ctx = `Model: ${String(c.model || 'demo house').slice(0, 80)}. Size (m): ${String(c.size || '?').slice(0, 40)}. Mode: ${c.mode === 'walk' ? 'walk' : 'orbit'}. Time: ${Number(c.time) || 15}.
Saved views: ${(Array.isArray(c.views) ? c.views : []).slice(0, 30).map((v, i) => i + '=' + String(v).slice(0, 40)).join(', ') || 'none'}.
Materials: ${(Array.isArray(c.materials) ? c.materials : []).slice(0, 60).map(m => String(m).slice(0, 40)).join(', ') || 'none'}.`;
  const hist = (Array.isArray(b.history) ? b.history : []).slice(-6).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 800) }));
  try {
    const r = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', { messages: [{ role: 'system', content: ARCH_SYS + '\n\n' + ctx }, ...hist, { role: 'user', content: q }], max_tokens: 600, temperature: 0.3 });
    let t = String(r && (r.response ?? '') || '');
    if (typeof r?.response === 'object') t = JSON.stringify(r.response);
    let out; try { out = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch { out = { reply: t.trim(), actions: [] }; }
    out = { reply: String(out.reply || '').slice(0, 3000), actions: Array.isArray(out.actions) ? out.actions.slice(0, 10) : [] };
    return new Response(JSON.stringify(out), { headers: h });
  } catch (e) {
    const busy = /limit|quota|429|neuron/i.test(String(e && e.message));
    return new Response(JSON.stringify({ reply: busy ? 'The AI assistant has reached today\'s limit. Try again tomorrow.' : 'The AI assistant is not available right now.', actions: [], error: true }), { headers: h });
  }
}

/* ---------- Windrova accounts: log in with the email used to buy Premium (magic link, no password) ----------
   email -> Gumroad licence key is learned from (1) Gumroad's sale ping, (2) a key typed into Windrova once.
   Premium is always re-checked against Gumroad, so a cancelled or refunded subscription ends on every device. */
const WR_PID = 'fkWVzHnsXv4o39gpvn-LHg==';
const normEmail = e => String(e || '').trim().toLowerCase();
const okEmail = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(e);
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
async function wrVerify(key) {
  const r = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: WR_PID, license_key: key, increment_uses_count: 'false' }) }).catch(() => null);
  if (!r) return { error: 'net' };
  if (r.status >= 500) return { error: 'net' };
  const j = await r.json().catch(() => ({})), p = j.purchase || {};
  return { ok: !!j.success, email: normEmail(p.email), active: !!(j.success && !p.refunded && !p.chargebacked && !p.disputed && !p.subscription_ended_at && !p.subscription_failed_at) };
}
// ---- live user weather reports (Waze-style), fixed types only, no free text ----
const RTYPES = ['sun','cloud','rain','heavyrain','hail','snow','fog','storm','calm','wind','strongwind','thermal','flood','waves'];
export class Reports {
  constructor(ctx, env) { this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS r(id INTEGER PRIMARY KEY AUTOINCREMENT, lat REAL, lon REAL, ty TEXT, kt INTEGER, at INTEGER);
      CREATE INDEX IF NOT EXISTS r_at ON r(at);
      CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, n INTEGER, win INTEGER);`); }
  limit(k, max, win) { const now = Date.now(), r = this.sql.exec('SELECT n,win FROM rl WHERE k=?', k).toArray()[0];
    if (!r || now - r.win > win) { this.sql.exec('INSERT OR REPLACE INTO rl(k,n,win) VALUES(?,?,?)', k, 1, now); return true; }
    if (r.n >= max) return false; this.sql.exec('UPDATE rl SET n=n+1 WHERE k=?', k); return true; }
  async fetch(req) {
    const u = new URL(req.url), now = Date.now(), json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
    this.sql.exec('DELETE FROM r WHERE at<?', now - 6 * 3600e3);
    if (req.method === 'POST') {
      const b = await req.json().catch(() => ({})), ip = req.headers.get('x-ip') || '?';
      const lat = +b.lat, lon = +b.lon, ty = String(b.ty || ''), kt = b.kt == null || b.kt === '' ? null : Math.round(+b.kt);
      if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !RTYPES.includes(ty) || (kt != null && !(kt >= 0 && kt <= 120))) return json({ ok: false }, 400);
      if (!this.limit('m:' + ip, 1, 90e3) || !this.limit('d:' + ip, 15, 864e5) || !this.limit('all', 3000, 3600e3)) return json({ ok: false, limit: true }, 429);
      this.sql.exec('INSERT INTO r(lat,lon,ty,kt,at) VALUES(?,?,?,?,?)', Math.round(lat * 1000) / 1000, Math.round(lon * 1000) / 1000, ty, kt, now);
      return json({ ok: true });
    }
    const bb = (u.searchParams.get('bbox') || '-180,-90,180,90').split(',').map(Number);
    const rows = this.sql.exec('SELECT lat,lon,ty,kt,at FROM r WHERE at>? AND lon>=? AND lat>=? AND lon<=? AND lat<=? ORDER BY at DESC LIMIT 500', now - 3 * 3600e3, bb[0], bb[1], bb[2], bb[3]).toArray();
    return json({ r: rows.map(x => [x.lat, x.lon, x.ty, x.kt, x.at]) });
  }
}

// ---- spot weather alerts: double opt-in email, checked every 3 h ----
export class Alerts {
  constructor(ctx, env) { this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS a(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, lat REAL, lon REAL, name TEXT, c TEXT, lang TEXT, tok TEXT UNIQUE, ok INTEGER DEFAULT 0, lastk TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, n INTEGER, win INTEGER);
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);`);
    // browser push: push = subscription JSON, pe = its endpoint; ok = alert active, eok = email confirmed
    try { this.sql.exec('ALTER TABLE a ADD COLUMN push TEXT'); } catch (e) {}
    try { this.sql.exec('ALTER TABLE a ADD COLUMN pe TEXT'); } catch (e) {}
    try { this.sql.exec('ALTER TABLE a ADD COLUMN eok INTEGER DEFAULT 0'); this.sql.exec('UPDATE a SET eok=ok'); } catch (e) {} }
  limit(k, max, win) { const now = Date.now(), r = this.sql.exec('SELECT n,win FROM rl WHERE k=?', k).toArray()[0];
    if (!r || now - r.win > win) { this.sql.exec('INSERT OR REPLACE INTO rl(k,n,win) VALUES(?,?,?)', k, 1, now); return true; }
    if (r.n >= max) return false; this.sql.exec('UPDATE rl SET n=n+1 WHERE k=?', k); return true; }
  async fetch(req) {
    const op = new URL(req.url).pathname.split('/').pop(), b = await req.json().catch(() => ({})), now = Date.now();
    const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
    if (op === 'vapid') { // one VAPID key pair for the site, made on first use and kept here
      let r = this.sql.exec("SELECT v FROM kv WHERE k='vapid'").toArray()[0];
      if (!r) { const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
        const v = JSON.stringify({ jwk: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64uEnc(await crypto.subtle.exportKey('raw', kp.publicKey)) });
        this.sql.exec("INSERT OR IGNORE INTO kv(k,v) VALUES('vapid',?)", v); r = this.sql.exec("SELECT v FROM kv WHERE k='vapid'").toArray()[0]; }
      return json(JSON.parse(r.v));
    }
    if (op === 'new') {
      const e = String(b.email || '').trim().toLowerCase(), p = pushOk(b.push);
      if ((!e && !p) || (e && !/^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/.test(e)) || !isFinite(+b.lat) || !isFinite(+b.lon)) return json({ ok: false, error: 'bad' }, 400);
      if (!this.limit('ip:' + (b.ip || '?'), 5, 864e5) || !this.limit('em:' + (e || p.endpoint), 5, 864e5)) return json({ ok: false, error: 'slow' }, 429);
      if (e && this.sql.exec('SELECT COUNT(*) n FROM a WHERE email=? AND eok=1', e).toArray()[0].n >= 3) return json({ ok: false, error: 'max' }, 400);
      if (p && this.sql.exec('SELECT COUNT(*) n FROM a WHERE pe=? AND ok=1', p.endpoint).toArray()[0].n >= 3) return json({ ok: false, error: 'max' }, 400);
      const tok = crypto.randomUUID().replace(/-/g, '');
      this.sql.exec('INSERT INTO a(email,lat,lon,name,c,lang,tok,at,push,pe,ok,eok) VALUES(?,?,?,?,?,?,?,?,?,?,?,0)', e, +(+b.lat).toFixed(3), +(+b.lon).toFixed(3), String(b.name || '').slice(0, 80), JSON.stringify(b.c || {}), b.lang === 'el' ? 'el' : 'en', tok, now, p ? JSON.stringify(p) : null, p ? p.endpoint : null, p ? 1 : 0);
      this.sql.exec('DELETE FROM a WHERE ok=0 AND at<?', now - 3 * 864e5);
      return json({ ok: true, tok, email: e, push: !!p });
    }
    if (op === 'confirm') { const r = this.sql.exec('SELECT id FROM a WHERE tok=?', String(b.tok || '')).toArray()[0]; if (!r) return json({ ok: false });
      this.sql.exec('UPDATE a SET ok=1, eok=1 WHERE id=?', r.id); return json({ ok: true }); }
    if (op === 'off') { this.sql.exec('DELETE FROM a WHERE tok=?', String(b.tok || '')); return json({ ok: true }); }
    if (op === 'unpush') { this.sql.exec('DELETE FROM a WHERE id=? AND eok=0', +b.id); this.sql.exec('UPDATE a SET push=NULL, pe=NULL WHERE id=?', +b.id); return json({ ok: true }); }
    if (op === 'list') return json({ a: this.sql.exec('SELECT id,email,eok,push,lat,lon,name,c,lang,tok,lastk FROM a WHERE ok=1 ORDER BY id LIMIT 500').toArray() });
    if (op === 'mark') { this.sql.exec('UPDATE a SET lastk=? WHERE id=?', String(b.k), +b.id); return json({ ok: true }); }
    return json({ ok: false }, 404);
  }
}
const alertDO = (env, op, body) => env.ALERTS.get(env.ALERTS.idFromName('windrova')).fetch('https://al/' + op, { method: 'POST', body: JSON.stringify(body || {}) }).then(r => r.json());
const AL_TXT = {
  en: { cs: 'Confirm your Windrova weather alert', ch: 'Tap the link to switch on your weather alert for', cf: 'If you did not ask for this, ignore this email.', as: 'Windrova alert', ah: 'Your conditions are forecast at', off: 'Stop this alert', ok: 'Your alert is on. We will email you when the forecast matches.', gone: 'Your alert is switched off.', bad: 'This link is not valid any more.' },
  el: { cs: 'Επιβεβαίωσε την ειδοποίηση καιρού Windrova', ch: 'Πάτα τον σύνδεσμο για να ενεργοποιήσεις την ειδοποίηση καιρού για', cf: 'Αν δεν το ζήτησες εσύ, αγνόησε αυτό το email.', as: 'Ειδοποίηση Windrova', ah: 'Οι συνθήκες σου προβλέπονται στο', off: 'Σταμάτα αυτή την ειδοποίηση', ok: 'Η ειδοποίηση ενεργοποιήθηκε. Θα σου στείλουμε email όταν η πρόγνωση ταιριάζει.', gone: 'Η ειδοποίηση σταμάτησε.', bad: 'Ο σύνδεσμος δεν ισχύει πια.' } };
async function alertMail(env, to, subject, text) {
  if (!env.RESEND_KEY) return false;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.RESEND_KEY).trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `Windrova <noreply@${MAIL_DOMAIN}>`, to: [to], subject, text, reply_to: `support@${MAIL_DOMAIN}` }) }).catch(() => null);
  return !!(r && r.ok);
}
const API_BASE = 'https://windrova-api.thomaslipknot1.workers.dev';
// ---- Web Push (VAPID, RFC 8292) with aes128gcm payload encryption (RFC 8291), WebCrypto only ----
const b64uEnc = buf => { let s = ''; for (const x of new Uint8Array(buf)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64uDec = str => { const s = atob(String(str).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(str).length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };
function pushOk(p) {
  try { if (!p || typeof p !== 'object') return null; const u = new URL(String(p.endpoint || '')), k = p.keys || {};
    if (u.protocol !== 'https:' || String(p.endpoint).length > 1000) return null;
    if (b64uDec(k.p256dh).length !== 65 || b64uDec(k.auth).length !== 16) return null;
    return { endpoint: String(p.endpoint), keys: { p256dh: String(k.p256dh), auth: String(k.auth) } }; } catch (e) { return null; }
}
let VAPID = null;
async function vapidKeys(env) {
  if (VAPID) return VAPID;
  const v = await alertDO(env, 'vapid');
  VAPID = { pub: v.pub, key: await crypto.subtle.importKey('jwk', v.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']) };
  return VAPID;
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hmac = async (key, data) => new Uint8Array(await crypto.subtle.sign('HMAC', await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
async function pushEncrypt(sub, payload, salt, asKeys) {
  const te = new TextEncoder(), ua = b64uDec(sub.keys.p256dh), auth = b64uDec(sub.keys.auth);
  const as = asKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hmac(await hmac(auth, ecdh), cat(te.encode('WebPush: info\0'), ua, asPub, new Uint8Array([1])));
  salt = salt || crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), cat(te.encode(payload), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, 65]), asPub, ct);
}
async function vapidAuth(env, endpoint) {
  const { pub, key } = await vapidKeys(env), te = new TextEncoder();
  const h = b64uEnc(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), c = b64uEnc(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `mailto:support@${MAIL_DOMAIN}` })));
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(h + '.' + c));
  return `vapid t=${h}.${c}.${b64uEnc(sig)}, k=${pub}`;
}
async function webPush(env, sub, payload) {
  const body = await pushEncrypt(sub, payload);
  const r = await fetch(sub.endpoint, { method: 'POST', headers: { Authorization: await vapidAuth(env, sub.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'normal' }, body }).catch(() => null);
  return r ? r.status : 0;
}
// send one alert by every channel it has: email (only once confirmed) and browser push
async function alertNotify(env, al, subject, text, body) {
  let ok = false;
  if (al.email && al.eok) ok = await alertMail(env, al.email, subject, text) || ok;
  if (al.push) { let sub = null; try { sub = JSON.parse(al.push); } catch (e) {}
    if (sub) { const st = await webPush(env, sub, JSON.stringify({ t: subject, b: body, u: `https://windrova.com/#${al.lat},${al.lon},10`, tok: al.tok, l: al.lang }));
      if (st === 404 || st === 410) await alertDO(env, 'unpush', { id: al.id }); else if (st >= 200 && st < 300) ok = true; } }
  return ok;
}
async function alertsApi(req, env, url) {
  const op = url.pathname.split('/').pop(), page = (msg) => new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Windrova</title><body style="font-family:system-ui;background:#0d1117;color:#e6edf3;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h2>🔔 Windrova</h2><p>${msg}</p><p><a style="color:#4c9dff" href="https://windrova.com">windrova.com</a></p></div>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  if (op === 'new') {
    if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }));
    const b = JSON.parse(await req.text().catch(() => '{}') || '{}'); b.ip = req.headers.get('CF-Connecting-IP') || '?';
    const r = await alertDO(env, 'new', b);
    if (r.ok) { const T = AL_TXT[b.lang === 'el' ? 'el' : 'en'];
      const sent = r.email ? await alertMail(env, r.email, T.cs, `${T.ch} ${String(b.name || '').slice(0, 80)}:\n\n${API_BASE}/alerts/confirm?t=${r.tok}&l=${b.lang === 'el' ? 'el' : 'en'}\n\n${T.cf}\n\nWindrova · Halewood Systems`) : false;
      return cors(req, new Response(JSON.stringify({ ok: sent || r.push, mail: sent, push: r.push, tok: r.push ? r.tok : undefined }), { headers: { 'Content-Type': 'application/json' } })); }
    return cors(req, new Response(JSON.stringify(r), { status: r.error === 'slow' ? 429 : 400, headers: { 'Content-Type': 'application/json' } }));
  }
  const T = AL_TXT[url.searchParams.get('l') === 'el' ? 'el' : 'en'], tok = url.searchParams.get('t') || '';
  if (op === 'confirm') { const r = await alertDO(env, 'confirm', { tok }); return page(r.ok ? T.ok : T.bad); }
  if (op === 'off') { await alertDO(env, 'off', { tok }); return page(T.gone); }
  return new Response('not found', { status: 404 });
}
// c: {wmin,wmax (kt), dirs:[0..7] sectors, norain, tmin (C), days:'all'|'we'|'wd', h1, h2}
function alertMatch(c, h, i) {
  const w = h.wind_speed_10m[i], d = h.wind_direction_10m[i], hr = +h.time[i].slice(11, 13), wd = new Date(h.time[i].slice(0, 10) + 'T12:00Z').getUTCDay();
  if (c.days === 'we' && wd !== 0 && wd !== 6) return false; if (c.days === 'wd' && (wd === 0 || wd === 6)) return false;
  if (hr < (c.h1 ?? 9) || hr > (c.h2 ?? 19)) return false;
  if (c.wmin != null && w < c.wmin) return false; if (c.wmax != null && w > c.wmax) return false;
  if (Array.isArray(c.dirs) && c.dirs.length && !c.dirs.includes(Math.round(((d % 360) + 360) % 360 / 45) % 8)) return false;
  if (c.norain && h.precipitation[i] >= 0.2) return false; if (c.tmin != null && h.temperature_2m[i] < c.tmin) return false;
  return true;
}
// "forecast changed" alerts: c = {type:'chg', date:'YYYY-MM-DD', h1, h2}; lastk holds the last snapshot (JSON)
const CHG_TXT = {
  en: { s: 'Forecast changed', h: 'The forecast for your day has changed at', p: 'Rain chance', r: 'Rain', w: 'Wind up to', g: 'Gusts up to', t: 'Max temperature', was: 'was' },
  el: { s: 'Άλλαξε η πρόγνωση', h: 'Η πρόγνωση για τη μέρα σου άλλαξε στο', p: 'Πιθανότητα βροχής', r: 'Βροχή', w: 'Άνεμος έως', g: 'Ριπές έως', t: 'Μέγιστη θερμοκρασία', was: 'ήταν' } };
async function chgAlert(env, al, c) {
  const j = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${al.lat}&longitude=${al.lon}&hourly=wind_speed_10m,wind_gusts_10m,precipitation,precipitation_probability,temperature_2m&wind_speed_unit=kn&timezone=auto&forecast_days=16`).then(r => r.json());
  const h = j.hourly; if (!h) return; const today = new Date(Date.now() + (j.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '') || c.date < today) { await alertDO(env, 'off', { tok: al.tok }); return; }
  const h1 = c.h1 ?? 9, h2 = c.h2 ?? 19, ix = [];
  h.time.forEach((t, i) => { if (t.slice(0, 10) === c.date && +t.slice(11, 13) >= h1 && +t.slice(11, 13) <= h2) ix.push(i); });
  if (!ix.length) return;
  const mx = k => Math.max(...ix.map(i => +h[k][i] || 0));
  const now = { p: Math.round(mx('precipitation_probability')), r: +ix.reduce((a, i) => a + (+h.precipitation[i] || 0), 0).toFixed(1), w: Math.round(mx('wind_speed_10m')), g: Math.round(mx('wind_gusts_10m')), t: Math.round(Math.max(...ix.map(i => h.temperature_2m[i]))) };
  let old = null; try { old = JSON.parse(al.lastk || 'null'); } catch (e) {}
  if (!old || typeof old !== 'object') { await alertDO(env, 'mark', { id: al.id, k: JSON.stringify(now) }); return; }
  const big = Math.abs(now.p - old.p) >= 30 || Math.abs(now.r - old.r) >= 4 || Math.abs(now.w - old.w) >= 8 || Math.abs(now.g - old.g) >= 10 || Math.abs(now.t - old.t) >= 4;
  if (!big) return;
  const T = AL_TXT[al.lang] || AL_TXT.en, C = CHG_TXT[al.lang] || CHG_TXT.en, el = al.lang === 'el';
  const day = new Date(c.date + 'T12:00Z').toLocaleDateString(el ? 'el-GR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const ln = (lab, k, u) => `${lab}: ${now[k]}${u} (${C.was} ${old[k]}${u})${now[k] !== old[k] ? (now[k] > old[k] ? ' ↑' : ' ↓') : ''}`;
  const ok = await alertNotify(env, al, `🗓 ${C.s}: ${al.name || ''} · ${day}`,
    `${C.h} ${al.name || (al.lat + ', ' + al.lon)}\n${day}, ${String(h1).padStart(2, '0')}:00–${String(h2).padStart(2, '0')}:00\n\n${ln(C.p, 'p', '%')}\n${ln(C.r, 'r', ' mm')}\n${ln(C.w, 'w', ' kt')}\n${ln(C.g, 'g', ' kt')}\n${ln(C.t, 't', ' °C')}\n\nhttps://windrova.com/#${al.lat},${al.lon},10\n\n${T.off}: ${API_BASE}/alerts/off?t=${al.tok}&l=${al.lang}\n\nWindrova · Halewood Systems`,
    `${day}, ${String(h1).padStart(2, '0')}–${String(h2).padStart(2, '0')}: ${ln(C.p, 'p', '%')} · ${ln(C.w, 'w', ' kt')}`);
  if (ok) await alertDO(env, 'mark', { id: al.id, k: JSON.stringify(now) });
}
async function alertsCron(env) {
  const { a } = await alertDO(env, 'list'); if (!a || !a.length) return;
  for (const al of a.slice(0, 300)) {
    try {
      const c = JSON.parse(al.c || '{}');
      if (c.type === 'chg') { await chgAlert(env, al, c); continue; }
      const j = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${al.lat}&longitude=${al.lon}&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m,precipitation,temperature_2m&wind_speed_unit=kn&timezone=auto&forecast_days=4`).then(r => r.json());
      const h = j.hourly; if (!h) continue; const now = Date.now() + (j.utc_offset_seconds || 0) * 1000, nowS = new Date(now).toISOString().slice(0, 13);
      let found = null;
      for (let i = 0; i < h.time.length - 1; i++) { if (h.time[i] < nowS) continue; if (alertMatch(c, h, i) && alertMatch(c, h, i + 1)) { let k = i + 1; while (k + 1 < h.time.length && alertMatch(c, h, k + 1)) k++; found = [i, k]; break; } }
      if (!found) continue; const key = h.time[found[0]].slice(0, 10); if (al.lastk === key) continue;
      const T = AL_TXT[al.lang] || AL_TXT.en, [s0, s1] = found, mx = Math.max(...h.wind_speed_10m.slice(s0, s1 + 1)), gx = Math.max(...h.wind_gusts_10m.slice(s0, s1 + 1));
      const day = new Date(key + 'T12:00Z').toLocaleDateString(al.lang === 'el' ? 'el-GR' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
      const wl = `${day}, ${h.time[s0].slice(11, 16)}–${h.time[s1].slice(11, 16)}: ${al.lang === 'el' ? 'άνεμος έως' : 'wind up to'} ${Math.round(mx)} kt, ${al.lang === 'el' ? 'ριπές' : 'gusts'} ${Math.round(gx)} kt`;
      const ok = await alertNotify(env, al, `🔔 ${T.as}: ${al.name || ''} · ${day}`,
        `${T.ah} ${al.name || (al.lat + ', ' + al.lon)}:\n\n${day}, ${h.time[s0].slice(11, 16)}–${h.time[s1].slice(11, 16)}\n${al.lang === 'el' ? 'Άνεμος έως' : 'Wind up to'} ${Math.round(mx)} kt, ${al.lang === 'el' ? 'ριπές' : 'gusts'} ${Math.round(gx)} kt\n\nhttps://windrova.com/#${al.lat},${al.lon},10\n\n${T.off}: ${API_BASE}/alerts/off?t=${al.tok}&l=${al.lang}\n\nWindrova · Halewood Systems`, wl);
      if (ok) await alertDO(env, 'mark', { id: al.id, k: key });
    } catch (e) {}
  }
}

export class Accounts {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS acct(email TEXT PRIMARY KEY, lkey TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS tok(t TEXT PRIMARY KEY, email TEXT, exp INTEGER);
      CREATE TABLE IF NOT EXISTS sess(s TEXT PRIMARY KEY, email TEXT, at INTEGER);
      CREATE TABLE IF NOT EXISTS rl(k TEXT PRIMARY KEY, n INTEGER, win INTEGER);`); }
  one(q, ...a) { const r = this.sql.exec(q, ...a).toArray(); return r[0] || null; }
  limit(k, max, win) { const now = Date.now(), r = this.one('SELECT n,win FROM rl WHERE k=?', k);
    if (!r || now - r.win > win) { this.sql.exec('INSERT OR REPLACE INTO rl(k,n,win) VALUES(?,?,?)', k, 1, now); return true; }
    if (r.n >= max) return false; this.sql.exec('UPDATE rl SET n=n+1 WHERE k=?', k); return true; }
  async fetch(req) {
    const op = new URL(req.url).pathname.split('/').pop(), b = await req.json().catch(() => ({})), now = Date.now();
    const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'Content-Type': 'application/json' } });
    if (op === 'link') { const e = normEmail(b.email); if (!okEmail(e) || !b.key) return json({ ok: false }, 400);
      this.sql.exec('INSERT OR REPLACE INTO acct(email,lkey,at) VALUES(?,?,?)', e, String(b.key), now); return json({ ok: true }); }
    if (op === 'start') { const e = normEmail(b.email); if (!okEmail(e)) return json({ ok: false, error: 'email' }, 400);
      if (!this.limit('e:' + e, 3, 3600e3) || !this.limit('ip:' + (b.ip || ''), 10, 3600e3)) return json({ ok: false, error: 'slow' }, 429);
      const a = this.one('SELECT lkey FROM acct WHERE email=?', e);
      if (!a) return json({ ok: true, found: false, email: e });
      const t = rnd(24); this.sql.exec('INSERT INTO tok(t,email,exp) VALUES(?,?,?)', t, e, now + 30 * 60e3);
      this.sql.exec('DELETE FROM tok WHERE exp<?', now); return json({ ok: true, found: true, email: e, token: t }); }
    if (op === 'finish') { const r = this.one('SELECT email,exp FROM tok WHERE t=?', String(b.token || ''));
      this.sql.exec('DELETE FROM tok WHERE t=?', String(b.token || ''));
      if (!r || r.exp < now) return json({ ok: false, error: 'expired' }, 400);
      const s = rnd(32); this.sql.exec('INSERT INTO sess(s,email,at) VALUES(?,?,?)', s, r.email, now); return json({ ok: true, session: s, email: r.email }); }
    if (op === 'me') { const r = this.one('SELECT email FROM sess WHERE s=?', String(b.session || ''));
      if (!r) return json({ ok: false, error: 'session' }, 401);
      const a = this.one('SELECT lkey FROM acct WHERE email=?', r.email); return json({ ok: true, email: r.email, key: a ? a.lkey : null }); }
    if (op === 'logout') { this.sql.exec('DELETE FROM sess WHERE s=?', String(b.session || '')); return json({ ok: true }); }
    return json({ ok: false }, 404);
  }
}
const acctDO = (env, op, body) => env.ACCOUNTS.get(env.ACCOUNTS.idFromName('windrova')).fetch('https://acct/' + op, { method: 'POST', body: JSON.stringify(body || {}) }).then(r => r.json());
const LOGIN_TXT = {
  en: { s: 'Your Windrova login link', h: 'Tap the link below to log in to Windrova and unlock Premium on this device. The link works once and expires in 30 minutes.', n: 'We could not find Windrova Premium for this email address. Use the email you used at checkout, or enter your licence key in Windrova (Premium > Have a licence key?).', i: 'If you did not ask for this, you can ignore this email.' },
  el: { s: 'Ο σύνδεσμος σύνδεσης στο Windrova', h: 'Πάτα τον σύνδεσμο για να συνδεθείς στο Windrova και να ξεκλειδώσεις το Premium σε αυτή τη συσκευή. Ο σύνδεσμος λειτουργεί μία φορά και λήγει σε 30 λεπτά.', n: 'Δεν βρήκαμε Windrova Premium για αυτό το email. Χρησιμοποίησε το email της αγοράς ή βάλε το κλειδί άδειας στο Windrova (Premium > Έχεις κλειδί άδειας;).', i: 'Αν δεν το ζήτησες εσύ, αγνόησε αυτό το email.' } };
async function loginMail(env, to, lang, link) {
  if (!env.RESEND_KEY) return false;
  const L = LOGIN_TXT[lang] || LOGIN_TXT.en;
  const text = link ? `${L.h}\n\n${link}\n\n${L.i}\n\nWindrova · Halewood Systems` : `${L.n}\n\nhttps://windrova.com\n\n${L.i}\n\nWindrova · Halewood Systems`;
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.RESEND_KEY).trim(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: `Windrova <noreply@${MAIL_DOMAIN}>`, to: [to], subject: L.s, text, reply_to: `support@${MAIL_DOMAIN}` }) }).catch(() => null);
  return !!(r && r.ok);
}
async function accountApi(req, env, url) {
  const o = req.headers.get('Origin') || '';
  const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : 'https://windrova.com', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST', 'Vary': 'Origin' };
  const out = (o2, st = 200) => new Response(JSON.stringify(o2), { status: st, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { headers: h });
  if (req.method !== 'POST') return out({ ok: false }, 405);
  const op = url.pathname.split('/').pop(), b = await req.json().catch(() => ({}));
  if (op === 'start') {
    const r = await acctDO(env, 'start', { email: b.email, ip: req.headers.get('CF-Connecting-IP') || '' });
    if (!r.ok) return out(r, r.error === 'slow' ? 429 : 400);
    const sent = await loginMail(env, r.email, String(b.lang || 'en'), r.found ? `https://windrova.com/?login=${r.token}` : null);
    return out({ ok: sent });   // same answer whether or not the email has Premium
  }
  if (op === 'finish') return out(await acctDO(env, 'finish', { token: b.token }));
  if (op === 'logout') return out(await acctDO(env, 'logout', { session: b.session }));
  if (op === 'me') {
    const r = await acctDO(env, 'me', { session: b.session });
    if (!r.ok) return out(r, 401);
    if (!r.key) return out({ ok: true, email: r.email, premium: false });
    const v = await wrVerify(r.key);
    if (v.error) return out({ ok: true, email: r.email, premium: null });   // Gumroad unreachable: keep what the device has
    return out({ ok: true, email: r.email, premium: v.active, key: v.active ? r.key : undefined });
  }
  if (op === 'claim') {   // a key typed into Windrova: remember its buyer's email so they can log in by email later
    const v = await wrVerify(String(b.key || '').trim());
    if (v.ok && v.email) await acctDO(env, 'link', { email: v.email, key: String(b.key).trim() });
    return out({ ok: !!v.ok, email: v.email || null });
  }
  return out({ ok: false }, 404);
}
async function gumroadPing(req, env) {   // Gumroad > Settings > Advanced > Ping endpoint: https://windrova-api.thomaslipknot1.workers.dev/gumroad/ping
  const f = await req.formData().catch(() => null);
  if (!f) return new Response('bad', { status: 400 });
  if (SG_FPID && String(f.get('product_id') || '') === SG_FPID && f.get('license_key')) { await sgFleetPing(env, String(f.get('license_key'))); return new Response('ok'); }
  if (String(f.get('product_id') || '') === SG_CPID && f.get('license_key')) { await sgPing(env, String(f.get('license_key')), SG_CPID); return new Response('ok'); }
  if (String(f.get('product_id') || '') === SG_PID && f.get('license_key')) { await sgPing(env, String(f.get('license_key'))); return new Response('ok'); }
  if (String(f.get('product_id') || '') !== WR_PID || !f.get('license_key')) return new Response('ignored');
  const key = String(f.get('license_key')), v = await wrVerify(key);   // never trust the ping on its own
  if (v.ok && v.email) await acctDO(env, 'link', { email: v.email, key });
  return new Response('ok');
}

export default {
  async scheduled(event, env, ctx) { { const d = new Date(event.scheduledTime || Date.now()); if (d.getUTCMinutes() < 20 && d.getUTCHours() % 3 === 0) ctx.waitUntil(alertsCron(env).catch(() => {})); } ctx.waitUntil(watchdog(env)); ctx.waitUntil(fireWatchdog(env)); ctx.waitUntil(bizCron(env).catch(() => {})); ctx.waitUntil(sgCron(env, API_BASE, MAIL_DOMAIN).catch(() => {})); ctx.waitUntil(sgFleetCron(env, API_BASE, MAIL_DOMAIN).catch(() => {})); },
  async email(message, env, ctx) { await receiveMail(message, env); },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/v1/') || url.pathname.startsWith('/biz/')) return handleBiz(req, env, ctx, url);
    if (url.pathname === '/archstride/ai') return archAI(req, env);
    if (url.pathname === '/ask') return wxAI(req, env, ctx);
    if (req.method === 'OPTIONS' && !url.pathname.startsWith('/kyro/') && !url.pathname.startsWith('/acct/')) return cors(req, new Response(null, { headers: { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' } }));
    if (url.pathname === '/kyro/activate' || url.pathname === '/kyro/deactivate') {
      if (req.method !== 'POST') return new Response('POST only', { status: 405 });
      const body = await req.json().catch(() => ({}));
      const r = await kyro(env, url.pathname.split('/').pop(), body);
      return new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/kyro/redeem' || url.pathname === '/kyro/pool') {
      const site = ['https://halewoodsystems.com', 'https://www.halewoodsystems.com'];
      const o = req.headers.get('Origin') || '', h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': site.includes(o) ? o : site[0], 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' };
      if (req.method === 'OPTIONS') return new Response(null, { headers: h });
      if (req.method !== 'POST') return new Response('POST only', { status: 405 });
      if (url.pathname === '/kyro/pool') { const r = await kyro(env, 'pool', await req.json().catch(() => ({}))); return new Response(r.body, { status: r.status, headers: h }); }
      return new Response(JSON.stringify(await redeem(req, env)), { headers: h });
    }
    if (url.pathname === '/kyro/pubkey') return kyro(env, 'pubkey');
    if (url.pathname === '/admin/kyro') {
      if (!authOk(req, env)) return new Response('Login required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Halewood dashboard"' } });
      const op = url.searchParams.get('op'), serial = url.searchParams.get('serial');
      if (op && serial) { await kyro(env, op, { serial }); return Response.redirect(new URL('/admin#kyrofix', req.url).toString(), 302); }
      return kyro(env, 'list');
    }
    if (url.pathname === '/hw/contact') {   // halewoodsystems.com forms (sales, support, billing) -> Halewood Mail inbox
      const site = ['https://halewoodsystems.com', 'https://www.halewoodsystems.com'];
      const o = req.headers.get('Origin') || '', h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': site.includes(o) ? o : site[0], 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' };
      if (req.method === 'OPTIONS') return new Response(null, { headers: h });
      if (req.method !== 'POST') return new Response('POST only', { status: 405, headers: h });
      const b = await req.json().catch(() => ({})), c = (v, n) => String(v || '').replace(/\r/g, '').trim().slice(0, n);
      if (b.website) return new Response('{"ok":true}', { headers: h });   // honeypot
      const name = c(b.name, 120), email = c(b.email, 160), msg = c(b.message, 8000), topic = ['sales', 'support', 'billing', 'contact'].includes(b.topic) ? b.topic : 'contact';
      if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || msg.length < 5) return new Response('{"ok":false,"error":"missing"}', { status: 400, headers: h });
      const ip = req.headers.get('CF-Connecting-IP') || '', key = new Request('https://rl.local/' + encodeURIComponent(ip));
      if (await caches.default.match(key)) return new Response('{"ok":false,"error":"wait"}', { status: 429, headers: h });
      ctx.waitUntil(caches.default.put(key, new Response('1', { headers: { 'Cache-Control': 'max-age=30' } })));
      const extra = ['company', 'country', 'product', 'seats', 'phone', 'lang', 'page'].map(k => b[k] ? `${k}: ${c(b[k], 200)}` : '').filter(Boolean).join('\n');
      await box(env, { op: 'add', box: 'in', frm: `${name} <${email}>`, rcpt: `${topic}@${MAIL_DOMAIN}`, subject: `[Website · ${topic}] ${c(b.subject, 160) || name}`, text: `${msg}\n\n---\nFrom: ${name} <${email}>\n${extra}`, html: '', files: [], msgid: '' });
      return new Response('{"ok":true}', { headers: h });
    }
    if (url.hostname.startsWith('mail.')) return mailApp(req, env, url);
    if (url.pathname.startsWith('/admin/mail')) return mailAdmin(req, env, url);
    if (url.pathname.startsWith('/acct/')) { try { return await accountApi(req, env, url); } catch (e) { const o = req.headers.get('Origin') || ''; return new Response(JSON.stringify({ ok: false, error: 'server', detail: String(e && e.message || e).slice(0, 200) }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': ALLOW.includes(o) ? o : 'https://windrova.com' } }); } }
    if (url.pathname === '/gumroad/ping' && req.method === 'POST') return gumroadPing(req, env);
    if (req.method !== 'GET' && url.pathname !== '/alerts/new' && !url.pathname.startsWith('/sg/') && url.pathname !== '/reports') return new Response('Method not allowed', { status: 405 });

    if (url.pathname === '/health') return cors(req, new Response('ok'));
    if (url.pathname === '/whereami') { const c = req.cf || {}, r1 = v => Number.isFinite(+v) ? Math.round(+v * 10) / 10 : null; return cors(req, new Response(JSON.stringify({ lat: r1(c.latitude), lon: r1(c.longitude), city: c.city || '', country: c.country || '' }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' } })); }  // approximate place from the visitor's IP (Cloudflare), for /wind-speed/
    if (url.pathname === '/admin') return adminPage(req, env);

    if (url.pathname === '/warnings') return warnings(req, ctx);
    if (url.pathname === '/metar') return metars(req, ctx);
    if (url.pathname === '/metarhist') return metarHist(req, url, ctx);
    if (url.pathname === '/stnhist') return stnHist(req, url, ctx);
    if (url.pathname === '/s') return shareCard(url);
    if (url.pathname === '/buoys') return buoys(req, ctx);
    if (url.pathname === '/webcams') return webcams(req, url, ctx);
    if (url.pathname.startsWith('/alerts/')) return alertsApi(req, env, url);
    if (url.pathname.startsWith('/sg/')) return sgApi(req, env, url, cors, API_BASE, MAIL_DOMAIN);
    if (url.pathname === '/push/key') { const v = await alertDO(env, 'vapid'); return cors(req, new Response(JSON.stringify({ key: v.pub }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } })); }
    if (url.pathname === '/reports') {
      if (req.method === 'OPTIONS') return cors(req, new Response(null, { status: 204 }));
      const stub = env.REPORTS.get(env.REPORTS.idFromName('global'));
      const r = await stub.fetch(new Request('https://do/reports' + url.search, { method: req.method === 'POST' ? 'POST' : 'GET', headers: { 'x-ip': req.headers.get('CF-Connecting-IP') || '?' }, body: req.method === 'POST' ? await req.text() : undefined }));
      return cors(req, new Response(r.body, { status: r.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }));
    }
    if (url.pathname === '/met') {
      const lat = num(url.searchParams.get('lat'), -90, 90), lon = num(url.searchParams.get('lon'), -180, 180);
      if (lat === null || lon === null) return new Response('bad lat/lon', { status: 400 });
      // MET Norway asks for max 4 decimals; 2 decimals (~1 km) lets nearby visitors share the cache
      const la = lat.toFixed(2), lo = lon.toFixed(2);
      return cached(req, ctx, `met/${la}/${lo}`, `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${la}&lon=${lo}`, 600);
    }

    return new Response('Windrova API', { status: 404 });
  },
};


/* ================= Halewood Mail: support@ / contact@ / billing@ / any @halewoodsystems.com ================= */
// Incoming: Cloudflare Email Routing (catch-all) -> email() below -> stored in the Mailbox Durable Object.
// Outgoing: Resend free plan (secret RESEND_KEY). Optional copy to a verified address: secret MAIL_FORWARD.
const MAIL_DOMAIN = 'halewoodsystems.com';
const MAIL_FROMS = ['support', 'contact', 'billing', 'noreply'];

function decodeWords(s) {
  return String(s || '').replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=(?:\s+(?==\?))?/g, (_, cs, enc, txt) => {
    try {
      let bytes;
      if (enc.toUpperCase() === 'B') bytes = Uint8Array.from(atob(txt), c => c.charCodeAt(0));
      else bytes = qpBytes(txt.replace(/_/g, ' '));
      return new TextDecoder(cs.toLowerCase()).decode(bytes);
    } catch (e) { return txt; }
  });
}
function qpBytes(s) {
  s = s.replace(/=\r?\n/g, ''); const out = [];
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.substr(i + 1, 2))) { out.push(parseInt(s.substr(i + 1, 2), 16)); i += 2; }
    else { const c = s.charCodeAt(i); if (c < 128) out.push(c); else out.push(...new TextEncoder().encode(s[i])); }
  }
  return new Uint8Array(out);
}
function splitHead(raw) {
  const i = raw.search(/\r?\n\r?\n/); const head = i < 0 ? raw : raw.slice(0, i); const body = i < 0 ? '' : raw.slice(i).replace(/^\r?\n\r?\n/, '');
  const h = {}; head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach(l => { const j = l.indexOf(':'); if (j > 0) { const k = l.slice(0, j).trim().toLowerCase(); if (!(k in h)) h[k] = l.slice(j + 1).trim(); } });
  return { h, body };
}
const param = (v, name) => { const m = new RegExp(name + '\\*?=(?:"([^"]*)"|([^;\\s]*))', 'i').exec(v || ''); return m ? (m[1] ?? m[2]) : ''; };
function bodyText(part, ctype, cte) {
  const cs = param(ctype, 'charset') || 'utf-8'; let bytes;
  cte = (cte || '').toLowerCase();
  if (cte === 'base64') { try { bytes = Uint8Array.from(atob(part.replace(/\s+/g, '')), c => c.charCodeAt(0)); } catch (e) { bytes = new TextEncoder().encode(part); } }
  else if (cte === 'quoted-printable') bytes = qpBytes(part);
  else bytes = Uint8Array.from(part, c => c.charCodeAt(0) & 255);
  try { return new TextDecoder(cs.toLowerCase(), { fatal: false }).decode(bytes); } catch (e) { return new TextDecoder().decode(bytes); }
}
function parseMime(raw, out = { text: '', html: '', files: [] }, depth = 0) {
  const { h, body } = splitHead(raw); const ct = h['content-type'] || 'text/plain'; const type = ct.split(';')[0].trim().toLowerCase();
  if (type.startsWith('multipart/') && depth < 6) {
    const b = param(ct, 'boundary'); if (!b) return out;
    body.split('--' + b).slice(1).forEach(p => { if (!p.startsWith('--')) parseMime(p.replace(/^\r?\n/, ''), out, depth + 1); });
    return out;
  }
  const disp = (h['content-disposition'] || '').toLowerCase(); const fname = decodeWords(param(h['content-disposition'], 'filename') || param(ct, 'name'));
  if (disp.startsWith('attachment') || (fname && !type.startsWith('text/'))) { out.files.push({ name: fname || 'file', type, size: Math.round(body.length * 0.74) }); return out; }
  if (type === 'text/html' && !out.html) out.html = bodyText(body, ct, h['content-transfer-encoding']);
  else if (type === 'text/plain' && !out.text) out.text = bodyText(body, ct, h['content-transfer-encoding']);
  return out;
}
const htmlToText = s => String(s || '').replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\n{3,}/g, '\n\n').trim();

export class Mailbox {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS mail (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER, box TEXT, frm TEXT, rcpt TEXT, subject TEXT, text TEXT, html TEXT, files TEXT, msgid TEXT, unread INTEGER)`);
  }
  async fetch(req) {
    const { op, ...a } = await req.json();
    const J = o => new Response(JSON.stringify(o), { headers: { 'Content-Type': 'application/json' } });
    if (op === 'add') {
      this.sql.exec('INSERT INTO mail (ts,box,frm,rcpt,subject,text,html,files,msgid,unread) VALUES (?,?,?,?,?,?,?,?,?,?)', Date.now(), a.box, a.frm, a.rcpt, a.subject, (a.text || '').slice(0, 200000), (a.html || '').slice(0, 400000), JSON.stringify(a.files || []), a.msgid || '', a.box === 'in' ? 1 : 0);
      return J({ ok: true });
    }
    if (op === 'list') {
      const known = ['support', 'contact', 'billing', 'noreply'];
      let where = 'box=?', args = [a.box || 'in'];
      if (a.to === 'other') { where += ' AND ' + known.map(() => 'lower(rcpt) NOT LIKE ?').join(' AND '); args.push(...known.map(k => k + '@%')); }
      else if (a.to) { where += ' AND lower(rcpt) LIKE ?'; args.push(String(a.to).toLowerCase() + '@%'); }
      const counts = { all: 0, other: 0 };
      for (const r of this.sql.exec("SELECT lower(substr(rcpt,1,instr(rcpt,'@')-1)) AS u, count(*) AS n FROM mail WHERE box='in' AND unread=1 GROUP BY u")) {
        counts.all += r.n; if (known.includes(r.u)) counts[r.u] = r.n; else counts.other += r.n;
      }
      return J({ items: [...this.sql.exec(`SELECT id,ts,frm,rcpt,subject,unread,substr(text,1,140) AS snip FROM mail WHERE ${where} ORDER BY id DESC LIMIT 200`, ...args)], unread: counts.all, counts });
    }
    if (op === 'get') { const r = [...this.sql.exec('SELECT * FROM mail WHERE id=?', +a.id)][0]; if (r) this.sql.exec('UPDATE mail SET unread=0 WHERE id=?', +a.id); return J(r || null); }
    if (op === 'del') { this.sql.exec('DELETE FROM mail WHERE id=?', +a.id); return J({ ok: true }); }
    return J({ error: 'op' });
  }
}
const box = (env, body) => env.MAILBOX.get(env.MAILBOX.idFromName('halewood')).fetch('https://mail/', { method: 'POST', body: JSON.stringify(body) }).then(r => r.json());

async function receiveMail(message, env) {
  const buf = await new Response(message.raw).arrayBuffer();
  let raw = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 32768) raw += String.fromCharCode(...u8.subarray(i, i + 32768));
  const { h } = splitHead(raw); const m = parseMime(raw);
  await box(env, { op: 'add', box: 'in', frm: decodeWords(h.from || message.from), rcpt: message.to, subject: decodeWords(h.subject || '(no subject)'),
    text: m.text || htmlToText(m.html), html: m.html, files: m.files, msgid: h['message-id'] || '' });
  if (env.MAIL_FORWARD) { try { await message.forward(String(env.MAIL_FORWARD).trim()); } catch (e) { } }
}

async function sendMail(env, { from, to, subject, text, inReplyTo }) {
  if (!env.RESEND_KEY) return { ok: false, error: 'Sending is not set up yet (RESEND_KEY secret missing).' };
  const user = MAIL_FROMS.includes(from) ? from : 'support';
  const body = { from: `Halewood Systems <${user}@${MAIL_DOMAIN}>`, to: [to], subject, text, reply_to: `${user}@${MAIL_DOMAIN}` };
  if (inReplyTo) body.headers = { 'In-Reply-To': inReplyTo, References: inReplyTo };
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + String(env.RESEND_KEY).trim(), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, error: j.message || ('HTTP ' + r.status) };
  await box(env, { op: 'add', box: 'sent', frm: `${user}@${MAIL_DOMAIN}`, rcpt: to, subject, text });
  return { ok: true };
}

const MAIL_CSS = `body{margin:0;background:#0b0e12;color:#e8eef3;font:14px/1.5 "Segoe UI",system-ui,sans-serif}a{color:#5cc8ff;text-decoration:none}
.top{display:flex;align-items:center;gap:14px;padding:14px 22px;border-bottom:1px solid #1d252c;background:#0f1419}.top b{font-size:16px}.top .sp{flex:1}
.btn{display:inline-block;padding:8px 16px;border-radius:9px;background:#1189c9;color:#fff;font-weight:600;border:0;cursor:pointer;font:inherit}.btn.g{background:#232c33}
.wrap{max-width:980px;margin:0 auto;padding:18px 22px}.tabs a{padding:6px 12px;border-radius:8px;color:#9aa8b2}.tabs a.on{background:#1c252c;color:#fff}
.row{display:flex;gap:14px;padding:12px 14px;border-bottom:1px solid #182027;color:inherit}.row:hover{background:#121920}.row .f{width:230px;flex:none;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.row .s{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.row .s i{color:#7d8a94;font-style:normal}.row .t{color:#7d8a94;font-size:12px;flex:none}.u{font-weight:700}
.card{background:#11171c;border:1px solid #1e272e;border-radius:12px;padding:18px;margin-bottom:14px}.meta{color:#8d9aa4;font-size:13px}
input,textarea,select{width:100%;box-sizing:border-box;background:#0b1014;border:1px solid #26313a;border-radius:9px;color:#e8eef3;padding:9px 11px;font:inherit;margin:4px 0 10px}
textarea{min-height:220px;resize:vertical}iframe{width:100%;min-height:480px;border:0;border-radius:8px;background:#fff}pre{white-space:pre-wrap;word-wrap:break-word;font:inherit}
.note{padding:10px 14px;border-radius:9px;background:#2a2412;color:#ffd77a;margin-bottom:14px}.ok{background:#10281b;color:#7ff0ad}`;
const when = ts => new Date(ts).toLocaleString('en-GB', { timeZone: 'Europe/Athens', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const page = (title, body, app) => new Response(`<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · Halewood Mail</title><style>${MAIL_CSS}</style></head><body>
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="https://halewoodsystems.com/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="theme-color" content="#0b0e12">
<div class="top"><b>✉ Halewood Mail</b><span class="tabs"><a href="/admin/mail">Inbox</a> <a href="/admin/mail?box=sent">Sent</a></span><span class="sp"></span><a class="btn" href="/admin/mail?compose=1">New email</a>${app ? '<a class="btn g" href="/logout">Sign out</a>' : '<a class="btn g" href="/admin">Dashboard</a>'}</div><div class="wrap">${body}</div></body></html>`,
  { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; frame-src 'self'; form-action 'self'; base-uri 'none'" } });

function composeForm(env, o = {}) {
  const sel = MAIL_FROMS.filter(x => x !== 'noreply').map(x => `<option ${o.from === x ? 'selected' : ''}>${x}</option>`).join('');
  return `${env.RESEND_KEY ? '' : '<div class="note">Sending is not switched on yet. Receiving works. Ask Claude to finish the Resend setup.</div>'}
<form class="card" method="post" action="/admin/mail/send"><input type="hidden" name="irt" value="${esc(o.irt || '')}">
<label class="meta">From</label><select name="from">${sel}</select><span class="meta">@${MAIL_DOMAIN}</span><br>
<label class="meta">To</label><input name="to" type="email" required value="${esc(o.to || '')}">
<label class="meta">Subject</label><input name="subject" required value="${esc(o.subject || '')}">
<label class="meta">Message</label><textarea name="text" required>${esc(o.text || '')}</textarea><button class="btn">Send</button></form>`;
}

const LOGIN_HTML = (err) => `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Halewood Mail</title>
<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" href="https://halewoodsystems.com/apple-touch-icon.png"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="theme-color" content="#0b0e12"><style>${MAIL_CSS}
.lg{max-width:360px;margin:12vh auto;padding:28px}.lg img{width:64px;display:block;margin:0 auto 10px}</style></head><body><form class="card lg" method="post" action="/login">
<img src="https://halewoodsystems.com/apple-touch-icon.png" alt=""><h2 style="text-align:center;margin:0 0 16px">Halewood Mail</h2>${err ? '<div class="note">Wrong password</div>' : ''}
<input type="password" name="pw" placeholder="Password" autofocus required><button class="btn" style="width:100%">Sign in</button></form></body></html>`;
const MANIFEST = JSON.stringify({ name: 'Halewood Mail', short_name: 'Mail', start_url: '/', display: 'standalone', background_color: '#0b0e12', theme_color: '#0b0e12',
  icons: [{ src: 'https://halewoodsystems.com/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }, { src: 'https://halewoodsystems.com/img/logo-mark.png', sizes: '512x512', type: 'image/png' }] });

async function mailApp(req, env, url) {   // mail.halewoodsystems.com: its own app with a login page
  const html = s => new Response(s, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
  if (url.pathname === '/manifest.webmanifest') return new Response(MANIFEST, { headers: { 'Content-Type': 'application/manifest+json' } });
  if (url.pathname === '/login') {
    if (req.method === 'POST') {
      const f = await req.formData();
      if (env.ADMIN_PASSWORD && String(f.get('pw') || '') === String(env.ADMIN_PASSWORD).trim()) {
        const ts = String(Date.now());
        return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': `hm=${ts}.${await sessionSig(env, ts)}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax` } });
      }
      await new Promise(r => setTimeout(r, 1200));
      return html(LOGIN_HTML(true));
    }
    return html(LOGIN_HTML(false));
  }
  if (url.pathname === '/logout') return new Response(null, { status: 303, headers: { Location: '/login', 'Set-Cookie': 'hm=; Path=/; Max-Age=0; Secure' } });
  if (!(await cookieOk(req, env))) return url.pathname === '/unread' ? new Response('{"login":true}', { status: 401, headers: { 'Content-Type': 'application/json' } }) : Response.redirect(new URL('/login', req.url).toString(), 302);
  if (url.pathname === '/unread') {   // used by the Halewood Mail desktop app for new-mail notifications
    const l = await box(env, { op: 'list', box: 'in' });
    const top = l.items.find(m => m.unread);
    return new Response(JSON.stringify({ unread: l.unread, last: top ? { id: top.id, from: top.frm, subject: top.subject } : null }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  const u = new URL(req.url); u.pathname = '/admin/mail' + (url.pathname === '/' ? '' : url.pathname.replace(/^\/admin\/mail/, ''));
  return mailAdmin(req, env, u, true);
}

async function mailAdmin(req, env, url, app = false) {
  if (!app && !authOk(req, env)) return new Response('Login required', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Halewood dashboard"' } });
  if (!env.MAILBOX) return new Response('Mailbox not deployed yet', { status: 503 });
  if (req.method === 'POST') {
    const f = await req.formData();
    if (url.pathname === '/admin/mail/send') {
      const r = await sendMail(env, { from: f.get('from'), to: String(f.get('to') || '').trim(), subject: String(f.get('subject') || ''), text: String(f.get('text') || ''), inReplyTo: f.get('irt') || '' });
      return r.ok ? Response.redirect(new URL('/admin/mail?box=sent&sent=1', req.url).toString(), 303) : page('Not sent', `<div class="note">Not sent: ${esc(r.error)}</div>` + composeForm(env, Object.fromEntries(f)), app);
    }
    if (url.pathname === '/admin/mail/delete') { await box(env, { op: 'del', id: f.get('id') }); return Response.redirect(new URL('/admin/mail', req.url).toString(), 303); }
  }
  if (url.searchParams.get('compose')) return page('New email', composeForm(env), app);
  if (url.searchParams.get('raw')) {   // HTML body, shown inside a sandboxed frame (no scripts, no forms)
    const m = await box(env, { op: 'get', id: url.searchParams.get('raw') });
    return new Response(m && m.html || '', { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; sandbox" } });
  }
  const id = url.searchParams.get('id');
  if (id) {
    const m = await box(env, { op: 'get', id });
    if (!m) return page('Not found', '<p>Message not found.</p>', app);
    const files = JSON.parse(m.files || '[]');
    const addr = (m.frm.match(/<([^>]+)>/) || [, m.frm])[1];
    const quote = `\n\n\nOn ${when(m.ts)}, ${m.frm} wrote:\n` + (m.text || '').split('\n').map(l => '> ' + l).join('\n');
    const user = (m.rcpt || '').split('@')[0];
    return page(m.subject, `<div class="card"><h2 style="margin:0 0 6px">${esc(m.subject)}</h2><div class="meta">From <b>${esc(m.frm)}</b> to ${esc(m.rcpt)} · ${when(m.ts)}</div>
${files.length ? `<div class="meta" style="margin-top:6px">📎 ${files.map(x => esc(x.name)).join(', ')} (attachments are not stored)</div>` : ''}</div>
<div class="card">${m.html ? `<iframe sandbox src="/admin/mail?raw=${m.id}"></iframe>` : `<pre>${esc(m.text)}</pre>`}</div>
${m.box === 'in' ? `<h3>Reply</h3>` + composeForm(env, { from: MAIL_FROMS.includes(user) ? user : 'support', to: addr, subject: /^re:/i.test(m.subject) ? m.subject : 'Re: ' + m.subject, text: quote, irt: m.msgid }) : ''}
<form method="post" action="/admin/mail/delete"><input type="hidden" name="id" value="${m.id}"><button class="btn g">Delete</button></form>`, app);
  }
  const bx = url.searchParams.get('box') === 'sent' ? 'sent' : 'in';
  const to = url.searchParams.get('to') || '';
  const l = await box(env, { op: 'list', box: bx, to });
  const tabs = bx === 'in' ? `<div class="tabs" style="margin-bottom:12px">${[['', 'All'], ...MAIL_FROMS.map(x => [x, x + '@']), ['other', 'Other']].map(([k, n]) => `<a class="${to === k ? 'on' : ''}" href="/admin/mail${k ? '?to=' + k : ''}">${n}${l.counts && l.counts[k || 'all'] ? ` (${l.counts[k || 'all']})` : ''}</a>`).join(' ')}</div>` : '';
  const rows = l.items.map(m => `<a class="row ${m.unread ? 'u' : ''}" href="/admin/mail?id=${m.id}"><span class="f">${esc(bx === 'in' ? m.frm : 'To: ' + m.rcpt)}</span><span class="s">${esc(m.subject)} <i>— ${esc(m.snip)}</i></span><span class="t">${when(m.ts)}</span></a>`).join('');
  return page(bx === 'in' ? 'Inbox' : 'Sent', `${url.searchParams.get('sent') ? '<div class="note ok">Sent ✓</div>' : ''}
<h2 style="margin:4px 0 12px">${bx === 'in' ? `Inbox ${l.unread ? `(${l.unread} new)` : ''}` : 'Sent'}</h2>${tabs}<div class="card" style="padding:0">${rows || '<p style="padding:16px" class="meta">No emails yet. Anything sent to any address @' + MAIL_DOMAIN + ' lands here.</p>'}</div>`, app);
}
