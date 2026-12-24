"""Writes a real, fresh 7-day forecast (from the GFS grids just built) into every city page, so search engines
see unique, up-to-date content: today's numbers in the meta description, a server-rendered "now" line and
7-day cards, a plain-English summary and FAQ structured data. Run from the repo root after the GFS build:
    python tools/city_forecast.py
"""
import json, os, re, io, datetime as dt
from zoneinfo import ZoneInfo
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = os.path.join(ROOT, 'site')
meta = json.load(open(os.path.join(SITE, 'data', 'latest.json')))
base = os.path.join(SITE, meta['path'])
R = meta['ranges']
rt = dt.datetime.fromtimestamp(meta['runTime'], dt.timezone.utc)
steps = [s for s in meta['steps'] if s <= 168]


def grid(var, s):
    q = np.asarray(Image.open(os.path.join(base, f'{var}_{s:03d}.png')).convert('L'), dtype=np.float32)
    if var == 'r': return (q / 255 * 8) ** 2
    lo, hi = R[var]; return lo + q / 255 * (hi - lo)


cities = json.load(open(os.path.join(ROOT, 'tools', 'top5000.json')))
import unicodedata
slug_re = re.compile(r'[^a-z0-9]+')
def slugify(x):
    x = ''.join(ch for ch in unicodedata.normalize('NFD', x) if not ('\u0300' <= ch <= '\u036f'))
    return slug_re.sub('-', x.lower()).strip('-') or 'place'
used, SLUGS = set(), []
for i, c in enumerate(cities):  # same rule as tools/build_city_pages.js
    s = slugify(c[3] or c[2]) + '-' + c[4].lower()
    if s in used: s += '-' + str(i)
    used.add(s); SLUGS.append(s)

ii = np.array([int(round((c[1] % 360) * 2)) % 720 for c in cities])
jj = np.array([min(360, max(0, int(round((90 - c[0]) * 2)))) for c in cities])
T, W, G, P = [], [], [], []
for s in steps:
    t = grid('t', s); u = grid('u', s); v = grid('v', s); r = grid('r', s)
    T.append(t[jj, ii]); W.append(np.hypot(u[jj, ii], v[jj, ii]) * 3.6); P.append(r[jj, ii] * 3)
    G.append((grid('g', s)[jj, ii] * 3.6) if os.path.exists(os.path.join(base, f'g_{s:03d}.png')) else W[-1])
T, W, G, P = map(np.array, (T, W, G, P))  # [step, city]
U0, V0 = grid('u', steps[0])[jj, ii], grid('v', steps[0])[jj, ii]
times = [rt + dt.timedelta(hours=s) for s in steps]
now = dt.datetime.now(dt.timezone.utc)
k0 = min(range(len(times)), key=lambda k: abs((times[k] - now).total_seconds()))
DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']


def icon(p, tmax):
    if p >= 8: return '🌧️'
    if p >= 1: return '🌦️'
    if tmax <= 0: return '❄️'
    return '☀️' if p < 0.2 else '⛅'


def wind_word(kmh):
    return 'calm' if kmh < 6 else 'light' if kmh < 20 else 'moderate' if kmh < 39 else 'strong' if kmh < 62 else 'gale-force'


