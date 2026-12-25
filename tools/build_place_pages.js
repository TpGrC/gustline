// Builds SEO pages site/place/<slug>/ for beaches, ports, mountains and villages from tools/places.json (GeoNames, CC BY 4.0).
// Reuses the look and live-forecast script of the city pages. Run: node tools/build_place_pages.js
const fs = require('fs'), path = require('path');
const SITE = path.join(__dirname, '..', 'site'), OUT = path.join(SITE, 'place');
const src = fs.readFileSync(path.join(__dirname, 'build_city_pages.js'), 'utf8');
eval(src.slice(src.indexOf('const esc ='), src.indexOf('const used')).replace(/^const /gm, 'var '));
eval(src.slice(src.indexOf('const css ='), src.indexOf('const page =')).replace('const css', 'var css').replace('const script', 'var script'));
const country = new Intl.DisplayNames(['en'], { type: 'region' });
const rows = JSON.parse(fs.readFileSync(path.join(__dirname, 'places.json'), 'utf8')); // [lat,lon,name,ascii,kind,cc,tz,pop]
const cities = JSON.parse(fs.readFileSync(path.join(__dirname, 'top5000.json'), 'utf8'));
const cslug = new Set(), citySlug = cities.map(([la, lo, n, a, cc], i) => { let s = slugify(a || n) + '-' + cc.toLowerCase(); if (cslug.has(s)) s += '-' + i; cslug.add(s); return [la, lo, n, s]; });
const used = new Set();
const KW = { beach: ['Beach', 'weather, wind, waves & sea temperature', 'swimming, kitesurf and windsurf'], port: ['Port', 'wind, waves & sailing weather', 'sailing, ferries and fishing boats'], marina: ['Marina', 'wind, waves & sailing weather', 'sailing and yachting'], mountain: ['Mountain', 'mountain weather, summit wind & snow', 'hiking, climbing, skiing and paragliding'], village: ['Village', 'weather, wind & rain forecast', 'everyday plans, farming and travel'] };
const list = rows.map(([lat, lon, name, ascii, kind, cc, tz], i) => {
  let s = slugify(ascii); if (!s.includes(kind === 'port' ? 'port' : kind)) s += '-' + kind; s += '-' + cc.toLowerCase(); if (used.has(s)) s += '-' + i; used.add(s);
  return { lat, lon, name: ascii, local: name !== ascii ? name : '', kind, cc, tz: tz || 'UTC', slug: s, cn: (() => { try { return country.of(cc); } catch (e) { return cc; } })() };
});
const d2 = (a, b) => (a.lat - b.lat) ** 2 + ((a.lon - b.lon) * Math.cos(a.lat * Math.PI / 180)) ** 2;
// grid index for neighbours
const G = new Map(), gk = (la, lo) => Math.floor(la) + ':' + Math.floor(lo);
for (const p of list) { const k = gk(p.lat, p.lon); (G.get(k) || G.set(k, []).get(k)).push(p); }
const near = p => { const c = []; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) c.push(...(G.get(gk(p.lat + a, p.lon + b)) || [])); return c.filter(o => o !== p).sort((x, y) => d2(p, x) - d2(p, y)).slice(0, 12); };
const nearCity = p => citySlug.reduce((best, c) => { const d = (p.lat - c[0]) ** 2 + ((p.lon - c[1]) * Math.cos(p.lat * Math.PI / 180)) ** 2; return !best || d < best[0] ? [d, c] : best; }, null)[1];
const page = p => {
  const [K, what, use] = KW[p.kind], nm = p.name + (p.kind === 'beach' && !/beach|plaz|paral|playa|spiaggia|plage|praia/i.test(p.name) ? ' Beach' : '');
  const title = `${nm} ${what} live | Windrova`;
  const desc = `Live weather for ${nm}, ${p.cn}: wind, gusts, rain, temperature${p.kind === 'mountain' ? ', snow and freezing level' : ', waves'} and a 10-day forecast from 6 weather models. Free on Windrova.`;
  const url = `https://windrova.com/place/${p.slug}/`, zoom = p.kind === 'mountain' ? 11 : 12, live = `/#${p.lat.toFixed(3)},${p.lon.toFixed(3)},${zoom},${p.kind === 'mountain' ? 'temp' : 'wind'}`, nc = nearCity(p);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="${url}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/logo.svg" type="image/svg+xml"><meta name="theme-color" content="#0d1117">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: title, url, about: { '@type': p.kind === 'beach' ? 'Beach' : p.kind === 'mountain' ? 'Mountain' : 'Place', name: nm, geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lon }, containedInPlace: { '@type': 'Country', name: p.cn } } })}</script>
<style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header>
<main><h1>${esc(nm)} weather &amp; wind</h1><p class="sub">${K} · ${esc(p.cn)}${p.local ? ' · ' + esc(p.local) : ''} · ${p.lat.toFixed(3)}°, ${p.lon.toFixed(3)}°</p>
<a class="cta" href="${live}">🌬️ Live wind map for ${esc(nm)}</a>
<div class="now" id="now">Loading the forecast…</div><div class="grid" id="days"></div>
<h2>Live weather for ${esc(nm)}</h2>
<p>Open the live map to see animated wind and gusts, rain, temperature, clouds${p.kind === 'mountain' ? ', snow, freezing level and thermals' : ', waves, sea temperature and currents'} at ${esc(nm)}, with the best hours for ${use}, a confidence score from 6 weather models (ECMWF, GFS, ICON, ICON-EU, AROME, GEM), live user reports and free wind alerts by email.</p>
<h2>Near ${esc(nm)}</h2><div class="near">${nc ? `<a href="/weather/${nc[3]}/">${esc(nc[2])}</a>` : ''}${near(p).map(o => `<a href="/place/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>
</main><footer>Windrova by Halewood Systems · Forecast: MET Norway (CC BY 4.0) · Place data: GeoNames (CC BY 4.0) · <a href="/weather/">Cities</a> · <a href="/spots/">Water-sport spots</a> · <a href="/privacy.html">Privacy</a></footer>
${script(p)}</body></html>`;
};
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true });
for (const p of list) { const d = path.join(OUT, p.slug); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'index.html'), page(p)); }
const byC = {}; for (const p of list) (byC[p.cn] = byC[p.cn] || []).push(p);
fs.writeFileSync(path.join(OUT, 'index.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Beach, port and mountain weather | Windrova</title><meta name="description" content="Live wind and weather for ${list.length.toLocaleString('en')} beaches, ports, mountains and villages."><link rel="canonical" href="https://windrova.com/place/"><style>${css}</style></head><body><header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header><main><h1>Beaches, ports, mountains &amp; villages</h1>${Object.entries(byC).map(([c, ps]) => `<h2>${esc(c)}</h2><div class="near">${ps.slice(0, 400).map(o => `<a href="/place/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>`).join('')}</main><footer>Place data: GeoNames (CC BY 4.0)</footer></body></html>`);
fs.writeFileSync(path.join(SITE, 'sitemap-places.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://windrova.com/place/</loc><changefreq>weekly</changefreq><priority>0.5</priority></url>\n${list.map(p => `  <url><loc>https://windrova.com/place/${p.slug}/</loc><changefreq>daily</changefreq><priority>0.5</priority></url>`).join('\n')}\n</urlset>\n`);
console.log('pages', list.length);
