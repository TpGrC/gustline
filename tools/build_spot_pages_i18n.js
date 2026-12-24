// Spot pages in Spanish, Portuguese, French and German: site/<lang>/spots/<slug>/ + index, hreflang, sitemap.
// Run after build_spot_pages.js:  node tools/build_spot_pages_i18n.js
const fs = require('fs'), path = require('path');
const SITE = path.join(__dirname, '..', 'site');
const spots = JSON.parse(fs.readFileSync(path.join(__dirname, 'spots.json'), 'utf8'));
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slugify = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const LANGS = ['es', 'pt', 'fr', 'de'];
const LO = { kite: [12, 28], windsurf: [14, 35], surf: [0, 10], sail: [7, 22] };
const T = {
  es: { sport: { kite: 'kitesurf', windsurf: 'windsurf', surf: 'surf', sail: 'vela' }, title: (n, s) => `Previsión de viento en ${n} para ${s} — viento y olas en vivo | Windrova`,
    desc: (n, c, s) => `Previsión de viento para ${s} en ${n}, ${c}: viento y rachas en nudos, dirección y las mejores horas de los próximos 3 días. Mapa de viento y olas en vivo.`,
    h1: (n, s) => `${n}: previsión de viento para ${s}`, live: 'Mapa de viento en vivo', waves: 'Olas y mar de fondo (Premium)', loading: 'Cargando la previsión…', next: 'Próximos 3 días (UTC)',
    tip: { kite: 'La mayoría de riders necesita 12–28 nudos. Las horas en verde están en ese rango.', windsurf: 'El planeo suele empezar hacia 14 nudos. Horas en verde: 14–35 nudos.', surf: 'Para surfear, poco viento deja las olas limpias. Horas en verde: menos de 10 nudos.', sail: 'Para navegar cómodo, unos 7–22 nudos. Horas en verde en ese rango.' },
    about: n => `Viento y olas en ${n}`, body: n => `Windrova muestra viento animado en vivo, rachas, lluvia y temperatura en ${n}, con previsión de 10 días de los modelos ECMWF y GFS. Windrova Premium añade altura y periodo de ola, mar de fondo, satélite, rayos y huracanes, desde 2,49 € al mes.`,
    widget: 'Pon esta previsión de viento gratis en tu web', near: n => `Spots cerca de ${n}`, all: 'Todos los spots', now: 'Ahora', gusts: 'rachas', th: ['Hora', 'Viento (kn)', 'Rachas', 'De', 'Temp'], err: 'Previsión no disponible ahora.',
    idxT: 'Previsión de viento para spots de kitesurf, windsurf, surf y vela | Windrova', idxH: 'Previsión de viento para spots', idxS: n => `${n} spots en todo el mundo, viento en nudos.` },
  pt: { sport: { kite: 'kitesurf', windsurf: 'windsurf', surf: 'surf', sail: 'vela' }, title: (n, s) => `Previsão de vento em ${n} para ${s} — vento e ondas ao vivo | Windrova`,
    desc: (n, c, s) => `Previsão de vento para ${s} em ${n}, ${c}: vento e rajadas em nós, direção e as melhores horas dos próximos 3 dias. Mapa de vento e ondas ao vivo.`,
    h1: (n, s) => `${n}: previsão de vento para ${s}`, live: 'Mapa de vento ao vivo', waves: 'Ondas e ondulação (Premium)', loading: 'A carregar a previsão…', next: 'Próximos 3 dias (UTC)',
    tip: { kite: 'A maioria dos riders precisa de 12–28 nós. As horas a verde estão nesse intervalo.', windsurf: 'O planeio começa por volta dos 14 nós. Horas a verde: 14–35 nós.', surf: 'Para surfar, pouco vento deixa as ondas limpas. Horas a verde: menos de 10 nós.', sail: 'Para velejar com conforto, cerca de 7–22 nós. Horas a verde nesse intervalo.' },
    about: n => `Vento e ondas em ${n}`, body: n => `O Windrova mostra vento animado ao vivo, rajadas, chuva e temperatura em ${n}, com previsão de 10 dias dos modelos ECMWF e GFS. O Windrova Premium junta altura e período das ondas, ondulação, satélite, raios e furacões, desde 2,49 € por mês.`,
    widget: 'Coloque esta previsão de vento grátis no seu site', near: n => `Spots perto de ${n}`, all: 'Todos os spots', now: 'Agora', gusts: 'rajadas', th: ['Hora', 'Vento (kn)', 'Rajadas', 'De', 'Temp'], err: 'Previsão indisponível agora.',
    idxT: 'Previsão de vento para spots de kitesurf, windsurf, surf e vela | Windrova', idxH: 'Previsão de vento para spots', idxS: n => `${n} spots no mundo inteiro, vento em nós.` },
  fr: { sport: { kite: 'le kitesurf', windsurf: 'la planche à voile', surf: 'le surf', sail: 'la voile' }, title: (n, s) => `Prévisions de vent à ${n} pour ${s} — vent et vagues en direct | Windrova`,
    desc: (n, c, s) => `Prévisions de vent pour ${s} à ${n}, ${c} : vent et rafales en nœuds, direction et meilleures heures sur 3 jours. Carte du vent et des vagues en direct.`,
    h1: (n, s) => `${n} : prévisions de vent pour ${s}`, live: 'Carte du vent en direct', waves: 'Vagues et houle (Premium)', loading: 'Chargement des prévisions…', next: '3 prochains jours (UTC)',
    tip: { kite: 'La plupart des riders ont besoin de 12 à 28 nœuds. Les heures en vert sont dans cette plage.', windsurf: 'Le planing commence vers 14 nœuds. Heures en vert : 14 à 35 nœuds.', surf: 'Pour surfer, peu de vent garde les vagues propres. Heures en vert : moins de 10 nœuds.', sail: 'Navigation confortable entre 7 et 22 nœuds environ. Heures en vert dans cette plage.' },
    about: n => `Vent et vagues à ${n}`, body: n => `Windrova affiche le vent animé en direct, les rafales, la pluie et la température à ${n}, avec 10 jours de prévisions des modèles ECMWF et GFS. Windrova Premium ajoute hauteur et période des vagues, houle, satellite, foudre et ouragans, dès 2,49 € par mois.`,
    widget: 'Affichez gratuitement ces prévisions sur votre site', near: n => `Spots près de ${n}`, all: 'Tous les spots', now: 'Maintenant', gusts: 'rafales', th: ['Heure', 'Vent (kn)', 'Rafales', 'De', 'Temp'], err: 'Prévisions indisponibles pour le moment.',
    idxT: 'Prévisions de vent pour spots de kitesurf, windsurf, surf et voile | Windrova', idxH: 'Prévisions de vent pour les spots', idxS: n => `${n} spots dans le monde, vent en nœuds.` },
  de: { sport: { kite: 'Kitesurfen', windsurf: 'Windsurfen', surf: 'Surfen', sail: 'Segeln' }, title: (n, s) => `Windvorhersage ${n} zum ${s} — Wind & Wellen live | Windrova`,
    desc: (n, c, s) => `Windvorhersage zum ${s} in ${n}, ${c}: Wind und Böen in Knoten, Windrichtung und die besten Stunden der nächsten 3 Tage. Live-Karte für Wind und Wellen.`,
    h1: (n, s) => `${n}: Windvorhersage zum ${s}`, live: 'Live-Windkarte', waves: 'Wellen & Dünung (Premium)', loading: 'Vorhersage wird geladen…', next: 'Nächste 3 Tage (UTC)',
    tip: { kite: 'Die meisten Kiter brauchen 12–28 Knoten. Grüne Stunden liegen in diesem Bereich.', windsurf: 'Gleiten beginnt meist ab 14 Knoten. Grüne Stunden: 14–35 Knoten.', surf: 'Zum Surfen hält wenig Wind die Wellen sauber. Grüne Stunden: unter 10 Knoten.', sail: 'Angenehmes Segeln bei etwa 7–22 Knoten. Grüne Stunden in diesem Bereich.' },
    about: n => `Wind und Wellen in ${n}`, body: n => `Windrova zeigt animierten Live-Wind, Böen, Regen und Temperatur für ${n}, mit 10-Tage-Vorhersage der Modelle ECMWF und GFS. Windrova Premium ergänzt Wellenhöhe und -periode, Dünung, Satellit, Blitze und Hurrikane, ab 2,49 € im Monat.`,
    widget: 'Diese Windvorhersage kostenlos auf deiner Website zeigen', near: n => `Spots in der Nähe von ${n}`, all: 'Alle Spots', now: 'Jetzt', gusts: 'Böen', th: ['Zeit', 'Wind (kn)', 'Böen', 'Aus', 'Temp'], err: 'Vorhersage gerade nicht verfügbar.',
    idxT: 'Windvorhersage für Kitesurf-, Windsurf-, Surf- und Segelspots | Windrova', idxH: 'Windvorhersage für Spots', idxS: n => `${n} Spots weltweit, Wind in Knoten.` },
};
const css = fs.readFileSync(path.join(SITE, 'spots', 'tarifa-es', 'index.html'), 'utf8').match(/<style>([\s\S]*?)<\/style>/)[1];
const near = (list, c, n) => list.filter(o => o !== c).map(o => [o, (o.lat - c.lat) ** 2 + ((o.lon - c.lon) * Math.cos(c.lat * Math.PI / 180)) ** 2]).sort((a, b) => a[1] - b[1]).slice(0, n).map(x => x[0]);
const alts = slug => ['en', ...LANGS].map(l => `<link rel="alternate" hreflang="${l}" href="https://windrova.com/${l === 'en' ? '' : l + '/'}spots/${slug ? slug + '/' : ''}">`).join('') + `<link rel="alternate" hreflang="x-default" href="https://windrova.com/spots/${slug ? slug + '/' : ''}">`;
const urls = [];
for (const L of LANGS) {
  const t = T[L], country = new Intl.DisplayNames([L], { type: 'region' }), OUT = path.join(SITE, L, 'spots');
  const list = spots.map(([name, cc, lat, lon, sport]) => ({ name, cc, lat, lon, sport, cn: country.of(cc), slug: slugify(name) + '-' + cc.toLowerCase() }));
  fs.rmSync(OUT, { recursive: true, force: true });
  for (const c of list) {
    const sp = t.sport[c.sport], [lo, hi] = LO[c.sport], url = `https://windrova.com/${L}/spots/${c.slug}/`;
    const live = `/#${c.lat.toFixed(2)},${c.lon.toFixed(2)},10,wind`, waves = `/?go=premium#${c.lat.toFixed(2)},${c.lon.toFixed(2)},9,waves`;
    const js = `<script>(function(){const lo=${lo},hi=${hi},kn=v=>Math.round(v*1.94384),dirs=['N','NE','E','SE','S','SW','W','NW'],dn=d=>dirs[Math.round(d/45)%8];
const arrow=d=>'<span class="ar" style="transform:rotate('+(d+180)+'deg)">↑</span>';const f=new Intl.DateTimeFormat('${L}',{weekday:'short',hour:'2-digit',hour12:false,timeZone:'UTC'});
fetch('https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${c.lat}&lon=${c.lon}').then(r=>r.json()).then(j=>{const ts=j.properties.timeseries,d0=ts[0].data.instant.details;
document.getElementById('now').innerHTML=${JSON.stringify(t.now)}+': <b>'+kn(d0.wind_speed)+' kn</b> '+arrow(d0.wind_from_direction)+' '+dn(d0.wind_from_direction)+(d0.wind_speed_of_gust!=null?' · '+${JSON.stringify(t.gusts)}+' '+kn(d0.wind_speed_of_gust)+' kn':'')+' · '+Math.round(d0.air_temperature)+'°C';
let rows='',n=0;for(const x of ts){const tt=new Date(x.time);if(tt.getUTCHours()%3||n>=24)continue;n++;const d=x.data.instant.details,w=kn(d.wind_speed),g=d.wind_speed_of_gust!=null?kn(d.wind_speed_of_gust):'–';
const cl=w>=lo&&w<=hi?'g':(w>=lo-3&&w<=hi+4?'y':'');rows+='<tr class="'+cl+'"><td>'+f.format(tt)+'h</td><td><b>'+w+'</b></td><td>'+g+'</td><td>'+arrow(d.wind_from_direction)+' '+dn(d.wind_from_direction)+'</td><td>'+Math.round(d.air_temperature)+'°</td></tr>';}
document.getElementById('fc').innerHTML='<table><tr>${t.th.map(h => '<th>' + h + '</th>').join('')}</tr>'+rows+'</table>';}).catch(()=>{document.getElementById('now').textContent=${JSON.stringify(t.err)};});})();</script>`;
    const title = t.title(c.name, sp), desc = t.desc(c.name, c.cn, sp);
    const html = `<!DOCTYPE html><html lang="${L}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}">${alts(c.slug)}
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="${url}">
<link rel="icon" href="/favicon.ico" sizes="any"><link rel="icon" href="/logo.svg" type="image/svg+xml"><meta name="theme-color" content="#0d1117"><style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header>
<main><h1>${esc(t.h1(c.name, sp))}</h1><p class="sub">${esc(c.cn)} · ${c.lat.toFixed(2)}°, ${c.lon.toFixed(2)}°</p>
<a class="cta" href="${live}">🌬️ ${t.live}</a><a class="cta pr" rel="nofollow" href="${waves}">🌊 ${esc(t.waves)}</a>
<div class="now" id="now">${t.loading}</div><h2>${t.next}</h2><p>${esc(t.tip[c.sport])}</p><div id="fc"></div>
<h2>${esc(t.about(c.name))}</h2><p>${esc(t.body(c.name))}</p><p><a href="/widget/?spot=${c.slug}">${esc(t.widget)}</a></p>
<h2>${esc(t.near(c.name))}</h2><div class="near">${near(list, c, 8).map(o => `<a href="/${L}/spots/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>
</main><footer>Windrova · Halewood Systems · MET Norway (CC BY 4.0) · <a href="/${L}/spots/">${t.all}</a> · <a href="/spots/${c.slug}/">English</a></footer>
${js}<script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "1ae1639f8474498a89536545d9edbd7e"}'></script></body></html>`;
    const d = path.join(OUT, c.slug); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'index.html'), html); urls.push(url);
  }
  fs.writeFileSync(path.join(OUT, 'index.html'), `<!DOCTYPE html><html lang="${L}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t.idxT)}</title>
<link rel="canonical" href="https://windrova.com/${L}/spots/">${alts('')}<link rel="icon" href="/logo.svg" type="image/svg+xml"><style>${css}</style></head><body>
<header><a href="/"><img src="/logo.svg" width="28" height="28" alt="">Windrova</a></header><main><h1>${t.idxH}</h1><p class="sub">${t.idxS(list.length)}</p>
${['kite', 'windsurf', 'surf', 'sail'].map(k => `<h2>${t.sport[k]}</h2><div class="near">${list.filter(c => c.sport === k).map(o => `<a href="/${L}/spots/${o.slug}/">${esc(o.name)}</a>`).join('')}</div>`).join('')}
</main><footer>Windrova · <a href="/">Live map</a></footer></body></html>`);
  urls.push(`https://windrova.com/${L}/spots/`);
}
// hreflang on the English pages
for (const [name, cc] of spots) {
  const slug = slugify(name) + '-' + cc.toLowerCase(), f = path.join(SITE, 'spots', slug, 'index.html');
  let h = fs.readFileSync(f, 'utf8'); if (!h.includes('hreflang')) fs.writeFileSync(f, h.replace(/(<link rel="canonical"[^>]*>)/, '$1' + alts(slug)));
}
const sm = path.join(SITE, 'sitemap.xml');
let xml = fs.readFileSync(sm, 'utf8').replace(/\s*<url><loc>https:\/\/windrova\.com\/(es|pt|fr|de)\/spots\/[^<]*<\/loc>.*?<\/url>/g, '');
fs.writeFileSync(sm, xml.replace('</urlset>', urls.map(u => `  <url><loc>${u}</loc><changefreq>daily</changefreq><priority>0.6</priority></url>`).join('\n') + '\n</urlset>'));
console.log('localized spot pages:', urls.length);
