# World weather news for windrova.com/news/ (English). Original, data-driven articles from forecast numbers.
# Run by forecast.yml before publishing; keeps the archive from the last published copy in /tmp/lastsite.
import json, os, re, html, datetime as dt, urllib.request, urllib.parse

SITE = os.path.join(os.path.dirname(__file__), '..', 'site')
OUT = os.path.join(SITE, 'news')
PREV = '/tmp/lastsite/news/articles.json'
BASE = 'https://windrova.com/news/'
now = dt.datetime.now(dt.timezone.utc)

REGIONS = [
 ('USA', 'us', [('New York', 40.71, -74.01), ('Chicago', 41.88, -87.63), ('Miami', 25.76, -80.19), ('Dallas', 32.78, -96.80), ('Denver', 39.74, -104.99), ('Los Angeles', 34.05, -118.24), ('Seattle', 47.61, -122.33), ('Atlanta', 33.75, -84.39), ('Minneapolis', 44.98, -93.27), ('Boston', 42.36, -71.06), ('San Francisco', 37.77, -122.42), ('Sacramento', 38.58, -121.49), ('Houston', 29.76, -95.37), ('New Orleans', 29.95, -90.07), ('Buffalo', 42.89, -78.88), ('Salt Lake City', 40.76, -111.89), ('Portland', 45.52, -122.68), ('Washington DC', 38.91, -77.04)]),
 ('Canada', 'ca', [('Toronto', 43.65, -79.38), ('Montreal', 45.50, -73.57), ('Vancouver', 49.28, -123.12), ('Calgary', 51.05, -114.07), ('Winnipeg', 49.90, -97.14)]),
 ('UK and Ireland', 'uk', [('London', 51.51, -0.13), ('Manchester', 53.48, -2.24), ('Edinburgh', 55.95, -3.19), ('Cardiff', 51.48, -3.18), ('Belfast', 54.60, -5.93), ('Dublin', 53.35, -6.26)]),
 ('Europe', 'europe', [('Paris', 48.86, 2.35), ('Berlin', 52.52, 13.40), ('Madrid', 40.42, -3.70), ('Rome', 41.90, 12.50), ('Amsterdam', 52.37, 4.90), ('Vienna', 48.21, 16.37), ('Warsaw', 52.23, 21.01), ('Stockholm', 59.33, 18.07), ('Athens', 37.98, 23.73), ('Istanbul', 41.01, 28.98), ('Lisbon', 38.72, -9.14), ('Bucharest', 44.43, 26.10)]),
 ('India', 'india', [('Delhi', 28.61, 77.21), ('Mumbai', 19.08, 72.88), ('Kolkata', 22.57, 88.36), ('Chennai', 13.08, 80.27), ('Bengaluru', 12.97, 77.59), ('Srinagar', 34.08, 74.80)]),
 ('Japan and Korea', 'japan', [('Tokyo', 35.68, 139.69), ('Osaka', 34.69, 135.50), ('Sapporo', 43.06, 141.35), ('Niigata', 37.92, 139.04), ('Fukuoka', 33.59, 130.40), ('Seoul', 37.57, 126.98), ('Busan', 35.18, 129.08)]),
 ('China', 'china', [('Beijing', 39.90, 116.40), ('Shanghai', 31.23, 121.47), ('Guangzhou', 23.13, 113.26), ('Chengdu', 30.57, 104.07), ('Harbin', 45.80, 126.53), ('Hong Kong', 22.32, 114.17)]),
 ('Southeast Asia', 'sea', [('Manila', 14.60, 120.98), ('Bangkok', 13.76, 100.50), ('Jakarta', -6.21, 106.85), ('Singapore', 1.35, 103.82), ('Hanoi', 21.03, 105.85), ('Kuala Lumpur', 3.14, 101.69)]),
 ('Australia and New Zealand', 'australia', [('Sydney', -33.87, 151.21), ('Melbourne', -37.81, 144.96), ('Brisbane', -27.47, 153.03), ('Perth', -31.95, 115.86), ('Darwin', -12.46, 130.84), ('Auckland', -36.85, 174.76)]),
 ('Latin America', 'latam', [('Mexico City', 19.43, -99.13), ('São Paulo', -23.55, -46.63), ('Rio de Janeiro', -22.91, -43.17), ('Buenos Aires', -34.60, -58.38), ('Bogotá', 4.71, -74.07), ('Lima', -12.05, -77.04), ('Santiago', -33.45, -70.67)]),
 ('Middle East and Africa', 'mea', [('Dubai', 25.20, 55.27), ('Riyadh', 24.71, 46.68), ('Cairo', 30.04, 31.24), ('Lagos', 6.52, 3.38), ('Nairobi', -1.29, 36.82), ('Johannesburg', -26.20, 28.05), ('Cape Town', -33.92, 18.42), ('Casablanca', 33.57, -7.59)]),
]
CITIES = [(r, c, la, lo) for r, _, cs in REGIONS for c, la, lo in cs]
DIRS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west']
PHR = {'snow': 'snow', 'storm': 'thunderstorms', 'heavy': 'heavy rain', 'rain': 'rain', 'fog': 'fog', 'cloud': 'clouds', 'sun': 'sunshine'}
RANK = ['snow', 'storm', 'heavy', 'rain', 'fog', 'cloud', 'sun']

