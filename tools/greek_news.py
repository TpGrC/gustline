# Ειδήσεις καιρού (Greek weather news) for windrova.com/el/kairos/
# Writes original, data-driven Greek weather articles from forecast numbers (no copied text, no paid AI).
# Run by forecast.yml before publishing. Keeps the archive by reading the last published copy from /tmp/lastsite.
import json, os, sys, math, datetime as dt, urllib.request, urllib.parse, html, re

SITE = os.path.join(os.path.dirname(__file__), '..', 'site')
OUT = os.path.join(SITE, 'el', 'kairos')
PREV = '/tmp/lastsite/el/kairos/articles.json'
BASE = 'https://windrova.com/el/kairos/'
TZ = dt.timezone(dt.timedelta(hours=2))  # Greece winter time; adjusted below for summer
now_utc = dt.datetime.now(dt.timezone.utc)

def athens_offset(t):
    # EU summer time: last Sunday of March 01:00 UTC to last Sunday of October 01:00 UTC
    y = t.year
    def last_sun(m):
        d = dt.datetime(y, m, 31 if m in (3, 10) else 30, 1, tzinfo=dt.timezone.utc)
        return d - dt.timedelta(days=(d.weekday() + 1) % 7)
    return 3 if last_sun(3) <= t < last_sun(10) else 2
OFF = athens_offset(now_utc)
TZ = dt.timezone(dt.timedelta(hours=OFF))
now = now_utc.astimezone(TZ)

REGIONS = [
 ('Αττική', [('Αθήνα', 37.98, 23.73)]),
 ('Μακεδονία', [('Θεσσαλονίκη', 40.64, 22.94), ('Κοζάνη', 40.30, 21.79), ('Καβάλα', 40.94, 24.41), ('Φλώρινα', 40.78, 21.41)]),
 ('Θράκη', [('Αλεξανδρούπολη', 40.85, 25.87)]),
 ('Θεσσαλία', [('Λάρισα', 39.64, 22.42), ('Βόλος', 39.36, 22.94)]),
 ('Ήπειρος', [('Ιωάννινα', 39.66, 20.85)]),
 ('Στερεά Ελλάδα', [('Λαμία', 38.90, 22.43)]),
 ('Πελοπόννησος', [('Πάτρα', 38.25, 21.73), ('Τρίπολη', 37.51, 22.37), ('Καλαμάτα', 37.04, 22.11), ('Ναύπλιο', 37.57, 22.80)]),
 ('Ιόνιο', [('Κέρκυρα', 39.62, 19.92), ('Ζάκυνθος', 37.78, 20.90)]),
 ('Κρήτη', [('Ηράκλειο', 35.34, 25.13), ('Χανιά', 35.51, 24.02)]),
 ('Νησιά Αιγαίου', [('Ρόδος', 36.43, 28.22), ('Νάξος', 37.10, 25.38), ('Μυτιλήνη', 39.11, 26.55), ('Σάμος', 37.75, 26.98)]),
]
SEAS = [('Θερμαϊκός', 40.30, 22.90), ('Βόρειο Αιγαίο', 39.90, 25.00), ('Κεντρικό Αιγαίο', 37.60, 25.20), ('Νότιο Αιγαίο', 36.20, 25.00),
        ('Καρπάθιο', 35.60, 27.50), ('Σαρωνικός', 37.70, 23.50), ('Κορινθιακός', 38.20, 22.60), ('Ιόνιο', 38.60, 20.20)]
SEA_IN = {'Θερμαϊκός': 'στον Θερμαϊκό', 'Βόρειο Αιγαίο': 'στο Βόρειο Αιγαίο', 'Κεντρικό Αιγαίο': 'στο Κεντρικό Αιγαίο', 'Νότιο Αιγαίο': 'στο Νότιο Αιγαίο',
          'Καρπάθιο': 'στο Καρπάθιο', 'Σαρωνικός': 'στον Σαρωνικό', 'Κορινθιακός': 'στον Κορινθιακό', 'Ιόνιο': 'στο Ιόνιο'}