n = 0
for ci, c in enumerate(cities):
    path = os.path.join(SITE, 'weather', SLUGS[ci], 'index.html')
    if not os.path.exists(path): continue
    try: tz = ZoneInfo(c[6])
    except Exception: tz = dt.timezone.utc
    days = {}
    for k, tm in enumerate(times):
        d = tm.astimezone(tz).date()
        o = days.setdefault(d, {'T': [], 'W': [], 'G': [], 'P': 0.0})
        o['T'].append(float(T[k, ci])); o['W'].append(float(W[k, ci])); o['G'].append(float(G[k, ci])); o['P'] += float(P[k, ci])
    dl = [(d, o) for d, o in sorted(days.items()) if len(o['T']) >= 3][:7]
    if not dl: continue
    name = c[2]
    tn = round(float(T[k0, ci])); wn = round(float(W[k0, ci]))
    ang = (np.degrees(np.arctan2(-U0[ci], -V0[ci])) + 360) % 360; dr = DIRS[int((ang + 22.5) // 45) % 8]
    cards = ''.join(f'<div class="d"><div>{d.strftime("%a %d")}</div><div class="ic">{icon(o["P"], max(o["T"]))}</div><b>{round(max(o["T"]))}°</b> <span class="mn">{round(min(o["T"]))}°</span><div class="r">{(f"{o["P"]:.1f} mm") if o["P"] >= 0.1 else "&nbsp;"}</div></div>' for d, o in dl)
    hi = [max(o['T']) for _, o in dl]; lo = [min(o['T']) for _, o in dl]
    wet = [d.strftime('%A') for d, o in dl if o['P'] >= 2]
    gmax_d, gmax_o = max(dl, key=lambda x: max(x[1]['G']))
    gmax = round(max(gmax_o['G']))
    rain_txt = (f"Rain is expected on {', '.join(wet[:3])}{' and more days' if len(wet) > 3 else ''}." if wet else 'Mostly dry weather is expected all week.')
    summary = (f"{name} weather this week: highs between {round(min(hi))}°C and {round(max(hi))}°C and lows between {round(min(lo))}°C and {round(max(lo))}°C. "
               f"{rain_txt} The strongest gusts, about {gmax} km/h, are forecast on {gmax_d.strftime('%A')}.")
    today = dl[0][1]
    t_txt = f"Today in {name}: {round(max(today['T']))}°C / {round(min(today['T']))}°C, {wind_word(max(today['W']))} wind" + (f", {today['P']:.0f} mm of rain" if today['P'] >= 1 else ', dry')
    tomorrow = dl[1] if len(dl) > 1 else dl[0]
    faq = {'@context': 'https://schema.org', '@type': 'FAQPage', 'mainEntity': [
        {'@type': 'Question', 'name': f'Will it rain in {name} tomorrow?', 'acceptedAnswer': {'@type': 'Answer', 'text': (f"Yes, about {tomorrow[1]['P']:.0f} mm of rain is forecast in {name} on {tomorrow[0].strftime('%A')}." if tomorrow[1]['P'] >= 1 else f"Little or no rain is forecast in {name} on {tomorrow[0].strftime('%A')}.")}},
        {'@type': 'Question', 'name': f'How windy is it in {name} this week?', 'acceptedAnswer': {'@type': 'Answer', 'text': f"The strongest gusts in {name} this week are about {gmax} km/h, on {gmax_d.strftime('%A')}."}},
        {'@type': 'Question', 'name': f'What is the temperature in {name} this week?', 'acceptedAnswer': {'@type': 'Answer', 'text': f"Highs between {round(min(hi))}°C and {round(max(hi))}°C, lows between {round(min(lo))}°C and {round(max(lo))}°C."}}]}
    block = (f'<!--fc--><div class="now" id="now">Now: <b>{tn}°C</b>, wind {wn} km/h from the {dr} · model run {rt:%d %b %H:%M} UTC</div>'
             f'<div class="grid" id="days">{cards}</div><p class="sum">{summary}</p>'
             f'<script type="application/ld+json">{json.dumps(faq, ensure_ascii=False)}</script><!--/fc-->')
    h = open(path, encoding='utf-8').read()
    if '<!--fc-->' in h: h = re.sub(r'<!--fc-->.*?<!--/fc-->', lambda m: block, h, flags=re.S)
    else: h = h.replace('<div class="now" id="now">Loading the forecast…</div><div class="grid" id="days"></div>', block, 1)
    rain_short = (f"rain on {', '.join(w[:3] for w in wet[:3])}" if wet else 'mostly dry')
    desc = f"{t_txt}. This week: highs {round(min(hi))}–{round(max(hi))}°C, {rain_short}, gusts up to {gmax} km/h. Live wind map and 10-day forecast on Windrova."
    h = re.sub(r'<meta name="description" content="[^"]*">', lambda m: f'<meta name="description" content="{desc.replace(chr(34), "")}">', h, count=1)
    h = re.sub(r'<meta property="og:description" content="[^"]*">', lambda m: f'<meta property="og:description" content="{desc.replace(chr(34), "")}">', h, count=1)
    open(path, 'w', encoding='utf-8').write(h); n += 1

# tell crawlers the pages changed today
sm = os.path.join(SITE, 'sitemap.xml')
if os.path.exists(sm):
    s = open(sm, encoding='utf-8').read(); day = now.strftime('%Y-%m-%d')
    s = re.sub(r'<lastmod>[^<]*</lastmod>', '', s)
    s = re.sub(r'(<loc>https://windrova.com/weather/[^<]+</loc>)', rf'\1<lastmod>{day}</lastmod>', s)
    open(sm, 'w', encoding='utf-8').write(s)
print('city pages updated:', n)
