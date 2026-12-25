# One-off: build tools/places.json from GeoNames (CC BY 4.0) country dumps:
# beaches, ports/harbours/marinas, mountain peaks, and villages in Greece.
import io, json, sys, urllib.request, zipfile
CC = ['GR', 'CY', 'ES', 'IT', 'PT', 'FR', 'HR', 'TR', 'MT', 'ME', 'AL']
KIND = {'BCH': 'beach', 'BCHS': 'beach', 'PRT': 'port', 'HBR': 'port', 'MRNA': 'marina', 'PK': 'mountain', 'MT': 'mountain'}
out, seen = [], set()
for cc in CC:
    try:
        z = zipfile.ZipFile(io.BytesIO(urllib.request.urlopen(f'https://download.geonames.org/export/dump/{cc}.zip', timeout=120).read()))
    except Exception as e:
        print('skip', cc, e); continue
    n0 = len(out)
    for line in z.open(f'{cc}.txt').read().decode('utf-8').splitlines():
        f = line.split('\t')
        if len(f) < 18: continue
        name, ascii_, lat, lon, fc, code, pop, elev, dem, tz = f[1], f[2], float(f[4]), float(f[5]), f[6], f[7], int(f[14] or 0), f[15], f[16], f[17]
        kind = KIND.get(code)
        if kind == 'mountain':
            h = int(elev or dem or 0) if (elev or dem or '0').lstrip('-').isdigit() else 0
            if h < (600 if cc in ('GR', 'CY') else 1200): continue
        if not kind and cc == 'GR' and fc == 'P' and code.startswith('PPL') and pop >= 200: kind = 'village'
        if not kind or not ascii_: continue
        k = (ascii_.lower(), round(lat, 2), round(lon, 2))
        if k in seen: continue
        seen.add(k); out.append([round(lat, 4), round(lon, 4), name, ascii_, kind, cc, tz, pop])
    print(cc, len(out) - n0)
pri = {'beach': 0, 'marina': 1, 'port': 2, 'mountain': 3, 'village': 4}
out.sort(key=lambda r: (r[5] != 'GR' and r[5] != 'CY', pri[r[4]], -r[7]))
out = out[:12000]
json.dump(out, open('tools/places.json', 'w'), ensure_ascii=False, separators=(',', ':'))
from collections import Counter
print('total', len(out), Counter(r[4] for r in out), Counter(r[5] for r in out))
