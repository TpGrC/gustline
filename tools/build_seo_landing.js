// Landing pages for search queries that had impressions but no matching page (Search Console, Dec 2026):
//   /wind-speed/            "wind speed", "wind speed today", "wind speed forecast today", "weather wind"
//   /de/wellen/<spot>/      "wellen <ort>" (German surfers), + index /de/wellen/
// Live numbers come from Open-Meteo (CC BY 4.0) in the browser; tools/city_forecast.py puts today's wave height
// from the GFS-Wave grid into the /de/wellen/ titles on every forecast run.
// Run: node tools/build_seo_landing.js   (idempotent: rewrites the pages and its sitemap entries)
const fs = require('fs'), path = require('path');
const SITE = path.join(__dirname, '..', 'site');
const spots = JSON.parse(fs.readFileSync(path.join(__dirname, 'spots.json'), 'utf8'));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const css = fs.readFileSync(path.join(SITE, 'spots', 'tarifa-es', 'index.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1]
  + `.units{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}.units button,.btn{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.12);color:#e9eef3;border-radius:999px;padding:7px 12px;font:inherit;font-size:13px;cursor:pointer}
.units button.on{background:#2f6df0;border-color:#2f6df0}.row{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}.row input{flex:1;min-width:180px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.12);color:#e9eef3;border-radius:10px;padding:9px 12px;font:inherit}
.res a{display:block;padding:6px 0}.sm{color:#93a0ad;font-size:13px}.bf td:first-child{font-weight:700}`;
const BEACON = `<script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "1ae1639f8474498a89536545d9edbd7e"}'></script>`;
const head = (lang, title, desc, url, extra = '') => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/logo.svg" type="image/svg+xml"><meta name="theme-color" content="#0d1117">${extra}<style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header>`;
const urls = [];

// ---------------- /wind-speed/ ----------------
{
  const url = 'https://windrova.com/wind-speed/';
  const title = 'Wind speed today near me — live wind speed & forecast | Windrova';
  const desc = 'Live wind speed and gusts where you are, in km/h, mph, knots and m/s with the Beaufort number, plus the hour-by-hour wind speed forecast for today and tomorrow. Free, no sign-up.';
  const BF = [[1, 'Calm'], [6, 'Light air'], [12, 'Light breeze'], [20, 'Gentle breeze'], [29, 'Moderate breeze'], [39, 'Fresh breeze'], [50, 'Strong breeze'], [62, 'Near gale'], [75, 'Gale'], [89, 'Strong gale'], [103, 'Storm'], [118, 'Violent storm'], [1e9, 'Hurricane force']];
  const bfRows = BF.map(([hi, n], i) => { const lo = i ? BF[i - 1][0] : 0; return `<tr><td>${i}</td><td>${n}</td><td>${i === 12 ? '118+' : lo + '–' + (hi - 1)}</td><td>${i === 12 ? '64+' : Math.round(lo / 1.852) + '–' + Math.max(0, Math.round(hi / 1.852) - 1)}</td></tr>`; }).join('');
  const faq = [
    ['What is the wind speed today?', 'Windrova shows the current wind speed and gusts for your location (or any place you search) and the forecast for every hour of today and tomorrow, from the ECMWF, GFS, ICON and other weather models via Open-Meteo.'],
    ['How is wind speed measured?', 'Weather stations and forecasts give the mean wind at 10 metres above the ground, averaged over about 10 minutes. Gusts are the short peaks (a few seconds) and are usually 30–60% higher than the mean wind.'],
    ['How do I convert wind speed units?', '1 knot = 1.852 km/h = 1.151 mph = 0.514 m/s. 10 m/s = 36 km/h = 22.4 mph = 19.4 knots.'],
    ['What wind speed is dangerous?', 'From about 50 km/h (Beaufort 7, near gale) walking against the wind gets hard and small boats should stay in port. Gusts above about 90 km/h can break branches and damage roofs.'],
  ];
  const ld = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
  const big = [['London', 'london-gb'], ['New York City', 'new-york-city-us'], ['Paris', 'paris-fr'], ['Sydney', 'sydney-au'], ['Chicago', 'chicago-us'], ['Athens', 'athens-gr'], ['Dubai', 'dubai-ae'], ['Toronto', 'toronto-ca'], ['Berlin', 'berlin-de'], ['Madrid', 'madrid-es'], ['Mumbai', 'mumbai-in'], ['Jakarta', 'jakarta-id']]
    .filter(([, s]) => fs.existsSync(path.join(SITE, 'weather', s)));
  const js = `<script>(function(){var U=[['kmh','km/h',1],['mph','mph',1/1.609344],['kn','kn',1/1.852],['ms','m/s',1/3.6]],u='kmh';try{u=localStorage.getItem('ws_u')||u}catch(e){}
var BF=${JSON.stringify(BF.map(x => x[0]))},BN=${JSON.stringify(BF.map(x => x[1]))},D=['N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'],data=null,place='';
function bf(k){for(var i=0;i<BF.length;i++)if(k<BF[i])return i;return 12}function cv(k){var x=U.filter(function(a){return a[0]===u})[0];return {v:k*x[2],n:x[1]}}
function f(k){var c=cv(k);return (u==='ms'?c.v.toFixed(1):Math.round(c.v))+' '+c.n}function dn(d){return D[Math.round(d/22.5)%16]}
function ar(d){return '<span class="ar" style="transform:rotate('+(d+180)+'deg)">↑</span>'}
var $=function(i){return document.getElementById(i)};
function units(){$('units').innerHTML=U.map(function(a){return '<button data-u="'+a[0]+'" class="'+(a[0]===u?'on':'')+'">'+a[1]+'</button>'}).join('');}
$('units').onclick=function(e){var b=e.target.closest('button');if(!b)return;u=b.dataset.u;try{localStorage.setItem('ws_u',u)}catch(e){}units();draw();};
function draw(){if(!data)return;var c=data.current,k=c.wind_speed_10m,b=bf(k);
$('now').innerHTML='<div class="sm">'+place+'</div><b>'+f(k)+'</b> '+ar(c.wind_direction_10m)+' from '+dn(c.wind_direction_10m)+' · gusts '+f(c.wind_gusts_10m)+'<div class="sm">Beaufort '+b+' – '+BN[b]+' · '+new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'})+'</div>';
var h=data.hourly,rows='',t0=Date.now()-3600e3,n=0,mx=0,mh='';for(var i=0;i<h.time.length&&n<36;i++){var t=new Date(h.time[i]+'Z').getTime()-data.utc_offset_seconds*1000;if(t<t0)continue;n++;var w=h.wind_speed_10m[i],g=h.wind_gusts_10m[i];if(n<=24&&w>mx){mx=w;mh=h.time[i].slice(11,16)}
rows+='<tr><td>'+(n===1||h.time[i].slice(11,13)==='00'?h.time[i].slice(5,10)+' ':'')+h.time[i].slice(11,16)+'</td><td><b>'+f(w)+'</b></td><td>'+f(g)+'</td><td>'+ar(h.wind_direction_10m[i])+' '+dn(h.wind_direction_10m[i])+'</td><td>'+bf(w)+'</td></tr>';}
$('fc').innerHTML='<p>Strongest wind in the next 24 hours: <b>'+f(mx)+'</b> around '+mh+' (local time).</p><table><tr><th>Time</th><th>Wind</th><th>Gusts</th><th>From</th><th>Bft</th></tr>'+rows+'</table>';
$('map').href='/#'+data.latitude.toFixed(2)+','+data.longitude.toFixed(2)+',9,wind';}
function load(lat,lon,name){place=name||(lat.toFixed(2)+'°, '+lon.toFixed(2)+'°');$('now').textContent='Loading the wind speed…';
fetch('https://api.open-meteo.com/v1/forecast?latitude='+lat.toFixed(3)+'&longitude='+lon.toFixed(3)+'&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&forecast_days=3&timezone=auto').then(function(r){return r.json()}).then(function(j){if(!j.current)throw 0;data=j;draw();}).catch(function(){$('now').textContent='Wind data is not available right now. Try again in a minute.';});}
function gps(){if(!navigator.geolocation){return}navigator.geolocation.getCurrentPosition(function(p){load(p.coords.latitude,p.coords.longitude,'Your location')},function(){},{timeout:10000,maximumAge:600000});}
$('gps').onclick=gps;
$('q').onkeydown=function(e){if(e.key==='Enter')$('go').click()};
$('go').onclick=function(){var q=$('q').value.trim();if(q.length<2)return;fetch('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name='+encodeURIComponent(q)).then(function(r){return r.json()}).then(function(j){var r=j.results||[];
$('res').innerHTML=r.length?r.map(function(x,i){return '<a href="#" data-i="'+i+'">'+[x.name,x.admin1,x.country].filter(Boolean).join(', ')+'</a>'}).join(''):'No place found.';
$('res').onclick=function(e){var a=e.target.closest('a');if(!a)return;e.preventDefault();var x=r[+a.dataset.i];$('res').innerHTML='';load(x.latitude,x.longitude,[x.name,x.country].filter(Boolean).join(', '));};});};
units();
fetch('https://windrova-api.thomaslipknot1.workers.dev/whereami').then(function(r){return r.json()}).then(function(j){if(!data&&isFinite(j.lat))load(j.lat,j.lon,(j.city?j.city+(j.country?', '+j.country:''):'')+' (approximate)');else if(!data)load(51.51,-0.13,'London');}).catch(function(){if(!data)load(51.51,-0.13,'London');});
try{navigator.permissions&&navigator.permissions.query({name:'geolocation'}).then(function(s){if(s.state==='granted')gps();});}catch(e){}
})();</script>`;
  const html = head('en', title, desc, url, `<script type="application/ld+json">${JSON.stringify(ld)}</script>`) + `
<main><h1>Wind speed today</h1><p class="sub">Live wind speed and gusts near you, with the forecast for every hour of today and tomorrow.</p>
<div class="row"><button class="btn" id="gps">📍 Use my location</button><input id="q" placeholder="Search a city, beach or airport" aria-label="Search a place"><button class="btn" id="go">Search</button></div><div class="res" id="res"></div>
<div class="units" id="units"></div>
<div class="now" id="now">Loading the wind speed…</div>
<a class="cta" id="map" href="/#wind">🌬️ Open the live wind map</a><a class="cta" href="/spots/" style="background:rgba(255,255,255,.08)">🏄 Wind at kite, windsurf &amp; sailing spots</a>
<h2>Wind speed forecast today and tomorrow</h2><div id="fc"></div>
<h2>Wind speed by Beaufort scale</h2><table class="bf"><tr><th>Bft</th><th>Name</th><th>km/h</th><th>knots</th></tr>${bfRows}</table>
${faq.map(([q, a]) => `<h2>${esc(q)}</h2><p>${esc(a)}</p>`).join('')}
<h2>Weather and wind map</h2><p>The Windrova live map animates the wind everywhere on Earth, with gusts, rain, temperature, waves and 40+ more layers from 8 weather models, forecasts up to 15 days, live airport stations and ocean buoys. It is free and works on phones and computers.</p>
<h2>Wind speed in big cities</h2><div class="near">${big.map(([n, s]) => `<a href="/weather/${s}/">${esc(n)}</a>`).join('')}<a href="/weather/">All 5,000 cities</a></div>
</main><footer>Windrova · Halewood Systems · Wind data: <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) · <a href="/windy-alternative/">Windy alternative</a> · <a href="/privacy.html">Privacy</a></footer>
${js}${BEACON}</body></html>`;
  fs.mkdirSync(path.join(SITE, 'wind-speed'), { recursive: true });
  fs.writeFileSync(path.join(SITE, 'wind-speed', 'index.html'), html); urls.push([url, '0.9']);
}

// ---------------- /de/wellen/<spot>/ ----------------
{
  const NOSEA = /^Lake |Silvaplana|Neusiedl|Hood River|\(Elbe\)|Ohrid|Toronto|Ijsselmeer|Ringkøbing/;
  const country = new Intl.DisplayNames(['de'], { type: 'region' });
  const list = spots.filter(s => !NOSEA.test(s[0])).map(([name, cc, lat, lon, sport]) => ({ name, cc, lat, lon, sport, cn: country.of(cc), slug: slugify(name) + '-' + cc.toLowerCase() }));
  const near = (c, n) => list.filter(o => o !== c).map(o => [o, (o.lat - c.lat) ** 2 + ((o.lon - c.lon) * Math.cos(c.lat * Math.PI / 180)) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, n).map(x => x[0]);
  const OUT = path.join(SITE, 'de', 'wellen');
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const c of list) {
    const url = `https://windrova.com/de/wellen/${c.slug}/`;
    const title = `Wellen ${c.name} heute — Wellenhöhe, Dünung & Periode | Windrova`;
    const desc = `Wellen in ${c.name} (${c.cn}) heute und an den nächsten 3 Tagen: Wellenhöhe, Dünung, Periode, Windwellen, Wassertemperatur und Wind, Stunde für Stunde. Kostenlos.`;
    const js = `<script>(function(){var D=['N','NO','O','SO','S','SW','W','NW'],dn=function(d){return d==null?'–':D[Math.round(d/45)%8]},ar=function(d){return d==null?'':'<span class="ar" style="transform:rotate('+(d+180)+'deg)">↑</span>'},m=function(x){return x==null?'–':x.toFixed(1).replace('.',',')},$=function(i){return document.getElementById(i)};
var q='latitude=${c.lat}&longitude=${c.lon}&forecast_days=3&timezone=auto';
Promise.all([fetch('https://marine-api.open-meteo.com/v1/marine?'+q+'&hourly=wave_height,wave_period,wave_direction,swell_wave_height,swell_wave_period,swell_wave_direction,wind_wave_height,sea_surface_temperature&cell_selection=sea').then(function(r){return r.json()}),
fetch('https://api.open-meteo.com/v1/forecast?'+q+'&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn').then(function(r){return r.json()}).catch(function(){return null})]).then(function(a){var M=a[0].hourly,W=a[1]&&a[1].hourly;if(!M||!M.wave_height||M.wave_height.every(function(x){return x==null}))throw 0;
var now=new Date(Date.now()+a[0].utc_offset_seconds*1000).toISOString().slice(0,13),i0=Math.max(0,M.time.findIndex(function(t){return t.slice(0,13)>=now}));
var h=M.wave_height[i0],sst=M.sea_surface_temperature?M.sea_surface_temperature[i0]:null;
var mx=0,mt='';for(var i=i0;i<Math.min(i0+24,M.time.length);i++)if(M.wave_height[i]!=null&&M.wave_height[i]>mx){mx=M.wave_height[i];mt=M.time[i].slice(11,16)}
$('now').innerHTML='Jetzt: <b>'+m(h)+' m</b> '+ar(M.wave_direction[i0])+' aus '+dn(M.wave_direction[i0])+' · Periode '+(M.wave_period[i0]!=null?Math.round(M.wave_period[i0])+' s':'–')+'<div style="font-size:15px;margin-top:6px">Dünung '+m(M.swell_wave_height[i0])+' m'+(M.swell_wave_period[i0]!=null?', '+Math.round(M.swell_wave_period[i0])+' s':'')+' aus '+dn(M.swell_wave_direction[i0])+' · Windwellen '+m(M.wind_wave_height[i0])+' m'+(sst!=null?' · Wasser '+Math.round(sst)+' °C':'')+(W?' · Wind '+Math.round(W.wind_speed_10m[i0])+' kn aus '+dn(W.wind_direction_10m[i0]):'')+'</div><div style="font-size:15px;margin-top:6px">Höchste Wellen in den nächsten 24 h: <b>'+m(mx)+' m</b> gegen '+mt+' Uhr</div>';
var rows='',n=0,f=new Intl.DateTimeFormat('de',{weekday:'short',timeZone:'UTC'});for(var i=i0;i<M.time.length;i++){if(+M.time[i].slice(11,13)%3)continue;var t=new Date(M.time[i]+'Z'),wh=M.wave_height[i],sp=M.swell_wave_period[i]!=null?M.swell_wave_period[i]:M.wave_period[i];
var cl=wh!=null&&sp!=null&&wh>=0.6&&sp>=9&&(!W||W.wind_speed_10m[i]<12)?'g':(wh!=null&&wh>=0.4&&sp!=null&&sp>=7?'y':'');
rows+='<tr class="'+cl+'"><td>'+f.format(t)+' '+M.time[i].slice(11,13)+' Uhr</td><td><b>'+m(wh)+'</b></td><td>'+(M.wave_period[i]!=null?Math.round(M.wave_period[i]):'–')+'</td><td>'+ar(M.wave_direction[i])+' '+dn(M.wave_direction[i])+'</td><td>'+m(M.swell_wave_height[i])+'</td><td>'+(W?Math.round(W.wind_speed_10m[i])+' '+dn(W.wind_direction_10m[i]):'–')+'</td></tr>';}
$('fc').innerHTML='<table><tr><th>Zeit</th><th>Wellen (m)</th><th>Periode (s)</th><th>Aus</th><th>Dünung (m)</th><th>Wind (kn)</th></tr>'+rows+'</table>';
}).catch(function(){$('now').textContent='Für diesen Ort gibt es gerade keine Wellendaten.';});})();</script>`;
    const html = head('de', title, desc, url) + `
<main><h1>Wellen ${esc(c.name)} heute</h1><p class="sub">${esc(c.cn)} · ${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}°</p>
<!--sx--><!--/sx--><div class="now" id="now">Wellenvorhersage wird geladen…</div>
<a class="cta" href="/de/spots/${c.slug}/">🌬️ Windvorhersage ${esc(c.name)}</a><a class="cta pr" rel="nofollow" href="/?go=premium#${c.lat.toFixed(2)},${c.lon.toFixed(2)},9,waves">🌊 Animierte Wellenkarte (Premium)</a>
<h2>Wellenvorhersage für die nächsten 3 Tage (Ortszeit)</h2><p>Grün: mindestens 0,6 m Wellen mit 9 s Periode oder mehr und unter 12 kn Wind. Gelb: kleinere oder kürzere Wellen. Eine längere Periode bedeutet meist kräftigere, sauberere Wellen.</p><div id="fc"></div>
<h2>Wellen und Dünung in ${esc(c.name)}</h2><p>Die Wellenhöhe ist die signifikante Wellenhöhe (Mittel des höchsten Drittels der Wellen). Dünung kommt aus fernen Sturmgebieten und hat eine lange Periode, Windwellen entstehen durch den Wind vor Ort. Auf der Windrova-Karte siehst du Wind, Böen, Regen und Temperatur kostenlos und mit Premium zusätzlich animierte Wellen, Dünung und Windwellen.</p>
<h2>Wellen in der Nähe</h2><div class="near">${near(c, 8).map(o => `<a href="/de/wellen/${o.slug}/">Wellen ${esc(o.name)}</a>`).join('')}</div>
</main><footer>Windrova · Halewood Systems · Wellen- und Winddaten: <a href="https://open-meteo.com/">Open-Meteo</a> (CC BY 4.0) · <a href="/de/wellen/">Alle Wellen-Spots</a> · <a href="/de/spots/">Wind-Spots</a></footer>
${js}${BEACON}</body></html>`;
    const d = path.join(OUT, c.slug); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'index.html'), html); urls.push([url, '0.6']);
    // link from the German wind page of the same spot
    const sf = path.join(SITE, 'de', 'spots', c.slug, 'index.html');
    if (fs.existsSync(sf)) {
      let h = fs.readFileSync(sf, 'utf8').replace(/<!--wl-->.*?<!--\/wl-->/s, '');
      h = h.replace('<div class="now" id="now">', `<!--wl--><p><a href="/de/wellen/${c.slug}/">🌊 Wellen ${esc(c.name)} heute: Wellenhöhe, Dünung und Periode</a></p><!--/wl--><div class="now" id="now">`);
      fs.writeFileSync(sf, h);
    }
  }
  const byC = {}; for (const c of list) (byC[c.cn] = byC[c.cn] || []).push(c);
  fs.writeFileSync(path.join(OUT, 'index.html'), head('de', 'Wellen heute — Wellenvorhersage für Surfspots weltweit | Windrova', `Wellenhöhe, Dünung und Periode heute für ${list.length} Surf-, Kite- und Windsurfspots weltweit, Stunde für Stunde. Kostenlos.`, 'https://windrova.com/de/wellen/') + `
<main><h1>Wellen heute</h1><p class="sub">Wellenvorhersage für ${list.length} Spots weltweit: Wellenhöhe, Dünung, Periode und Wind.</p>
${Object.keys(byC).sort((a, b) => a.localeCompare(b, 'de')).map(k => `<h2>${esc(k)}</h2><div class="near">${byC[k].map(o => `<a href="/de/wellen/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>`).join('')}
</main><footer>Windrova · <a href="/">Live-Karte</a> · <a href="/de/spots/">Wind-Spots</a></footer>${BEACON}</body></html>`);
  urls.push(['https://windrova.com/de/wellen/', '0.7']);
  console.log('wellen pages:', list.length);
}

const sm = path.join(SITE, 'sitemap.xml');
let xml = fs.readFileSync(sm, 'utf8').replace(/\s*<url><loc>https:\/\/windrova\.com\/(wind-speed\/|de\/wellen\/)[^<]*<\/loc>.*?<\/url>/g, '');
fs.writeFileSync(sm, xml.replace('</urlset>', urls.map(([u, p]) => `  <url><loc>${u}</loc><changefreq>daily</changefreq><priority>${p}</priority></url>`).join('\n') + '\n</urlset>'));
console.log('landing urls:', urls.length);
