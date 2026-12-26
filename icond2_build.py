"""Windrova: build map data from DWD's ICON-D2 model (2.2 km, Germany, the Alps, Benelux and nearby).
Data: Deutscher Wetterdienst open data (CC BY 4.0, commercial use allowed with attribution).
Runs every 3 h out to 48 h; we take every 3rd hour. The native grid is icosahedral; we map it by nearest cell
onto a 0.025 deg grid (3.9W-20.3E, 43.2N-58.1N) and write PNGs to site/data/icond2/<run>/ plus m.png, a mask
(255 = inside the model's rotated domain). latest.json carries a 'grid' entry for the map.
"""
import os, sys, json, shutil, datetime as dt
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import gustline_server as g
import icon_build as ib

ib.BASE = 'https://opendata.dwd.de/weather/nwp/v1/m/icon-d2/p'
STEPS = list(range(0, 49, 3))
OUT = os.path.join(g.DATA, 'icond2')
LON0, LAT0, D = -3.9, 58.1, 0.025
NX, NY = 969, 597                      # -3.9..20.3 E, 58.1..43.2 N
GRID = {'lon0': LON0, 'lat0': LAT0, 'd': D, 'nx': NX, 'ny': NY, 'mask': True}
SURF = {'u': 'U_10M', 'v': 'V_10M', 't': 'T_2M', 'p': 'PMSL', 'c': 'CLCT', 'g': 'VMAX_10M', 'h': 'RELHUM_2M', 'k': 'CAPE_ML', 'n': 'H_SNOW'}
VARS = list(SURF) + ['r']
url = ib.url
values = ib.values


def newest_run():
    now = dt.datetime.now(dt.timezone.utc)
    base = now.replace(minute=0, second=0, microsecond=0, hour=now.hour // 3 * 3)
    for k in range(8):
        r = (base - dt.timedelta(hours=3 * k)).strftime('%Y%m%d%H')
        if ib.exists(url('PMSL', r, 48)) and ib.exists(url('TOT_PREC', r, 48)) and ib.exists(url('VMAX_10M', r, 48)):
            return r
    return None


def index_map(run):
    from scipy.spatial import cKDTree
    clat, clon = values(g.http_get(url('CLAT', run, 0))), values(g.http_get(url('CLON', run, 0)))
    if np.nanmax(np.abs(clat)) <= 3.2:
        clat, clon = np.degrees(clat), np.degrees(clon)
    def xyz(la, lo):
        la, lo = np.radians(la), np.radians(lo)
        return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)
    tree = cKDTree(xyz(clat, clon))
    lat = LAT0 - np.arange(NY) * D
    lon = LON0 + np.arange(NX) * D
    LO, LA = np.meshgrid(lon, lat)
    dist, idx = tree.query(xyz(LA.ravel(), LO.ravel()), workers=-1)
    inside = (np.degrees(dist) < 0.04).reshape(NY, NX)       # cells are ~0.02 deg apart: farther means outside the domain
    g.LOG('ICON-D2 cells', clat.size, 'inside', round(float(inside.mean()) * 100, 1), '%')
    return idx.reshape(NY, NX), inside


def build(run):
    idx, inside = index_map(run)
    out_dir = os.path.join(OUT, run)
    tmp = out_dir + '.part'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    g.png_gray(os.path.join(tmp, 'm.png'), np.where(inside, 255, 0).astype(np.uint8))
    g.LOG('Building ICON-D2 run', run)
    acc, bad = {}, []

    def grid(var, step):
        return values(g.http_get(url(var, run, step), tries=3))[idx]

    def one(s):
        out = {}
        for k, var in SURF.items():
            if k == 'g' and s == 0:
                continue
            try:
                out[k] = grid(var, s)
            except Exception as e:
                g.LOG('  icon-d2 miss', var, s, e)
                bad.append((var, s))
        try:
            acc[s] = grid('TOT_PREC', s)
        except Exception as e:
            g.LOG('  icon-d2 miss TOT_PREC', s, e)
        if 'c' in out and np.nanmax(out['c']) <= 1.01:
            out['c'] = out['c'] * 100
        for name in SURF:
            a = out.get(name)
            if name == 'g' and a is None and s == 0:
                continue
            img = g.encode(name, a) if a is not None else np.zeros((NY, NX), np.uint8)
            g.png_gray(os.path.join(tmp, f'{name}_{s:03d}.png'), img)
        g.LOG(f'  icon-d2 +{s:03d}h ok ({len(out)} fields)' + (f" t {np.nanmin(out['t']):.0f}..{np.nanmax(out['t']):.0f} K" if 't' in out else ''))

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(one, STEPS))
    if len(bad) > len(STEPS):
        raise RuntimeError(f'too many missing ICON-D2 fields: {len(bad)}')
    for i, s in enumerate(STEPS):
        if s == 0 or s not in acc or STEPS[i - 1] not in acc:
            r = np.zeros((NY, NX))
        else:
            r = np.clip(acc[s] - acc[STEPS[i - 1]], 0, None) / ((s - STEPS[i - 1]) * 3600.0)
        g.png_gray(os.path.join(tmp, f'r_{s:03d}.png'), g.encode('r', r))
    shutil.copy(os.path.join(tmp, 'g_003.png'), os.path.join(tmp, 'g_000.png'))
    shutil.copy(os.path.join(tmp, 'r_003.png'), os.path.join(tmp, 'r_000.png'))
    shutil.rmtree(out_dir, ignore_errors=True)
    os.replace(tmp, out_dir)
    rt = dt.datetime.strptime(run, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc)
    meta = {'run': run, 'runTime': int(rt.timestamp()), 'steps': STEPS, 'nx': NX, 'ny': NY, 'grid': GRID,
            'model': 'ICON-D2 2.2 km', 'path': f'data/icond2/{run}/', 'ranges': g.RANGES, 'vars': sorted(VARS), 'waves': False}
    with open(os.path.join(OUT, 'latest.json'), 'w') as fh:
        json.dump(meta, fh)
    for d in os.listdir(OUT):
        p = os.path.join(OUT, d)
        if os.path.isdir(p) and d != run:
            shutil.rmtree(p, ignore_errors=True)
    g.LOG('ICON-D2 run', run, 'is live')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        STEPS[:] = [0, 3, 24]
    r = newest_run()
    if not r:
        sys.exit('No complete ICON-D2 run found')
    last = '/tmp/lastsite/data/icond2'
    try:
        with open(os.path.join(last, 'latest.json')) as fh:
            old = json.load(fh)
        if old.get('run') == r and os.path.isdir(os.path.join(last, r)) and len(sys.argv) == 1:
            shutil.rmtree(OUT, ignore_errors=True)
            shutil.copytree(last, OUT)
            g.LOG('ICON-D2 run', r, 'already published, reused')
            sys.exit(0)
    except (OSError, ValueError):
        pass
    build(r)
