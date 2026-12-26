"""Windrova: build map data from ItaliaMeteo-ARPAE ICON-2I (2.2 km, Italy, the Adriatic, the western Balkans,
Malta, Corsica and nearby). Data: ItaliaMeteo / ARPAE open data (CC BY 4.0), read from the Open-Meteo open-data
bucket on AWS (s3://openmeteo, CC BY 4.0), product italia_meteo_arpae_icon_2i: 761 x 761 cells, 33.7-48.9N
(0.02 deg) x 3-22E (0.025 deg). We resample rows to 0.025 deg so the map gets a square grid, take every 3rd hour
to +48 h and write PNGs to site/data/icon2i/<run>/. latest.json carries a 'grid' entry for the map.
"""
import os, sys, json, shutil, datetime as dt
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import gustline_server as g

S3 = 'https://openmeteo.s3.amazonaws.com/data_spatial/italia_meteo_arpae_icon_2i/'
OUT = os.path.join(g.DATA, 'icon2i')
STEPS = list(range(0, 49, 3))
# Open-Meteo name -> our layer key, and a function to SI units (encode() expects K, Pa, mm/s)
SURF = {'ws': ('wind_speed_10m', lambda a: a), 'wd': ('wind_direction_10m', lambda a: a), 'n': ('snow_depth', lambda a: a),
        't': ('temperature_2m', lambda a: a + 273.15), 'p': ('pressure_msl', lambda a: a * 100.0),
        'c': ('cloud_cover', lambda a: a), 'g': ('wind_gusts_10m', lambda a: a),
        'h': ('relative_humidity_2m', lambda a: a), 'k': ('cape', lambda a: a),
        'r': ('precipitation', lambda a: a / 3600.0)}   # mm in the past hour -> mm/s
VARS = ['u', 'v', 't', 'p', 'c', 'g', 'h', 'k', 'r', 'n']
LON0, LAT0S, D, DLAT = 3.0, 33.7, 0.025, 0.02     # file rows run south -> north


