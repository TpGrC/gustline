// Builds SEO pages for kitesurf / windsurf / surf / sailing spots: site/spots/<slug>/index.html + site/spots/index.html,
// and adds them to site/sitemap.xml. Run after build_city_pages.js:  node tools/build_spot_pages.js
const fs = require('fs'), path = require('path');
const SITE = path.join(__dirname, '..', 'site'), OUT = path.join(SITE, 'spots');
const spots = JSON.parse(fs.readFileSync(path.join(__dirname, 'spots.json'), 'utf8')); // [name, cc, lat, lon, sport]
const country = new Intl.DisplayNames(['en'], { type: 'region' });
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const SPORT = {
  kite: { noun: 'kitesurfing', title: 'Kitesurf', lo: 12, hi: 28, tip: 'Most riders need 12–28 knots. Green hours below are in that range.' },
  windsurf: { noun: 'windsurfing', title: 'Windsurf', lo: 14, hi: 35, tip: 'Planing usually starts around 14 knots. Green hours below are 14–35 knots.' },
  surf: { noun: 'surfing', title: 'Surf', lo: 0, hi: 10, tip: 'For surfing, light wind keeps the waves clean. Green hours below have under 10 knots.' },
  sail: { noun: 'sailing', title: 'Sailing', lo: 7, hi: 22, tip: 'Comfortable sailing is roughly 7–22 knots. Green hours below are in that range.' },
};
const list = spots.map(([name, cc, lat, lon, sport]) => ({ name, cc, lat, lon, sport, cn: country.of(cc), slug: slugify(name) + '-' + cc.toLowerCase() }));
const near = (c, n) => list.filter(o => o !== c).map(o => [o, (o.lat - c.lat) ** 2 + ((o.lon - c.lon) * Math.cos(c.lat * Math.PI / 180)) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, n).map(x => x[0]);
const css = `:root{color-scheme:dark}body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d1117;color:#e9eef3}
a{color:#4da3ff}header{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08)}header a{display:flex;align-items:center;gap:8px;color:#fff;text-decoration:none;font-weight:700}
main{max-width:760px;margin:0 auto;padding:22px 18px 40px}h1{font-size:28px;margin:6px 0 4px;letter-spacing:-.02em}.sub{color:#93a0ad;margin:0 0 18px}
.cta{display:inline-flex;align-items:center;gap:8px;background:linear-gradient(135deg,#4da3ff,#2f6df0);color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:12px;margin:6px 8px 14px 0}
.cta.pr{background:linear-gradient(135deg,#f5b83d,#e0892a);color:#1a1200}
.now{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:16px;margin-bottom:14px;font-size:18px}.now b{font-size:34px}
table{width:100%;border-collapse:collapse;font-size:14px}td,th{padding:7px 6px;text-align:center;border-bottom:1px solid rgba(255,255,255,.06)}th{color:#93a0ad;font-weight:600}
.g{background:rgba(46,204,113,.22)}.y{background:rgba(241,196,15,.16)}.ar{display:inline-block}
h2{font-size:17px;margin:26px 0 10px}.near{display:flex;flex-wrap:wrap;gap:8px}.near a{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:999px;padding:6px 12px;text-decoration:none;color:#e9eef3}
footer{color:#7d8894;font-size:12px;text-align:center;padding:24px 18px}p{line-height:1.6;color:#c9d4df}`;
const script = c => { const s = SPORT[c.sport]; return `<script>
(function(){const lo=${s.lo},hi=${s.hi},kn=v=>Math.round(v*1.94384),dirs=['N','NE','E','SE','S','SW','W','NW'],dn=d=>dirs[Math.round(d/45)%8];
const arrow=d=>'<span class="ar" style="transform:rotate('+(d+180)+'deg)">↑</span>';
const f=new Intl.DateTimeFormat('en',{weekday:'short',hour:'2-digit',hour12:false,timeZone:${JSON.stringify(c.tz)}});
fetch('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${c.lat}&lon=${c.lon}').then(r=>r.json()).then(j=>{const ts=j.properties.timeseries;
const d0=ts[0].data.instant.details;document.getElementById('now').innerHTML='Now: <b>'+kn(d0.wind_speed)+' kn</b> '+arrow(d0.wind_from_direction)+' '+dn(d0.wind_from_direction)+(d0.wind_speed_of_gust!=null?' · gusts '+kn(d0.wind_speed_of_gust)+' kn':'')+' · '+Math.round(d0.air_temperature)+'°C';
let rows='',n=0;for(const x of ts){const t=new Date(x.time);if(t.getUTCHours()%3||n>=24)continue;n++;const d=x.data.instant.details,w=kn(d.wind_speed),g=d.wind_speed_of_gust!=null?kn(d.wind_speed_of_gust):'–';
const cl=w>=lo&&w<=hi?'g':(w>=lo-3&&w<=hi+4?'y':'');rows+='<tr class="'+cl+'"><td>'+f.format(t)+'h</td><td><b>'+w+'</b></td><td>'+g+'</td><td>'+arrow(d.wind_from_direction)+' '+dn(d.wind_from_direction)+'</td><td>'+Math.round(d.air_temperature)+'°</td></tr>';}
const GW=["GO", "MAYBE", "NO GO", "good hours in the next 24 h", "best from", "UTC"];let gh=0,first=-1,hh=0;for(const x of ts){if(hh>=24)break;hh++;const dd=x.data.instant.details,w=kn(dd.wind_speed),g=dd.wind_speed_of_gust!=null?kn(dd.wind_speed_of_gust):w;if(w>=lo&&w<=hi&&g<=hi+12){gh++;if(first<0)first=new Date(x.time).getUTCHours();}}const v=gh>=4?0:gh>=1?1:2,cc=['#2fd27a','#f2c94c','#ff6b6b'][v];document.getElementById('fc').insertAdjacentHTML('beforebegin','<div style="display:flex;align-items:center;gap:14px;border:2px solid '+cc+';border-radius:14px;padding:12px 16px;margin:0 0 14px"><b style="font-size:30px;color:'+cc+'">'+GW[v]+'</b><span>'+gh+' '+GW[3]+(first>=0?' · '+GW[4]+' '+String(first).padStart(2,'0')+':00 '+GW[5]:'')+'</span></div>');document.getElementById('fc').innerHTML='<table><tr><th>Time</th><th>Wind (kn)</th><th>Gusts</th><th>From</th><th>Temp</th></tr>'+rows+'</table>';
}).catch(()=>{document.getElementById('now').textContent='Forecast unavailable right now. Open the live map instead.';});})();
</script>`; };
const tzGuess = c => 'UTC'; // times shown in UTC unless a zone is known
const page = c => {
  const s = SPORT[c.sport];
  const title = `${c.name} wind forecast for ${s.noun} — live wind & waves | Windrova`;
  const desc = `${s.title} forecast for ${c.name}, ${c.cn}: wind speed and gusts in knots, wind direction and the best hours for the next 3 days. Live wind and wave map on Windrova.`;
  const url = `https://windrova.com/spots/${c.slug}/`, live = `/#${c.lat.toFixed(2)},${c.lon.toFixed(2)},10,wind`, waves = `/?go=premium#${c.lat.toFixed(2)},${c.lon.toFixed(2)},9,waves`;
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/logo.svg" type="image/svg+xml"><meta name="theme-color" content="#0d1117">
<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@type': 'WebPage', name: title, url, about: { '@type': 'Place', name: c.name, geo: { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lon }, containedInPlace: { '@type': 'Country', name: c.cn } } })}</script>
<style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header>
<main><h1>${esc(c.name)} — ${s.noun} wind forecast</h1><p class="sub">${esc(c.cn)} · ${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}°</p>
<a class="cta" href="${live}">🌬️ Live wind map</a><a class="cta pr" rel="nofollow" href="${waves}">🌊 Waves &amp; swell (Premium)</a>
<div class="now" id="now">Loading the forecast…</div>
<h2>Next 3 days (UTC)</h2><p>${s.tip}</p><div id="fc"></div>
<h2>Wind and waves at ${esc(c.name)}</h2>
<p>Windrova shows animated live wind, gusts, rain and temperature for ${esc(c.name)}, with a 10-day forecast from the ECMWF and GFS models. Windrova Premium adds wave height, wave period and swell maps, satellite, lightning and hurricane tracking, from €2.49 a month.</p>
<p>Run a kite school, surf shop or club? <a href="/widget/?spot=${c.slug}">Put this wind forecast on your website for free</a>.</p>
<h2>Spots near ${esc(c.name)}</h2><div class="near">${near(c, 8).map(o => `<a href="/spots/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>
</main><footer>Windrova by Halewood Systems · Forecast data: MET Norway (CC BY 4.0) · <a href="/spots/">All spots</a> · <a href="/weather/">Cities</a> · <a href="/privacy.html">Privacy</a></footer>
${script({ ...c, tz: tzGuess(c) })}<script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "1ae1639f8474498a89536545d9edbd7e"}'></script></body></html>`;
};
fs.rmSync(OUT, { recursive: true, force: true });
for (const c of list) { const d = path.join(OUT, c.slug); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'index.html'), page(c)); }
const groups = Object.keys(SPORT).map(k => [SPORT[k].title, list.filter(c => c.sport === k)]);
fs.writeFileSync(path.join(OUT, 'index.html'), `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wind forecasts for kitesurf, windsurf, surf &amp; sailing spots | Windrova</title>
<meta name="description" content="Wind forecasts in knots for ${list.length} of the world's best kitesurf, windsurf, surf and sailing spots, with a live wind and wave map."><link rel="canonical" href="https://windrova.com/spots/"><link rel="icon" href="/logo.svg" type="image/svg+xml"><style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header><main><h1>Wind forecasts for water-sport spots</h1><p class="sub">${list.length} spots worldwide, wind in knots.</p>
${groups.map(([t, g]) => `<h2>${t}</h2><div class="near">${g.map(o => `<a href="/spots/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>`).join('')}
</main><footer>Windrova by Halewood Systems · <a href="/">Live map</a></footer></body></html>`);
fs.writeFileSync(path.join(OUT, 'list.json'), JSON.stringify(list.map(c => [c.name, c.cn, c.lat, c.lon, c.slug])));
// sitemap
const sm = path.join(SITE, 'sitemap.xml');
let xml = fs.readFileSync(sm, 'utf8').replace(/\s*<url><loc>https:\/\/windrova\.com\/spots\/[^<]*<\/loc>.*?<\/url>/g, '');
const add = ['https://windrova.com/widget/', 'https://windrova.com/spots/', ...list.map(c => `https://windrova.com/spots/${c.slug}/`)].map((u, i) => `  <url><loc>${u}</loc><changefreq>daily</changefreq><priority>${i ? '0.7' : '0.8'}</priority></url>`).join('\n');
fs.writeFileSync(sm, xml.replace('</urlset>', add + '\n</urlset>'));
console.log('spot pages:', list.length);