def F(c): return round(c * 9 / 5 + 32)
def mph(k): return round(k / 1.609)
def dname(a): return DIRS[int(((a % 360) + 22.5) // 45) % 8]
def fdate(d): return d.strftime('%A %-d %B')
def kind(code, rain, snow):
    if snow >= 1 or code in (71, 73, 75, 77, 85, 86): return 'snow'
    if code in (95, 96, 99): return 'storm'
    if rain >= 15: return 'heavy'
    if rain >= 1 or code in (51, 53, 55, 61, 63, 65, 80, 81, 82): return 'rain'
    if code in (45, 48): return 'fog'
    if code in (2, 3): return 'cloud'
    return 'sun'

def fetch(points):
    out = []
    for i in range(0, len(points), 50):
        part = points[i:i + 50]
        q = {'latitude': ','.join(f'{p[0]:.2f}' for p in part), 'longitude': ','.join(f'{p[1]:.2f}' for p in part),
             'daily': 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant',
             'timezone': 'auto', 'forecast_days': 4}
        with urllib.request.urlopen(urllib.request.Request('https://api.open-meteo.com/v1/forecast?' + urllib.parse.urlencode(q), headers={'User-Agent': 'windrova.com'}), timeout=60) as r:
            j = json.load(r)
        out += j if isinstance(j, list) else [j]
    return out

def day(data, i):
    res = []
    for (reg, name, la, lo), d in zip(CITIES, data):
        D = d['daily']; g = lambda k: (D.get(k) or [None] * 9)[i]
        rain = g('precipitation_sum') or 0; snow = g('snowfall_sum') or 0
        if g('temperature_2m_max') is None: continue
        res.append(dict(reg=reg, name=name, lat=la, lon=lo, tmax=g('temperature_2m_max'), tmin=g('temperature_2m_min'), rain=rain, snow=snow,
                        wind=g('wind_speed_10m_max') or 0, gust=g('wind_gusts_10m_max') or 0, dir=g('wind_direction_10m_dominant') or 0, k=kind(g('weather_code') or 0, rain, snow)))
    return res

def extremes(cs):
    ev = []
    for c in cs:
        if c['snow'] >= 8: ev.append((3, 'snow', f'{round(c["snow"])} cm of snow in {c["name"]}', c))
        if c['gust'] >= 85: ev.append((3, 'wind', f'gusts to {round(c["gust"])} km/h ({mph(c["gust"])} mph) in {c["name"]}', c))
        if c['rain'] >= 50 and c['snow'] < 8: ev.append((3, 'rain', f'{round(c["rain"])} mm of rain in {c["name"]}', c))
        if c['tmax'] >= 42: ev.append((2, 'heat', f'{round(c["tmax"])}°C ({F(c["tmax"])}°F) heat in {c["name"]}', c))
        if c['tmin'] <= -25: ev.append((2, 'cold', f'{round(c["tmin"])}°C ({F(c["tmin"])}°F) cold in {c["name"]}', c))
        if c['k'] == 'storm': ev.append((1, 'storm', f'thunderstorms in {c["name"]}', c))
    return sorted(ev, key=lambda e: -e[0])

def headline(cs, scope):
    ev = extremes(cs)
    if ev:
        seen, top = set(), []
        for e in ev:
            if e[3]['name'] in seen: continue
            seen.add(e[3]['name']); top.append(e[2])
            if len(top) == 2: break
        return top[0][0].upper() + top[0][1:] + (', ' + top[1] if len(top) > 1 else '')
    hot = max(cs, key=lambda c: c['tmax']); cold = min(cs, key=lambda c: c['tmin'])
    rainy = [c['name'] for c in cs if c['k'] in ('rain', 'heavy')]
    if rainy: return f'Rain in {", ".join(rainy[:3])}, {round(hot["tmax"])}°C in {hot["name"]}'
    return f'{round(hot["tmax"])}°C in {hot["name"]}, {round(cold["tmin"])}°C in {cold["name"]}'

def city_line(c):
    s = f'{c["name"]}: {PHR[c["k"]]}, {round(c["tmin"])} to {round(c["tmax"])}°C ({F(c["tmin"])}–{F(c["tmax"])}°F)'
    if c['rain'] >= 1: s += f', {round(c["rain"])} mm of rain'
    if c['snow'] >= 1: s += f', {round(c["snow"])} cm of snow'
    if c['gust'] >= 50: s += f', {dname(c["dir"])} wind gusting {round(c["gust"])} km/h'
    return s + '.'

def region_par(reg, cs):
    ks = sorted({c['k'] for c in cs}, key=RANK.index)
    s = f'<b>{reg}:</b> mostly {PHR[ks[0]]}' + (f' with some {PHR[ks[1]]}' if len(ks) > 1 else '') + f', from {round(min(c["tmin"] for c in cs))}°C to {round(max(c["tmax"] for c in cs))}°C. '
    ev = extremes(cs)
    if ev: s += 'Watch for ' + '; '.join(e[2] for e in ev[:2]) + '. '
    return s

def table(cs):
    rows = ''.join(f'<tr><td>{c["name"]}</td><td>{PHR[c["k"]]}</td><td>{round(c["tmin"])}° / <b>{round(c["tmax"])}°C</b><br><small>{F(c["tmin"])}° / {F(c["tmax"])}°F</small></td><td>{(str(round(c["rain"])) + " mm") if c["rain"] >= 1 else "–"}{(" · " + str(round(c["snow"])) + " cm snow") if c["snow"] >= 1 else ""}</td><td>{round(c["gust"])} km/h<br><small>{mph(c["gust"])} mph</small></td></tr>' for c in cs)
    return f'<table><tr><th>City</th><th>Weather</th><th>Low / High</th><th>Rain / snow</th><th>Gusts</th></tr>{rows}</table>'

CSS = open(os.path.join(os.path.dirname(__file__), 'greek_news.py'), encoding='utf-8').read().split('CSS = """')[1].split('"""')[0]
NOTE = ('<p class="note">Automatic forecast by Windrova from the main weather models (ECMWF, GFS, ICON and others via Open-Meteo), updated several times a day. '
        'For official warnings always follow your national weather service and civil protection.</p>')
def MAP(lat, lon, z, layer): return f'<iframe class="map" loading="lazy" title="Windrova live weather map" src="https://windrova.com/?embed=1#{lat:.2f},{lon:.2f},{z},{layer}"></iframe>'

def page(title, desc, url, body, pub, mod, typ='NewsArticle'):
    ld = {'@context': 'https://schema.org', '@type': typ, 'headline': title[:110], 'description': desc, 'inLanguage': 'en', 'url': url, 'image': ['https://windrova.com/og-image.png'],
          'datePublished': pub, 'dateModified': mod, 'author': {'@type': 'Organization', 'name': 'Windrova', 'url': 'https://windrova.com/'},
          'publisher': {'@type': 'Organization', 'name': 'Windrova', 'logo': {'@type': 'ImageObject', 'url': 'https://windrova.com/icon-192.png'}}}
    e = html.escape
    return f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} | Windrova</title>
<meta name="description" content="{e(desc)}"><link rel="canonical" href="{url}"><meta property="og:type" content="article"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="{url}"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/favicon.ico">
<link rel="alternate" type="application/rss+xml" title="Windrova weather news" href="{BASE}feed.xml"><script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><style>{CSS}</style></head><body>
<header><a href="/">🌬️ Windrova</a><a class="s" href="{BASE}">Weather news</a><a class="s" href="/el/kairos/">Ελληνικά</a></header><main>{body}</main><footer>© Windrova · Halewood Systems · <a href="{BASE}">All weather news</a> · <a href="/features/">Features</a></footer></body></html>'''

def article(slug, title, desc, body, arts, stamp):
    old = arts.get(slug)
    arts[slug] = dict(slug=slug, title=title, desc=desc[:300], body=body, published=old['published'] if old else stamp, modified=stamp)
    return slug

def main():
    try: data = fetch([(c[2], c[3]) for c in CITIES])
    except Exception as e:
        print('world_news: fetch failed, keeping archive:', e); data = None
    arts = {}
    try:
        for a in json.load(open(PREV, encoding='utf-8')): arts[a['slug']] = a
    except Exception: pass
    stamp = now.isoformat(timespec='minutes'); upd = []
    if data:
        t0 = now.date()
        for i, word in ((0, 'today'), (1, 'tomorrow')):
            d = t0 + dt.timedelta(days=i)
            cs = day(data, i)
            title = f'World weather {word}, {fdate(d)}: {headline(cs, "world")}'
            ev = extremes(cs)
            lead = (f'The biggest weather {word} around the world: ' + '; '.join(e[2] for e in ev[:4]) + '.') if ev else f'A quieter weather day {word} in most big cities.'
            hot = max(cs, key=lambda c: c['tmax']); cold = min(cs, key=lambda c: c['tmin'])
            lead += f' The hottest city is {hot["name"]} at {round(hot["tmax"])}°C ({F(hot["tmax"])}°F); the coldest is {cold["name"]} at {round(cold["tmin"])}°C ({F(cold["tmin"])}°F).'
            body = f'<h1>{html.escape(title)}</h1><p class="meta">Updated {now.strftime("%d %b %Y %H:%M")} UTC · Windrova</p><p class="lead">{html.escape(lead)}</p>'
            body += MAP(25, 10, 2, 'wind') + '<a class="cta" href="/">Open the live map →</a><h2>Region by region</h2>'
            for reg, key, _ in REGIONS:
                rc = [c for c in cs if c['reg'] == reg]
                if rc: body += f'<p>{region_par(reg, rc)}<a href="{BASE}{key}-weather-{d.isoformat()}/">{reg} details →</a></p>'
            body += '<h2>Biggest cities</h2>' + table(cs) + NOTE
            upd.append(article(f'world-weather-{word}-{d.isoformat()}', title, lead, body, arts, stamp))
        # regional articles for tomorrow (and today until noon UTC)
        for i in ((0, 1) if now.hour < 12 else (1,)):
            d = t0 + dt.timedelta(days=i); cs = day(data, i)
            for reg, key, pts in REGIONS:
                rc = [c for c in cs if c['reg'] == reg]
                if not rc: continue
                lat = sum(p[1] for p in pts) / len(pts); lon = sum(p[2] for p in pts) / len(pts)
                title = f'{reg} weather {fdate(d)}: {headline(rc, reg)}'
                lead = region_par(reg, rc).replace(f'<b>{reg}:</b> ', '')
                lead = f'{reg} on {fdate(d)}: ' + lead
                layer = 'nsnow' if any(c['k'] == 'snow' for c in rc) else ('rain' if any(c['k'] in ('rain', 'heavy', 'storm') for c in rc) else 'wind')
                body = (f'<h1>{html.escape(title)}</h1><p class="meta">Updated {now.strftime("%d %b %Y %H:%M")} UTC · Windrova</p><p class="lead">{html.escape(re.sub("<[^>]+>", "", lead))}</p>'
                        + MAP(lat, lon, 4, layer) + '<a class="cta" href="/">Open the live map →</a><h2>City by city</h2>' + ''.join(f'<p>{html.escape(city_line(c))}</p>' for c in rc)
                        + table(rc) + f'<p><a href="{BASE}world-weather-{"today" if i == 0 else "tomorrow"}-{d.isoformat()}/">World weather {fdate(d)} →</a></p>' + NOTE)
                upd.append(article(f'{key}-weather-{d.isoformat()}', title, re.sub('<[^>]+>', '', lead), body, arts, stamp))
        # stand-alone severe weather stories (next 3 days)
        cand = []
        for i in range(0, 3):
            cand += [(pr, i, typ, txt, c) for pr, typ, txt, c in extremes(day(data, i)) if pr >= 2]
        cand.sort(key=lambda x: (-x[0], x[1]))
        for pr, i, typ, txt, c in cand[:6]:
            d = t0 + dt.timedelta(days=i)
            if True:
                slug = f'severe-{typ}-{re.sub("[^a-z0-9]+", "-", c["name"].lower())}-{d.isoformat()}'
                short = {'snow': f'about {round(c["snow"])} cm of snow', 'wind': f'gusts to {round(c["gust"])} km/h ({mph(c["gust"])} mph)', 'rain': f'about {round(c["rain"])} mm of rain',
                         'heat': f'up to {round(c["tmax"])}°C ({F(c["tmax"])}°F)', 'cold': f'down to {round(c["tmin"])}°C ({F(c["tmin"])}°F)'}[typ]
                title = f'{c["name"]} {dict(snow="snow forecast", wind="wind forecast", rain="heavy rain forecast", heat="heat forecast", cold="cold forecast")[typ]} {fdate(d)}: {short}'
                body = (f'<h1>{html.escape(title)}</h1><p class="meta">Updated {now.strftime("%d %b %Y %H:%M")} UTC · Windrova</p><div class="alert">⚠️ {html.escape(txt[0].upper() + txt[1:])} expected on {fdate(d)}.</div>'
                        f'<p class="lead">{html.escape(city_line(c))}</p>' + MAP(c['lat'], c['lon'], 6, {'snow': 'nsnow', 'wind': 'gust', 'rain': 'rain', 'heat': 'temp', 'cold': 'temp'}[typ])
                        + '<a class="cta" href="/">Follow it on the live map →</a>' + NOTE)
                upd.append(article(slug, title, f'{city_line(c)} Live map and hour-by-hour forecast on Windrova.', body, arts, stamp))
    lst = sorted(arts.values(), key=lambda a: (a['published'], a['slug']), reverse=True)[:800]
    os.makedirs(OUT, exist_ok=True)
    for a in lst:
        d = os.path.join(OUT, a['slug']); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(page(a['title'], a['desc'], BASE + a['slug'] + '/', a['body'], a['published'], a['modified']))
    items = ''.join(f'<a href="{a["slug"]}/">{"⚠️ " if a["slug"].startswith("severe") else ""}{html.escape(a["title"])}<small>{a["modified"][:16].replace("T", " ")} UTC</small></a>' for a in lst[:100])
    idx = ('<h1>Weather news</h1><p class="lead">Today\'s and tomorrow\'s weather around the world, severe weather, snow, storms and heat. Written automatically from the latest models, several times a day.</p>'
           '<a class="cta" href="/">Live weather map →</a><div class="list">' + items + '</div>' + NOTE)
    open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(page('Weather news: world weather today and tomorrow', 'World weather today and tomorrow, severe weather, snow, storms and heat, with a live map. Free, from Windrova.', BASE, idx, stamp, stamp, 'CollectionPage'))
    json.dump(lst, open(os.path.join(OUT, 'articles.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump([{'t': a['title'], 'u': '/news/' + a['slug'] + '/'} for a in lst[:12]], open(os.path.join(OUT, 'latest.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    e = html.escape
    rss = ''.join(f'<item><title>{e(a["title"])}</title><link>{BASE}{a["slug"]}/</link><guid>{BASE}{a["slug"]}/</guid><description>{e(a["desc"])}</description><pubDate>{dt.datetime.fromisoformat(a["published"]).strftime("%a, %d %b %Y %H:%M:%S %z")}</pubDate></item>' for a in lst[:60])
    open(os.path.join(OUT, 'feed.xml'), 'w', encoding='utf-8').write(f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Windrova weather news</title><link>{BASE}</link><description>World weather today and tomorrow</description><language>en</language>{rss}</channel></rss>')
    recent = [a for a in lst if a['published'] >= (now - dt.timedelta(days=2)).isoformat()]
    nsp = os.path.join(SITE, 'sitemap-news.xml')
    s = open(nsp, encoding='utf-8').read() if os.path.exists(nsp) else '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9"></urlset>'
    s = re.sub(r'<url><loc>https://windrova\.com/news/.*?</url>', '', s)
    s = s.replace('</urlset>', ''.join(f'<url><loc>{BASE}{a["slug"]}/</loc><news:news><news:publication><news:name>Windrova</news:name><news:language>en</news:language></news:publication><news:publication_date>{a["published"]}</news:publication_date><news:title>{e(a["title"])}</news:title></news:news></url>' for a in recent[:900]) + '</urlset>')
    open(nsp, 'w', encoding='utf-8').write(s)
    sm = os.path.join(SITE, 'sitemap.xml'); s = open(sm, encoding='utf-8').read()
    s = re.sub(r'<url><loc>https://windrova\.com/news/[^<]*</loc>.*?</url>', '', s)
    open(sm, 'w', encoding='utf-8').write(s.replace('</urlset>', f'<url><loc>{BASE}</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>' + ''.join(f'<url><loc>{BASE}{a["slug"]}/</loc><lastmod>{a["modified"]}</lastmod></url>' for a in lst) + '</urlset>'))
    print(f'world_news: {len(lst)} articles, updated {len(upd)}')

if __name__ == '__main__':
    main()
