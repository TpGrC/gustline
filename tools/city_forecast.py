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
SPOTS = json.load(open(os.path.join(ROOT, 'tools', 'spots.json')))  # [name, cc, lat, lon, sport]
nC = len(cities)
ii = np.concatenate([ii, np.array([int(round((c[3] % 360) * 2)) % 720 for c in SPOTS], dtype=int)])
jj = np.concatenate([jj, np.array([min(360, max(0, int(round((90 - c[2]) * 2)))) for c in SPOTS], dtype=int)])
T, W, G, P, UU, VV = [], [], [], [], [], []
for s in steps:
    t = grid('t', s); u = grid('u', s); v = grid('v', s); r = grid('r', s)
    T.append(t[jj, ii]); W.append(np.hypot(u[jj, ii], v[jj, ii]) * 3.6); P.append(r[jj, ii] * 3)
    UU.append(u[jj, ii]); VV.append(v[jj, ii])
    G.append((grid('g', s)[jj, ii] * 3.6) if os.path.exists(os.path.join(base, f'g_{s:03d}.png')) else W[-1])
T, W, G, P, UU, VV = map(np.array, (T, W, G, P, UU, VV))  # [step, place] (cities first, then spots)
U0, V0 = grid('u', steps[0])[jj, ii], grid('v', steps[0])[jj, ii]
times = [rt + dt.timedelta(hours=s) for s in steps]

# ---- sea state: nearest GFS-Wave sea cell (stored 0 = land) within reach of each place, wave height per step ----
NP_ = nC + len(SPOTS)
LAT = np.array([c[0] for c in cities] + [c[2] for c in SPOTS], dtype=float)
LON = np.array([c[1] for c in cities] + [c[3] for c in SPOTS], dtype=float)
WV = np.full((len(steps), NP_), np.nan)
if os.path.exists(os.path.join(base, f'w_{steps[0]:03d}.png')):
    q0 = np.asarray(Image.open(os.path.join(base, f'w_{steps[0]:03d}.png')).convert('L'))
    wi = np.full(NP_, -1); wj = np.full(NP_, -1)
    for pi in range(NP_):
        lim = 30.0 if pi < nC else 60.0  # km: cities must be on the coast, spots may sit in a bay
        best = None
        for dj in range(-2, 3):
            for di in range(-2, 3):
                j = jj[pi] + dj; i = (ii[pi] + di) % 720
                if not (0 <= j <= 360) or q0[j, i] == 0: continue
                la, lo = 90 - j * 0.5, i * 0.5
                d = 6371 * np.hypot(np.radians(la - LAT[pi]), np.radians(((lo - LON[pi] + 180) % 360) - 180) * np.cos(np.radians(LAT[pi])))
                if d <= lim and (best is None or d < best[0]): best = (d, j, i)
        if best: wj[pi], wi[pi] = best[1], best[2]
    sea = wi >= 0
    for k, s in enumerate(steps):
        fp = os.path.join(base, f'w_{s:03d}.png')
        if not os.path.exists(fp) or not sea.any(): continue
        g = grid('w', s); WV[k, sea] = np.maximum(g[wj[sea], wi[sea]], 0)

# ---- nearby places for internal links: spots (/spots/), beaches/ports/mountains/villages (/place/), cities (/weather/) ----
def place_list():
    out, usedp = [], set()
    try: rows = json.load(open(os.path.join(ROOT, 'tools', 'places.json')))
    except Exception: return out
    for i, (la, lo, name, ascii_, kind, cc, *_r) in enumerate(rows):  # same slug rule as tools/build_place_pages.js
        s = slugify(ascii_)
        if ('port' if kind == 'port' else kind) not in s: s += '-' + kind
        s += '-' + cc.lower()
        if s in usedp: s += '-' + str(i)
        usedp.add(s)
        if os.path.isdir(os.path.join(SITE, 'place', s)): out.append((la, lo, ascii_, f'/place/{s}/', kind))
    return out
KIND_ICON = {'beach': '🏖️', 'port': '⚓', 'marina': '⛵', 'mountain': '⛰️', 'village': '🏡', 'spot': '🏄', 'city': '🏙️'}
NEAR = place_list() + [(sp[2], sp[3], sp[0], f"/spots/{slugify(sp[0])}-{sp[1].lower()}/", 'spot') for sp in SPOTS]
NLAT = np.array([x[0] for x in NEAR], dtype=float); NLON = np.array([x[1] for x in NEAR], dtype=float)
CLAT = LAT[:nC]; CLON = LON[:nC]