def latest():
    j = json.loads(g.http_get(S3 + 'latest.json'))
    if not j.get('completed'):
        raise RuntimeError('newest ICON-2I run not complete yet')
    rt = dt.datetime.strptime(j['reference_time'][:16], '%Y-%m-%dT%H:%M').replace(tzinfo=dt.timezone.utc)
    times = [dt.datetime.strptime(v[:16], '%Y-%m-%dT%H:%M').replace(tzinfo=dt.timezone.utc) for v in j['valid_times']]
    hours = sorted({int((t - rt).total_seconds() // 3600) for t in times})
    return rt, hours


def file_url(rt, step):
    vt = rt + dt.timedelta(hours=step)
    return S3 + rt.strftime('%Y/%m/%d/%H%MZ/') + vt.strftime('%Y-%m-%dT%H%M') + '.om'


def read_fields(raw):
    import omfiles, tempfile
    with tempfile.NamedTemporaryFile(suffix='.om') as fh:
        fh.write(raw)
        fh.flush()
        r = omfiles.OmFileReader(fh.name)
        out = {}
        names = {r.get_child_by_index(i).name: i for i in range(r.num_children)}
        for k, (name, conv) in SURF.items():
            if name in names:
                out[k] = conv(np.asarray(r.get_child_by_index(names[name])[:], dtype=np.float32))
        if 'ws' in out and 'wd' in out:
            wd = np.radians(out.pop('wd'))
            ws = out.pop('ws')
            out['u'], out['v'] = -ws * np.sin(wd), -ws * np.cos(wd)
        # rows every 0.02 deg -> every 0.025 deg (linear)
        ny0 = next(iter(out.values())).shape[0]
        src = np.arange(ny0) * DLAT
        dst = np.arange(int(round((ny0 - 1) * DLAT / D)) + 1) * D
        j0 = np.clip((dst / DLAT).astype(int), 0, ny0 - 2)
        f = (dst - src[j0]) / DLAT
        for k in list(out):
            a = out[k]
            out[k] = (a[j0] * (1 - f[:, None]) + a[j0 + 1] * f[:, None]).astype(np.float32)
        return out


def build(rt, steps):
    from scipy import ndimage
    run = rt.strftime('%Y%m%d%H')
    out_dir = os.path.join(OUT, run)
    tmp = out_dir + '.part'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    g.LOG('Building ICON-2I run', run, 'steps', steps)
    fields = {}

    def get(s):
        fields[s] = read_fields(g.http_get(file_url(rt, s), tries=3))
        g.LOG(f'  icon2i +{s:03d}h read ({len(fields[s])} fields)', {k: (round(float(np.nanmin(v)), 1), round(float(np.nanmax(v)), 1)) for k, v in fields[s].items()})

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(get, steps))
    # the lat/lon box is wider than ICON-2I's domain (a curved shape): crop to rows/cols that have data,
    # fill the gaps by the nearest cell (so smoothing at the edge looks right) and write m.png,
    # a mask (255 = inside the model) so the map draws nothing outside ICON-2I's domain
    valid = ~np.isnan(fields[steps[0]]['t'])
    rows, cols = np.where(valid.any(1))[0], np.where(valid.any(0))[0]
    r0, r1, c0, c1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    sub = valid[r0:r1, c0:c1]
    near = ndimage.distance_transform_edt(~sub, return_distances=False, return_indices=True)
    ny, nx = sub.shape
    grid = {'lon0': round(float(LON0 + c0 * D), 4), 'lat0': round(float(LAT0S + (r1 - 1) * D), 4), 'd': D,
            'nx': int(nx), 'ny': int(ny), 'mask': True}
    empty = {}
    g.png_gray(os.path.join(tmp, 'm.png'), np.where(sub[::-1], 255, 0).astype(np.uint8))
    g.LOG('ICON-2I grid', grid, 'data cells', round(float(sub.mean()) * 100, 1), '%')
    for s in steps:
        for k in VARS:
            a = fields[s].get(k)
            if a is None or (k in ('g', 'r') and s == 0) or not np.nanmax(a) > np.nanmin(a):
                img = None                                    # not in this step: filled from the next step below
            else:
                a = a[r0:r1, c0:c1]
                a = a[tuple(near)][::-1]                      # fill gaps, then north row first
                img = g.encode(k, a)
            if img is None:
                empty.setdefault(s, set()).add(k)
                img = np.zeros((ny, nx), np.uint8)
            g.png_gray(os.path.join(tmp, f'{k}_{s:03d}.png'), img)
    # gusts, hourly rain and clouds are empty at the analysis time: show the first forecast hour instead
    for i in range(len(steps) - 2, -1, -1):
        for k in VARS:
            f = os.path.join(tmp, f'{k}_{steps[i]:03d}.png')
            if k in empty.get(steps[i], ()):
                shutil.copy(os.path.join(tmp, f'{k}_{steps[i + 1]:03d}.png'), f)
    shutil.rmtree(out_dir, ignore_errors=True)
    os.replace(tmp, out_dir)
    meta = {'run': run, 'runTime': int(rt.timestamp()), 'steps': steps, 'nx': grid['nx'], 'ny': grid['ny'], 'grid': grid,
            'model': 'ICON-2I 2.2 km (ItaliaMeteo-ARPAE)', 'path': f'data/icon2i/{run}/', 'ranges': g.RANGES, 'vars': sorted(VARS),
            'waves': False}
    with open(os.path.join(OUT, 'latest.json'), 'w') as fh:
        json.dump(meta, fh)
    for d in os.listdir(OUT):
        p = os.path.join(OUT, d)
        if os.path.isdir(p) and d != run:
            shutil.rmtree(p, ignore_errors=True)
    g.LOG('ICON-2I run', run, 'is live')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    rt, hours = latest()
    steps = [s for s in STEPS if s in hours]
    if len(steps) < 6:
        sys.exit(f'ICON-2I run has too few steps: {hours[:5]}')
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        steps = steps[:3]
    run = rt.strftime('%Y%m%d%H')
    last = '/tmp/lastsite/data/icon2i'
    try:
        with open(os.path.join(last, 'latest.json')) as fh:
            old = json.load(fh)
        if old.get('run') == run and os.path.isdir(os.path.join(last, run)) and len(sys.argv) == 1:
            shutil.rmtree(OUT, ignore_errors=True)
            shutil.copytree(last, OUT)
            g.LOG('ICON-2I run', run, 'already published, reused')
            sys.exit(0)
    except (OSError, ValueError):
        pass
    build(rt, steps)