CITIES = [(r, c, la, lo) for r, cs in REGIONS for c, la, lo in cs]

DAYS = ['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή']
MONTHS = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου']
DIRS = ['βόρειοι', 'βορειοανατολικοί', 'ανατολικοί', 'νοτιοανατολικοί', 'νότιοι', 'νοτιοδυτικοί', 'δυτικοί', 'βορειοδυτικοί']
DIRS_S = ['Β', 'ΒΑ', 'Α', 'ΝΑ', 'Ν', 'ΝΔ', 'Δ', 'ΒΔ']

def bft(kmh):
    b = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118]; i = 0
    while i < len(b) and kmh >= b[i]: i += 1
    return i
def dname(a): return DIRS[int(((a % 360) + 22.5) // 45) % 8]
def dshort(a): return DIRS_S[int(((a % 360) + 22.5) // 45) % 8]
def fdate(d): return f'{DAYS[d.weekday()]} {d.day} {MONTHS[d.month - 1]}'

def fetch(points):
    q = {'latitude': ','.join(f'{p[0]:.2f}' for p in points), 'longitude': ','.join(f'{p[1]:.2f}' for p in points),
         'daily': 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,snowfall_sum,wind_speed_10m_max,wind_gusts_10m_max,wind_direction_10m_dominant',
         'timezone': 'Europe/Athens', 'forecast_days': 5}
    url = 'https://api.open-meteo.com/v1/forecast?' + urllib.parse.urlencode(q)
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'windrova.com'}), timeout=60) as r:
        j = json.load(r)
    return j if isinstance(j, list) else [j]

def kind(code, rain, snow):
    if snow >= 1 or code in (71, 73, 75, 77, 85, 86): return 'snow'
    if code in (95, 96, 99): return 'storm'
    if rain >= 15: return 'heavy'
    if rain >= 1 or code in (51, 53, 55, 61, 63, 65, 80, 81, 82): return 'rain'
    if code in (45, 48): return 'fog'
    if code in (2, 3): return 'cloud'
    return 'sun'
PHR = {'snow': 'χιονοπτώσεις', 'storm': 'καταιγίδες', 'heavy': 'έντονες βροχές', 'rain': 'βροχές', 'fog': 'ομίχλη', 'cloud': 'συννεφιά', 'sun': 'λιακάδα'}
RANK = ['snow', 'storm', 'heavy', 'rain', 'fog', 'cloud', 'sun']

def day_data(data, i):
    cities = []
    for (reg, name, la, lo), d in zip(CITIES, data['cities']):
        D = d['daily']; g = lambda k: (D.get(k) or [None] * 9)[i]
        rain = g('precipitation_sum') or 0; snow = g('snowfall_sum') or 0
        cities.append(dict(reg=reg, name=name, lat=la, lon=lo, tmax=g('temperature_2m_max'), tmin=g('temperature_2m_min'), rain=rain, snow=snow,
                           prob=g('precipitation_probability_max'), wind=g('wind_speed_10m_max') or 0, gust=g('wind_gusts_10m_max') or 0,
                           dir=g('wind_direction_10m_dominant') or 0, k=kind(g('weather_code') or 0, rain, snow)))
    seas = []
    for (name, la, lo), d in zip(SEAS, data['seas']):
        D = d['daily']; w = D['wind_speed_10m_max'][i] or 0
        seas.append(dict(name=name, wind=w, b=bft(w), dir=D['wind_direction_10m_dominant'][i] or 0, gust=D['wind_gusts_10m_max'][i] or 0))
    return cities, seas

def headline(cities, seas):
    parts = []
    snow = [c for c in cities if c['k'] == 'snow']
    storm = [c for c in cities if c['k'] in ('storm', 'heavy')]
    rain = [c for c in cities if c['k'] == 'rain']
    maxb = max(s['b'] for s in seas)
    if snow: parts.append('Χιόνια (' + ', '.join(c['name'] for c in snow[:3]) + ')')
    if storm: parts.append(('Καταιγίδες' if any(c['k'] == 'storm' for c in storm) else 'Ισχυρές βροχές') + ' (' + ', '.join(c['name'] for c in storm[:3]) + ')')
    elif rain and len(parts) < 2: parts.append('Βροχές (' + ', '.join(c['name'] for c in rain[:3]) + ')' if len(rain) < len(cities) * .6 else 'Βροχές στις περισσότερες περιοχές')
    if maxb >= 6 and len(parts) < 2:
        top = max(seas, key=lambda s: s['b']); parts.append(f'{top["b"]} μποφόρ {SEA_IN[top["name"]]}')
    if not parts:
        sunny = sum(c['k'] in ('sun', 'cloud') for c in cities)
        parts.append('Καλός καιρός σχεδόν παντού' if sunny > len(cities) * .7 else 'Άστατος καιρός')
    t = [c['tmax'] for c in cities if c['tmax'] is not None]
    if t and len(parts) < 2: parts.append(f'θερμοκρασία έως {round(max(t))}°C')
    parts = parts[:2]
    if len(parts) > 1 and parts[1][:1].isalpha() and parts[1].split()[0] not in [c[1] for c in CITIES]: parts[1] = parts[1][0].lower() + parts[1][1:]
    return ', '.join(parts)

def region_text(reg, cs):
    ks = sorted({c['k'] for c in cs}, key=RANK.index)
    w = ' και '.join(PHR[k] for k in ks[:2])
    tmin = round(min(c['tmin'] for c in cs)); tmax = round(max(c['tmax'] for c in cs))
    wind = max(cs, key=lambda c: c['wind']); b = bft(wind['wind'])
    s = f'<b>{reg}:</b> {w[0].upper() + w[1:]}'
    rain = max(c['rain'] for c in cs)
    if ks[0] in ('rain', 'heavy', 'storm') and rain >= 1: s += f' με έως {round(rain)} χιλιοστά βροχής'
    snow = max(c['snow'] for c in cs)
    if snow >= 1: s += f' και έως {round(snow)} εκ. χιόνι'
    s += f'. Θερμοκρασία από {tmin} έως {tmax} βαθμούς.'
    if b >= 3: s += f' Άνεμοι {dname(wind["dir"])} {b} μποφόρ' + (f', με ριπές ως {round(wind["gust"])} χλμ/ώρα.' if wind['gust'] >= 50 else '.')
    return s

def lead(cities, seas, when):
    rainy = [c for c in cities if c['k'] in ('rain', 'heavy', 'storm', 'snow')]
    t = [c['tmax'] for c in cities]; tl = [c['tmin'] for c in cities]
    hot = max(cities, key=lambda c: c['tmax']); cold = min(cities, key=lambda c: c['tmin'])
    maxs = max(seas, key=lambda s: s['b'])
    if not rainy: s = f'Χωρίς βροχές {when} στη χώρα, με ' + ('λιακάδα στις περισσότερες περιοχές.' if sum(c['k'] == 'sun' for c in cities) > len(cities) / 2 else 'αραιές έως παροδικά αυξημένες νεφώσεις.')
    elif len(rainy) > len(cities) * .6: s = f'Βροχερός καιρός {when} στις περισσότερες περιοχές της χώρας.'
    else:
        regs = list(dict.fromkeys(c['reg'] for c in rainy))
        s = f'Βροχές {when} κυρίως στις περιοχές: ' + ', '.join(regs[:3]) + '. Αλλού ο καιρός θα είναι σχετικά καλός.'
    s += f' Η υψηλότερη θερμοκρασία θα φτάσει τους {round(hot["tmax"])} βαθμούς ({hot["name"]}) και η χαμηλότερη θα πέσει στους {round(cold["tmin"])} ({cold["name"]}).'
    s += f' Στα πελάγη οι άνεμοι θα πνέουν έως {maxs["b"]} μποφόρ' + (f', κυρίως {SEA_IN[maxs["name"]]}.' if maxs['b'] >= 5 else '.')
    return s

def alerts(cities, seas):
    a = []
    sb = [s for s in seas if s['b'] >= 8]
    if sb: a.append(('wind', f'Θυελλώδεις άνεμοι έως {max(s["b"] for s in sb)} μποφόρ (' + ', '.join(s['name'] for s in sb[:3]) + ')'))
    hr = [c for c in cities if c['rain'] >= 40]
    if hr: a.append(('rain', 'Ισχυρές βροχές, πάνω από 40 χιλιοστά (' + ', '.join(c['name'] for c in hr[:3]) + ')'))
    sn = [c for c in cities if c['snow'] >= 3]
    if sn: a.append(('snow', 'Χιόνια (' + ', '.join(c['name'] for c in sn[:3]) + ')'))
    ht = [c for c in cities if c['tmax'] >= 40]
    if ht: a.append(('heat', f'Καύσωνας με έως {round(max(c["tmax"] for c in ht))}°C (' + ', '.join(c['name'] for c in ht[:3]) + ')'))
    fr = [c for c in cities if c['tmin'] <= -6]
    if fr: a.append(('frost', f'Παγετός με έως {round(min(c["tmin"] for c in fr))}°C (' + ', '.join(c['name'] for c in fr[:3]) + ')'))
    return a

def table_cities(cities):
    rows = ''.join(f'<tr><td>{c["name"]}</td><td>{PHR[c["k"]]}</td><td>{round(c["tmin"])}° / <b>{round(c["tmax"])}°</b></td><td>{round(c["rain"]) if c["rain"] >= 1 else "–"}{" mm" if c["rain"] >= 1 else ""}</td><td>{dshort(c["dir"])} {bft(c["wind"])} Bft</td></tr>' for c in cities)
    return f'<table><tr><th>Πόλη</th><th>Καιρός</th><th>Ελάχ./Μέγ.</th><th>Βροχή</th><th>Άνεμος</th></tr>{rows}</table>'
def table_seas(seas):
    rows = ''.join(f'<tr><td>{s["name"]}</td><td>{dname(s["dir"])}</td><td><b>{s["b"]} μποφόρ</b></td><td>{round(s["gust"])} χλμ/ώρα</td></tr>' for s in seas)
    return f'<table><tr><th>Θάλασσα</th><th>Διεύθυνση</th><th>Ένταση</th><th>Ριπές</th></tr>{rows}</table>'

CSS = """:root{color-scheme:dark}body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d1117;color:#e9eef3;line-height:1.6}
a{color:#4da3ff}header{display:flex;align-items:center;gap:12px;padding:12px 18px;border-bottom:1px solid rgba(255,255,255,.08)}header a{color:#fff;text-decoration:none;font-weight:700}header .s{color:#93a0ad;font-weight:500}
main{max-width:820px;margin:0 auto;padding:18px 18px 40px}h1{font-size:28px;line-height:1.25;margin:8px 0}.meta{color:#93a0ad;font-size:13px}.lead{font-size:18px;color:#dfe7ef}
h2{font-size:20px;margin:26px 0 8px}table{width:100%;border-collapse:collapse;font-size:14px;margin:8px 0}th,td{padding:7px 6px;border-bottom:1px solid rgba(255,255,255,.07);text-align:left}th{color:#93a0ad;font-weight:600}
.alert{background:rgba(255,107,107,.12);border-left:4px solid #ff6b6b;padding:10px 12px;border-radius:8px;margin:12px 0}.map{width:100%;height:420px;border:0;border-radius:14px;margin:10px 0}
.cta{display:inline-block;background:linear-gradient(135deg,#4da3ff,#2f6df0);color:#fff;text-decoration:none;font-weight:700;padding:11px 16px;border-radius:12px;margin:8px 0}
.note{color:#7d8894;font-size:12.5px;margin-top:24px}.list a{display:block;padding:12px 0;border-bottom:1px solid rgba(255,255,255,.07);text-decoration:none;color:#e9eef3}.list small{color:#93a0ad;display:block}
footer{color:#7d8894;font-size:12px;text-align:center;padding:24px}"""

def page(title, desc, url, body, published, modified, kind='article'):
    ld = {'@context': 'https://schema.org', '@type': 'NewsArticle' if kind == 'article' else 'CollectionPage', 'headline': title[:110], 'description': desc,
          'inLanguage': 'el', 'url': url, 'image': ['https://windrova.com/og-image.png'], 'datePublished': published, 'dateModified': modified,
          'author': {'@type': 'Organization', 'name': 'Windrova', 'url': 'https://windrova.com/'}, 'publisher': {'@type': 'Organization', 'name': 'Windrova', 'logo': {'@type': 'ImageObject', 'url': 'https://windrova.com/icon-192.png'}}}
    e = html.escape
    return f'''<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{e(title)} | Windrova</title>
<meta name="description" content="{e(desc)}"><link rel="canonical" href="{url}"><meta property="og:type" content="article"><meta property="og:title" content="{e(title)}"><meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="{url}"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/favicon.ico">
<link rel="alternate" type="application/rss+xml" title="Windrova Καιρός" href="{BASE}feed.xml"><script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script><style>{CSS}</style></head><body>
<header><a href="/">🌬️ Windrova</a><a class="s" href="{BASE}">Ειδήσεις καιρού</a></header><main>{body}</main><footer>© Windrova · Halewood Systems · <a href="{BASE}">Όλα τα άρθρα</a> · <a href="/el/features/">Δυνατότητες</a></footer></body></html>'''

NOTE = ('<p class="note">Αυτόματη πρόγνωση της Windrova με βάση τα μοντέλα καιρού (ECMWF, GFS, ICON κ.ά. μέσω Open-Meteo). Ενημερώνεται αρκετές φορές την ημέρα. '
        'Για επίσημες προειδοποιήσεις και έκτακτα δελτία συμβουλευτείτε την <a href="https://www.emy.gr/" rel="nofollow">ΕΜΥ</a> και την Πολιτική Προστασία (112).</p>')
MAP = '<iframe class="map" loading="lazy" title="Χάρτης ανέμων Windrova" src="https://windrova.com/?embed=1#38.300,24.000,6,{layer}"></iframe>'

def build_day(data, i, slug, title_prefix, when_word):
    d = dt.date.fromisoformat(data['cities'][0]['daily']['time'][i])
    cities, seas = day_data(data, i)
    h = headline(cities, seas)
    title = f'{title_prefix} {fdate(d)}: {h}'
    desc = lead(cities, seas, when_word)[:300]
    al = alerts(cities, seas)
    layer = 'rain' if any(c['k'] in ('rain', 'heavy', 'storm') for c in cities) else ('nsnow' if any(c['k'] == 'snow' for c in cities) else 'wind')
    body = f'<h1>{html.escape(title)}</h1><p class="meta">Ενημέρωση: {now.strftime("%d/%m/%Y %H:%M")} · Windrova</p>'
    if al: body += ''.join(f'<div class="alert">⚠️ {html.escape(t)}</div>' for _, t in al)
    body += f'<p class="lead">{html.escape(lead(cities, seas, when_word))}</p>'
    body += MAP.format(layer=layer) + '<a class="cta" href="/#38.300,24.000,6,wind">Άνοιξε τον ζωντανό χάρτη →</a>'
    body += '<h2>Ο καιρός ανά περιοχή</h2>' + ''.join(f'<p>{region_text(reg, [c for c in cities if c["reg"] == reg])}</p>' for reg, _ in REGIONS)
    body += '<h2>Θερμοκρασίες στις πόλεις</h2>' + table_cities(cities)
    body += '<h2>Άνεμοι στα πελάγη (μποφόρ)</h2>' + table_seas(seas)
    body += '<p>Για την πρόγνωση ώρα-ώρα σε οποιοδήποτε σημείο, πατήστε πάνω στον <a href="/">χάρτη του Windrova</a>: θα δείτε σύνοψη της μέρας, βροχή, ριπές και πόσο συμφωνούν τα μοντέλα.</p>' + NOTE
    return dict(slug=slug, title=title, desc=desc, date=d.isoformat(), body=body, alerts=[t for _, t in al])

def main():
    try:
        data = {'cities': fetch([(c[2], c[3]) for c in CITIES]), 'seas': fetch([(s[1], s[2]) for s in SEAS])}
    except Exception as e:
        print('greek_news: forecast fetch failed, keeping the archive:', e); data = None
    arts = {}
    try:
        for a in json.load(open(PREV, encoding='utf-8')): arts[a['slug']] = a
    except Exception: pass
    stamp = now.isoformat(timespec='minutes')
    new = []
    if data:
        days = data['cities'][0]['daily']['time']
        today = now.date().isoformat()
        i0 = days.index(today) if today in days else 0
        jobs = [(i0, f'kairos-simera-{days[i0]}', 'Καιρός σήμερα', 'σήμερα'), (i0 + 1, f'kairos-avrio-{days[i0 + 1]}', 'Καιρός αύριο', 'αύριο')]
        wd = now.weekday()
        if wd in (2, 3, 4):  # Wed-Fri: weekend outlook (Saturday)
            sat = i0 + (5 - wd)
            if sat < len(days): jobs.append((sat, f'kairos-savvatokyriako-{days[sat]}', 'Καιρός Σαββατοκύριακο', 'το Σάββατο'))
        for i, slug, pre, when in jobs:
            if i >= len(days): continue
            a = build_day(data, i, slug, pre, when)
            old = arts.get(slug)
            a['published'] = old['published'] if old else stamp
            a['modified'] = stamp
            arts[slug] = a; new.append(slug)
        # stand-alone alert article when something big is coming in the next 3 days
        for i in range(i0, min(i0 + 3, len(days))):
            cities, seas = day_data(data, i)
            for typ, txt in alerts(cities, seas):
                d = dt.date.fromisoformat(days[i]); slug = f'ektakto-{typ}-{days[i]}'
                title = f'Έκτακτο καιρού {fdate(d)}: {txt}'
                body = (f'<h1>{html.escape(title)}</h1><p class="meta">Ενημέρωση: {now.strftime("%d/%m/%Y %H:%M")} · Windrova</p><div class="alert">⚠️ {html.escape(txt)}</div>'
                        f'<p class="lead">{html.escape(lead(cities, seas, ("το " if d.weekday() == 5 else "την ") + DAYS[d.weekday()]))}</p>'
                        + MAP.format(layer={'wind': 'gust', 'rain': 'rain', 'snow': 'nsnow', 'heat': 'temp', 'frost': 'temp'}[typ]) +
                        '<a class="cta" href="/">Δες την εξέλιξη στον ζωντανό χάρτη →</a><h2>Ανά περιοχή</h2>' +
                        ''.join(f'<p>{region_text(reg, [c for c in cities if c["reg"] == reg])}</p>' for reg, _ in REGIONS) +
                        '<h2>Άνεμοι στα πελάγη</h2>' + table_seas(seas) + NOTE)
                old = arts.get(slug)
                arts[slug] = dict(slug=slug, title=title, desc=txt + '. Πρόγνωση ανά περιοχή και ζωντανός χάρτης.', date=days[i], body=body, alerts=[txt],
                                  published=old['published'] if old else stamp, modified=stamp)
                new.append(slug)
    lst = sorted(arts.values(), key=lambda a: (a['published'], a['slug']), reverse=True)[:500]
    os.makedirs(OUT, exist_ok=True)
    for a in lst:
        d = os.path.join(OUT, a['slug']); os.makedirs(d, exist_ok=True)
        open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write(page(a['title'], a['desc'], BASE + a['slug'] + '/', a['body'], a['published'], a['modified']))
    items = ''.join(f'<a href="{a["slug"]}/">{"⚠️ " if a["slug"].startswith("ektakto") else ""}{html.escape(a["title"])}<small>{a["modified"][:16].replace("T", " ")}</small></a>' for a in lst[:80])
    idx = ('<h1>Ειδήσεις καιρού</h1><p class="lead">Ο καιρός σήμερα και αύριο σε όλη την Ελλάδα, μποφόρ στα πελάγη, έκτακτα φαινόμενα. Ενημερώνεται αυτόματα πολλές φορές την ημέρα με τα τελευταία μοντέλα.</p>'
           '<a class="cta" href="/">Ζωντανός χάρτης καιρού →</a><div class="list">' + items + '</div>' + NOTE)
    open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8').write(page('Καιρός: ειδήσεις και πρόγνωση για όλη την Ελλάδα', 'Ο καιρός σήμερα και αύριο σε όλη την Ελλάδα, μποφόρ, έκτακτα φαινόμενα και ζωντανός χάρτης. Δωρεάν, από τη Windrova.', BASE, idx, stamp, stamp, 'index'))
    json.dump(lst, open(os.path.join(OUT, 'articles.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    json.dump([{'t': a['title'], 'u': '/el/kairos/' + a['slug'] + '/'} for a in lst[:12]], open(os.path.join(OUT, 'latest.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    e = html.escape
    rss = ''.join(f'<item><title>{e(a["title"])}</title><link>{BASE}{a["slug"]}/</link><guid>{BASE}{a["slug"]}/</guid><description>{e(a["desc"])}</description><pubDate>{dt.datetime.fromisoformat(a["published"]).strftime("%a, %d %b %Y %H:%M:%S %z")}</pubDate></item>' for a in lst[:50])
    open(os.path.join(OUT, 'feed.xml'), 'w', encoding='utf-8').write(f'<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Windrova · Ειδήσεις καιρού</title><link>{BASE}</link><description>Καιρός σήμερα και αύριο για όλη την Ελλάδα</description><language>el</language>{rss}</channel></rss>')
    # news sitemap (articles from the last 2 days) + regular sitemap entry for all
    recent = [a for a in lst if a['published'] >= (now - dt.timedelta(days=2)).isoformat()]
    ns = ''.join(f'<url><loc>{BASE}{a["slug"]}/</loc><news:news><news:publication><news:name>Windrova</news:name><news:language>el</news:language></news:publication><news:publication_date>{a["published"]}</news:publication_date><news:title>{e(a["title"])}</news:title></news:news><lastmod>{a["modified"]}</lastmod></url>' for a in recent)
    open(os.path.join(SITE, 'sitemap-news.xml'), 'w', encoding='utf-8').write(f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">{ns}</urlset>')
    sm = os.path.join(SITE, 'sitemap.xml'); s = open(sm, encoding='utf-8').read()
    s = re.sub(r'<url><loc>https://windrova\.com/el/kairos/[^<]*</loc>.*?</url>', '', s)
    add = f'<url><loc>{BASE}</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>' + ''.join(f'<url><loc>{BASE}{a["slug"]}/</loc><lastmod>{a["modified"]}</lastmod></url>' for a in lst)
    open(sm, 'w', encoding='utf-8').write(s.replace('</urlset>', add + '</urlset>'))
    print(f'greek_news: {len(lst)} articles, updated {len(new)}: {new[:6]}')

if __name__ == '__main__':
    main()