def km(la, lo, LA, LO):
    return 6371 * np.hypot(np.radians(LA - la), np.radians(((LO - lo + 180) % 360) - 180) * np.cos(np.radians(la)))


def near_links(la, lo, LA, LO, items, n=5, lim=80.0, skip=None):
    if not len(items): return []
    d = km(la, lo, LA, LO); o = np.argsort(d)
    return [items[k] for k in o[:n + 1] if d[k] <= lim and items[k][3] != skip][:n]


def links_html(lst):
    return ''.join(f'<a href="{u}">{KIND_ICON.get(kd, "")} {esc(nm)}</a>' for _la, _lo, nm, u, kd in lst)


def upsert(h, tag, block, before='</main>'):
    if f'<!--{tag}-->' in h: return re.sub(rf'<!--{tag}-->.*?<!--/{tag}-->', lambda m: block, h, flags=re.S)
    return h.replace(before, block + before, 1) if before in h else h
now = dt.datetime.now(dt.timezone.utc)
k0 = min(range(len(times)), key=lambda k: abs((times[k] - now).total_seconds()))
DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']


def icon(p, tmax):
    if p >= 8: return '🌧️'
    if p >= 1: return '🌦️'
    if tmax <= 0: return '❄️'
    return '☀️' if p < 0.2 else '⛅'


