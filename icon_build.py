"""Windrova: build map data from Germany's ICON global model (DWD, ~13 km).
Data: Deutscher Wetterdienst open data (CC BY 4.0, commercial use allowed with attribution).
Uses the 00z / 12z runs (out to 180 h). The native grid is icosahedral; we map it to our 0.5 deg grid by
nearest cell (KD-tree on the unit sphere) and write PNGs like the GFS build to site/data/icon/<run>/.
"""
import os, sys, io, json, shutil, threading, datetime as dt
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import gustline_server as g

BASE = 'https://opendata.dwd.de/weather/nwp/v1/m/icon/p'
STEPS = list(range(0, 121, 3)) + list(range(126, 181, 6))
OUT = os.path.join(g.DATA, 'icon')
LOCK = threading.Lock()
SURF = {'u': 'U_10M', 'v': 'V_10M', 't': 'T_2M', 'p': 'PMSL', 'c': 'CLCT', 'g': 'VMAX_10M', 'h': 'RELHUM_2M', 'k': 'CAPE_ML', 'n': 'H_SNOW'}
UPPER = {'u8': ('U', 85000), 'v8': ('V', 85000), 't8': ('T', 85000), 'u5': ('U', 50000), 'v5': ('V', 50000), 't5': ('T', 50000)}
VARS = list(SURF) + ['r'] + list(UPPER)


def run_path(run):
    return f'{run[:4]}-{run[4:6]}-{run[6:8]}T{run[8:]}%3A00'


def url(var, run, step, level=None):
    lv = f'/lvt1/100/lv1/{level}' if level else ''
    return f'{BASE}/{var}{lv}/r/{run_path(run)}/s/PT{step:03d}H00M.grib2'


def values(raw):
    import eccodes
    with LOCK:
        h = eccodes.codes_new_from_message(raw)
        try:
            v = eccodes.codes_get_values(h)
            miss = eccodes.codes_get(h, 'missingValue')
        finally:
            eccodes.codes_release(h)
    return np.where(v == miss, np.nan, v)


def exists(u):
    import urllib.request
    try:
        with urllib.request.urlopen(urllib.request.Request(u, method='HEAD', headers={'User-Agent': 'Windrova/2 (+https://windrova.com)'}), timeout=30) as r:
            return r.status == 200
    except Exception:
        return False


def newest_run():
    now = dt.datetime.now(dt.timezone.utc)
    base = now.replace(minute=0, second=0, microsecond=0, hour=0 if now.hour < 12 else 12)
    for k in range(4):
        r = (base - dt.timedelta(hours=12 * k)).strftime('%Y%m%d%H')
        if exists(url('PMSL', r, 180)) and exists(url('T', r, 180, 50000)):
            return r
    return None


def index_map(run):
    """For every point of our 0.5 deg grid, the index of the nearest ICON cell."""
    from scipy.spatial import cKDTree
    clat, clon = values(g.http_get(url('CLAT', run, 0))), values(g.http_get(url('CLON', run, 0)))
    if np.nanmax(np.abs(clat)) <= 3.2:      # radians -> degrees
        clat, clon = np.degrees(clat), np.degrees(clon)
    def xyz(la, lo):
        la, lo = np.radians(la), np.radians(lo)
        return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)
    tree = cKDTree(xyz(clat, clon))
    lat = 90 - np.arange(g.NY) * 0.5
    lon = np.arange(g.NX) * 0.5
    LO, LA = np.meshgrid(lon, lat)
    _, idx = tree.query(xyz(LA.ravel(), LO.ravel()), workers=-1)
    return idx.reshape(g.NY, g.NX)


def build(run):
    idx = index_map(run)
    g.LOG('ICON grid mapped', idx.shape)
    out_dir = os.path.join(OUT, run)
    tmp = out_dir + '.part'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    g.LOG('Building ICON run', run)
    acc = {}        # accumulated precipitation per step (for the rain rate)

    def grid(var, step, level=None):
        return values(g.http_get(url(var, run, step, level), tries=3))[idx]

    def one(s):
        out = {}
        for k, var in SURF.items():
            if k == 'g' and s == 0:
                continue                     # VMAX_10M starts at +1 h
            try:
                out[k] = grid(var, s)
            except Exception as e:
                g.LOG('  icon miss', var, s, e)
        for k, (var, lev) in UPPER.items():
            try:
                out[k] = grid(var, s, lev)
            except Exception as e:
                g.LOG('  icon miss', var, lev, s, e)
        try:
            acc[s] = grid('TOT_PREC', s)
        except Exception as e:
            g.LOG('  icon miss TOT_PREC', s, e)
        if 'c' in out and np.nanmax(out['c']) <= 1.01:
            out['c'] = out['c'] * 100
        for name in list(SURF) + list(UPPER):
            a = out.get(name)
            if name == 'g' and a is None and s == 0:
                continue
            img = g.encode(name, a) if a is not None else np.zeros((g.NY, g.NX), np.uint8)
            g.png_gray(os.path.join(tmp, f'{name}_{s:03d}.png'), img)
        g.LOG(f'  icon +{s:03d}h ok ({len(out)} fields)')

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(one, STEPS))
    # rain rate from the accumulated total (kg m-2 over the interval -> kg m-2 s-1); gust at +0 h = gust at +3 h
    for i, s in enumerate(STEPS):
        if s == 0 or s not in acc or STEPS[i - 1] not in acc:
            r = np.zeros((g.NY, g.NX))
        else:
            r = np.clip(acc[s] - acc[STEPS[i - 1]], 0, None) / ((s - STEPS[i - 1]) * 3600.0)
        g.png_gray(os.path.join(tmp, f'r_{s:03d}.png'), g.encode('r', r))
    if os.path.exists(os.path.join(tmp, 'g_003.png')):
        shutil.copy(os.path.join(tmp, 'g_003.png'), os.path.join(tmp, 'g_000.png'))
    if STEPS[0] == 0 and os.path.exists(os.path.join(tmp, f'r_{STEPS[1]:03d}.png')):
        shutil.copy(os.path.join(tmp, f'r_{STEPS[1]:03d}.png'), os.path.join(tmp, 'r_000.png'))
    shutil.rmtree(out_dir, ignore_errors=True)
    os.replace(tmp, out_dir)
    rt = dt.datetime.strptime(run, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc)
    meta = {'run': run, 'runTime': int(rt.timestamp()), 'steps': STEPS, 'nx': g.NX, 'ny': g.NY,
            'model': 'ICON 13 km', 'path': f'data/icon/{run}/', 'ranges': g.RANGES, 'vars': sorted(VARS), 'waves': False}
    with open(os.path.join(OUT, 'latest.json'), 'w') as fh:
        json.dump(meta, fh)
    for d in os.listdir(OUT):
        p = os.path.join(OUT, d)
        if os.path.isdir(p) and d != run:
            shutil.rmtree(p, ignore_errors=True)
    g.LOG('ICON run', run, 'is live')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        STEPS[:] = [0, 3, 24]
    r = newest_run()
    if not r:
        sys.exit('No complete ICON run found')
    build(r)