def dir8(u, v):
    return int(((np.degrees(np.arctan2(-u, -v)) + 360) % 360 + 22.5) // 45) % 8


def esc(x):
    return str(x).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')


def pick_title(cands, limit=62):
    for c in cands:
        if len(c) <= limit: return c
    return None


def set_titles(h, title):
    t = esc(title)
    h = re.sub(r'<title>[^<]*</title>', lambda m: f'<title>{t}</title>', h, count=1)
    h = re.sub(r'<meta property="og:title" content="[^"]*">', lambda m: f'<meta property="og:title" content="{t}">', h, count=1)
    return h


def day_verdict(dl):
    """One plain sentence from the numbers, e.g. 'Dry and breezy today, rain on Friday.'"""
    t0 = dl[0][1]; p0 = t0['P']; wmax = max(t0['W']); cold = max(t0['T']) <= 0.5
    a = ('Snowy' if cold else 'Rainy') if p0 >= 5 else ('Wintry showers' if cold else 'Showery') if p0 >= 1 else 'Mostly dry' if p0 >= 0.2 else 'Dry'
    b = 'calm' if wmax < 6 else None if wmax < 20 else 'breezy' if wmax < 39 else 'windy' if wmax < 62 else 'stormy'
    first = f"{a} and {b} today" if b else f"{a} with light winds today"
    later = [d for d, o in dl[1:] if o['P'] >= 2]
    if later: nxt = (f", more rain on {later[0].strftime('%A')}" if p0 >= 1 else f", rain on {later[0].strftime('%A')}")
    else: nxt = ', dry for the rest of the week' if p0 >= 1 else ', dry all week'
    return first + nxt + '.'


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
    # 2-3 sentences that only this page has, straight from the numbers
    wd_d, wd_o = max(dl, key=lambda x: max(x[1]['T'])); cd_d, cd_o = min(dl, key=lambda x: min(x[1]['T']))
    ex = [f"The warmest day is {wd_d.strftime('%A')} at {round(max(wd_o['T']))}°C; the coldest night is {cd_d.strftime('%A')}'s, down to {round(min(cd_o['T']))}°C."]
    kk = [k for k, tm in enumerate(times) if tm.astimezone(tz).date() in {d for d, _ in dl}]
    if kk:
        kx = max(kk, key=lambda k: W[k, ci]); wx = round(float(W[kx, ci]))
        if wx < 12: ex.append(f"Winds stay light all week, never above about {max(wx, 1)} km/h.")
        else:
            gx = round(float(G[kx, ci]))
            ex.append(f"The windiest time is {times[kx].astimezone(tz).strftime('%A around %H:00')} local time, about {wx} km/h from the {DIRS[dir8(UU[kx, ci], VV[kx, ci])]}" + (f" with gusts near {gx} km/h." if gx >= wx + 5 else '.'))
    tot = sum(o['P'] for _, o in dl); nwet = sum(1 for _, o in dl if o['P'] >= 1)
    ex.append(f"Total rain over the next {len(dl)} days: about {tot:.0f} mm, on {nwet} day{'s' if nwet != 1 else ''}." if tot >= 1 else f"No rain worth mentioning over the next {len(dl)} days (under 1 mm in total).")
    wv = WV[:, ci]
    if kk and not np.all(np.isnan(wv[kk])):
        kw_ = max(kk, key=lambda k: -1 if np.isnan(wv[k]) else wv[k]); hx = float(wv[kw_])
        ex.append(f"At sea off {name}: calm, waves stay under 0.5 m." if hx < 0.5 else f"At sea off {name}: waves up to {hx:.1f} m, highest on {times[kw_].astimezone(tz).strftime('%A')}.")
    summary += '</p><p class="sum">' + ' '.join(ex)
    block = (f'<!--fc--><div class="now" id="now">Now: <b>{tn}°C</b>, wind {wn} km/h from the {dr} · model run {rt:%d %b %H:%M} UTC</div>'
             f'<div class="grid" id="days">{cards}</div><p class="sum">{summary}</p>'
             f'<script type="application/ld+json">{json.dumps(faq, ensure_ascii=False)}</script><!--/fc-->')
    h = open(path, encoding='utf-8').read()
    if '<!--fc-->' in h: h = re.sub(r'<!--fc-->.*?<!--/fc-->', lambda m: block, h, flags=re.S)
    else: h = h.replace('<div class="now" id="now">Loading the forecast…</div><div class="grid" id="days"></div>', block, 1)
    tmax0 = round(max(today['T'])); kd = [k for k, tm in enumerate(times) if tm.astimezone(tz).date() == dl[0][0]]
    kw = max(kd, key=lambda k: W[k, ci]) if kd else k0
    w0 = round(float(W[kw, ci])); d0 = DIRS[dir8(UU[kw, ci], VV[kw, ci])]
    title = pick_title([f"{name} weather today: {tmax0}°C, wind {w0} km/h {d0} | Windrova",
                        f"{name} weather today: {tmax0}°C, wind {w0} km/h {d0}",
                        f"{name} weather today: {tmax0}°C, wind {w0} km/h",
                        f"{name} weather today: {tmax0}°C | Windrova",
                        f"{name} weather today: {tmax0}°C"])
    if title: h = set_titles(h, title)
    rain_short = (f"rain on {', '.join(w[:3] for w in wet[:3])}" if wet else 'mostly dry')
    desc = f"{day_verdict(dl)} {t_txt}. This week: highs {round(min(hi))}–{round(max(hi))}°C, {rain_short}, gusts up to {gmax} km/h. Live wind map and 10-day forecast on Windrova."
    h = re.sub(r'<meta name="description" content="[^"]*">', lambda m: f'<meta name="description" content="{desc.replace(chr(34), "")}">', h, count=1)
    h = re.sub(r'<meta property="og:description" content="[^"]*">', lambda m: f'<meta property="og:description" content="{desc.replace(chr(34), "")}">', h, count=1)
    nl = [x for x in near_links(c[0], c[1], NLAT, NLON, NEAR, n=8) if x[2].lower() != str(name).lower()][:5]
    if nl: h = upsert(h, 'np', f'<!--np--><h2>Places near {esc(name)}</h2><div class="near">{links_html(nl)}</div><!--/np-->')
    open(path, 'w', encoding='utf-8').write(h); n += 1

# ---- spot pages (en + es/pt/fr/de): today's wind in the title, a plain verdict first in the description ----
SL = {
    'en': dict(dirs=DIRS, kn='kn', days=['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
               lv=['Calm', 'Light wind', 'Moderate wind', 'Strong wind', 'Gale-force wind'], today='today',
               rain_today='rain today', rain_on=lambda d: f'rain on {d}', dry='dry all week',
               t=[lambda n, w, d, g: f"{n} wind today: {w} kn {d}, gusts {g} | Windrova", lambda n, w, d, g: f"{n} wind today: {w} kn {d}, gusts {g}",
                  lambda n, w, d, g: f"{n} wind today: {w} kn {d} | Windrova", lambda n, w, d, g: f"{n} wind today: {w} kn {d}"]),
    'es': dict(dirs=['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'], kn='nudos', days=['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
               lv=['Calma', 'Viento flojo', 'Viento moderado', 'Viento fuerte', 'Temporal'], today='hoy',
               rain_today='lluvia hoy', rain_on=lambda d: f'lluvia el {d}', dry='sin lluvia toda la semana',
               t=[lambda n, w, d, g: f"Viento en {n} hoy: {w} nudos {d}, rachas {g} | Windrova", lambda n, w, d, g: f"Viento en {n} hoy: {w} nudos {d}, rachas {g}",
                  lambda n, w, d, g: f"Viento en {n} hoy: {w} nudos {d} | Windrova", lambda n, w, d, g: f"Viento en {n} hoy: {w} nudos {d}"]),
    'pt': dict(dirs=['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'], kn='nós', days=['segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado', 'domingo'],
               lv=['Calmo', 'Vento fraco', 'Vento moderado', 'Vento forte', 'Vendaval'], today='hoje',
               rain_today='chuva hoje', rain_on=lambda d: f"chuva {'no' if d in ('sábado', 'domingo') else 'na'} {d}", dry='sem chuva toda a semana',
               t=[lambda n, w, d, g: f"Vento em {n} hoje: {w} nós {d}, rajadas {g} | Windrova", lambda n, w, d, g: f"Vento em {n} hoje: {w} nós {d}, rajadas {g}",
                  lambda n, w, d, g: f"Vento em {n} hoje: {w} nós {d} | Windrova", lambda n, w, d, g: f"Vento em {n} hoje: {w} nós {d}"]),
    'fr': dict(dirs=['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'], kn='nœuds', days=['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'],
               lv=['Calme', 'Vent faible', 'Vent modéré', 'Vent fort', 'Coup de vent'], today="aujourd'hui",
               rain_today="pluie aujourd'hui", rain_on=lambda d: f'pluie {d}', dry='sec toute la semaine',
               t=[lambda n, w, d, g: f"Vent à {n} aujourd'hui : {w} nœuds {d}, rafales {g} | Windrova", lambda n, w, d, g: f"Vent {n} aujourd'hui : {w} nœuds {d}, rafales {g}",
                  lambda n, w, d, g: f"Vent à {n} aujourd'hui : {w} nœuds {d} | Windrova", lambda n, w, d, g: f"Vent {n} aujourd'hui : {w} nœuds {d}"]),
    'de': dict(dirs=['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'], kn='kn', days=['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'],
               lv=['Windstill', 'Schwacher Wind', 'Mäßiger Wind', 'Starker Wind', 'Sturm'], today='heute',
               rain_today='Regen heute', rain_on=lambda d: f'Regen am {d}', dry='die ganze Woche trocken',
               t=[lambda n, w, d, g: f"Wind {n} heute: {w} kn {d}, Böen {g} | Windrova", lambda n, w, d, g: f"Wind {n} heute: {w} kn {d}, Böen {g}",
                  lambda n, w, d, g: f"Wind {n} heute: {w} kn {d} | Windrova", lambda n, w, d, g: f"Wind {n} heute: {w} kn {d}"]),
}
SX = {
    'en': dict(warm='Warmest day: {d}, {t}°C.', wind='Windiest time: {d} around {h}:00 UTC, {w} kn {dr}, gusts {g} kn.', light='Light wind all week, never above about {w} kn.',
               rain='Rain over the next {n} days: about {r} mm.', dry='No rain worth mentioning over the next {n} days.', wave='Waves: up to {x} m ({d}).', calm='Sea: calm, waves under 0.5 m.',
               near='Weather near {n}', sep='.'),
    'es': dict(warm='Día más cálido: {d}, {t} °C.', wind='Momento con más viento: {d} hacia las {h}:00 UTC, {w} nudos {dr}, rachas de {g} nudos.', light='Viento flojo toda la semana, nunca más de unos {w} nudos.',
               rain='Lluvia en los próximos {n} días: unos {r} mm.', dry='Sin lluvia relevante en los próximos {n} días.', wave='Olas: hasta {x} m ({d}).', calm='Mar: en calma, olas de menos de 0,5 m.',
               near='El tiempo cerca de {n}', sep=','),
    'pt': dict(warm='Dia mais quente: {d}, {t} °C.', wind='Hora com mais vento: {d} por volta das {h}:00 UTC, {w} nós {dr}, rajadas de {g} nós.', light='Vento fraco toda a semana, nunca acima de cerca de {w} nós.',
               rain='Chuva nos próximos {n} dias: cerca de {r} mm.', dry='Sem chuva relevante nos próximos {n} dias.', wave='Ondas: até {x} m ({d}).', calm='Mar: calmo, ondas abaixo de 0,5 m.',
               near='Tempo perto de {n}', sep=','),
    'fr': dict(warm='Jour le plus chaud : {d}, {t} °C.', wind='Moment le plus venté : {d} vers {h}:00 UTC, {w} nœuds {dr}, rafales {g} nœuds.', light='Vent faible toute la semaine, jamais plus de {w} nœuds environ.',
               rain='Pluie sur les {n} prochains jours : environ {r} mm.', dry='Pas de pluie notable sur les {n} prochains jours.', wave="Vagues : jusqu'à {x} m ({d}).", calm='Mer : calme, vagues de moins de 0,5 m.',
               near='Météo près de {n}', sep=','),
    'de': dict(warm='Wärmster Tag: {d}, {t} °C.', wind='Windigste Zeit: {d} gegen {h}:00 UTC, {w} kn aus {dr}, Böen {g} kn.', light='Die ganze Woche schwacher Wind, nie über etwa {w} kn.',
               rain='Regen in den nächsten {n} Tagen: etwa {r} mm.', dry='Kein nennenswerter Regen in den nächsten {n} Tagen.', wave='Wellen: bis {x} m ({d}).', calm='See: ruhig, Wellen unter 0,5 m.',
               near='Wetter in der Nähe von {n}', sep=','),
}
NEAR2 = [x for x in NEAR if x[4] != 'spot'] + [(c[0], c[1], c[2], f'/weather/{SLUGS[k]}/', 'city') for k, c in enumerate(cities)]
NLAT2 = np.array([x[0] for x in NEAR2], dtype=float); NLON2 = np.array([x[1] for x in NEAR2], dtype=float)
ns = 0
for si, sp in enumerate(SPOTS):
    pi = nC + si; slug = slugify(sp[0]) + '-' + sp[1].lower()
    off = dt.timedelta(hours=round(sp[3] / 15))  # spot pages carry no time zone: solar offset for "today"
    days = {}
    for k, tm in enumerate(times):
        o = days.setdefault((tm + off).date(), {'k': [], 'P': 0.0}); o['k'].append(k); o['P'] += float(P[k, pi])
    dl = [(d, o) for d, o in sorted(days.items()) if len(o['k']) >= 3][:7]
    if not dl: continue
    kd = dl[0][1]['k']; kw = max(kd, key=lambda k: W[k, pi])
    wkn = round(float(W[kw, pi]) / 1.852); gkn = round(max(float(G[k, pi]) for k in kd) / 1.852); di = dir8(UU[kw, pi], VV[kw, pi])
    if gkn < wkn: gkn = wkn
    lvl = 0 if wkn < 5 else 1 if wkn < 11 else 2 if wkn < 21 else 3 if wkn < 33 else 4
    later = [d for d, o in dl[1:] if o['P'] >= 2]
    kall = [k for _, o in dl for k in o['k']]
    wdd, wdo = max(dl, key=lambda x: max(float(T[k, pi]) for k in x[1]['k']))
    tw = round(max(float(T[k, pi]) for k in wdo['k']))
    kx = max(kall, key=lambda k: W[k, pi]); wxk = round(float(W[kx, pi]) / 1.852); gxk = max(wxk, round(float(G[kx, pi]) / 1.852)); dxi = dir8(UU[kx, pi], VV[kx, pi])
    rtot = sum(o['P'] for _, o in dl)
    wv = WV[:, pi]; hasw = not np.all(np.isnan(wv[kall]))
    if hasw: kwv = max(kall, key=lambda k: -1 if np.isnan(wv[k]) else wv[k]); hxw = float(wv[kwv])
    nl2 = near_links(sp[2], sp[3], NLAT2, NLON2, NEAR2, lim=150.0) or near_links(sp[2], sp[3], NLAT2, NLON2, NEAR2, lim=1e5)
    for L, t in SL.items():
        path = os.path.join(SITE, *(['spots'] if L == 'en' else [L, 'spots']), slug, 'index.html')
        if not os.path.exists(path): continue
        h = open(path, encoding='utf-8').read()
        title = pick_title([f(sp[0], wkn, t['dirs'][di], gkn) for f in t['t']])
        if title: h = set_titles(h, title)
        rn = t['rain_today'] if dl[0][1]['P'] >= 2 else t['rain_on'](t['days'][later[0].weekday()]) if later else t['dry']
        verdict = f"{t['lv'][lvl]} {t['today']} ({wkn} {t['kn']} {t['dirs'][di]}), {rn}."
        for attr in ('name="description"', 'property="og:description"'):
            mm = re.search(r'<meta ' + attr + r' content="([^"]*)">', h)
            if not mm: continue
            body = mm.group(1)
            body = re.sub(r'^\S[^.]*\(\d+ [^)]*\), [^.]*\.\s', '', body)  # drop the verdict of the previous run
            new = f'<meta {attr} content="{esc(verdict)} {body}">'
            h = h[:mm.start()] + new + h[mm.end():]
        X = SX[L]; dn = lambda d: t['days'][d.weekday()]; f1 = lambda x: f'{x:.1f}'.replace('.', X['sep'])
        ex = [X['warm'].format(d=dn(wdd), t=tw),
              (X['light'].format(w=max(wxk, 1)) if wxk < 7 else X['wind'].format(d=dn(times[kx].date()), h=f'{times[kx].hour:02d}', w=wxk, dr=t['dirs'][dxi], g=gxk)),
              (X['rain'].format(n=len(dl), r=f'{rtot:.0f}') if rtot >= 2 else X['dry'].format(n=len(dl)))]
        if hasw: ex.append(X['calm'] if hxw < 0.5 else X['wave'].format(x=f1(hxw), d=dn((times[kwv] + off).date())))
        h = upsert(h, 'sx', f'<!--sx--><p class="sx">{esc(" ".join(ex))}</p><!--/sx-->', before='<div id="fc"></div>')
        if nl2: h = upsert(h, 'np', f'<!--np--><h2>{esc(X["near"].format(n=sp[0]))}</h2><div class="near">{links_html(nl2)}</div><!--/np-->')
        open(path, 'w', encoding='utf-8').write(h); ns += 1
    # German wave pages (/de/wellen/<slug>/, tools/build_seo_landing.js): today's GFS-Wave height in the title
    wpath = os.path.join(SITE, 'de', 'wellen', slug, 'index.html')
    if hasw and os.path.exists(wpath):
        tdv = [float(wv[k]) for k in kd if not np.isnan(wv[k])]
        if tdv:
            fde = lambda x: f'{x:.1f}'.replace('.', ',')
            DE = SL['de']['days']; hx = max(tdv)
            h = open(wpath, encoding='utf-8').read()
            title = pick_title([f"Wellen {sp[0]} heute: bis {fde(hx)} m | Windrova", f"Wellen {sp[0]} heute: bis {fde(hx)} m", f"Wellen {sp[0]} heute | Windrova"])
            if title: h = set_titles(h, title)
            peak = f", Spitze am {DE[(times[kwv] + off).date().weekday()]} mit {fde(hxw)} m" if hxw > hx + 0.2 else ''
            verdict = f"Heute Wellen bis {fde(hx)} m{peak}."
            for attr in ('name="description"', 'property="og:description"'):
                mm = re.search(r'<meta ' + attr + r' content="([^"]*)">', h)
                if not mm: continue
                body = re.sub(r'^Heute Wellen [^.]*\.\s', '', mm.group(1))
                h = h[:mm.start()] + f'<meta {attr} content="{esc(verdict)} {body}">' + h[mm.end():]
            txt = f"Heute Wellen bis {fde(hx)} m (Modell GFS-Wave, Lauf {rt.strftime('%d.%m. %H')} UTC). " + \
                  (SX['de']['calm'] if hxw < 0.5 else SX['de']['wave'].format(x=fde(hxw), d=DE[(times[kwv] + off).date().weekday()]))
            h = upsert(h, 'sx', f'<!--sx--><p class="sx">{esc(txt)}</p><!--/sx-->', before='<div class="now"')
            open(wpath, 'w', encoding='utf-8').write(h); ns += 1
print('spot pages updated:', ns)

# tell crawlers the pages changed today
sm = os.path.join(SITE, 'sitemap.xml')
if os.path.exists(sm):
    s = open(sm, encoding='utf-8').read(); day = now.strftime('%Y-%m-%d')
    s = re.sub(r'<lastmod>[^<]*</lastmod>', '', s)
    s = re.sub(r'(<loc>https://windrova.com/weather/[^<]+</loc>)', rf'\1<lastmod>{day}</lastmod>', s)
    open(sm, 'w', encoding='utf-8').write(s)
print('city pages updated:', n)
