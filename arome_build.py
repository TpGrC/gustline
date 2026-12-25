"""Windrova: build map data from Meteo-France's AROME high-resolution model (France and nearby, 1.3 km model).
Data: Meteo-France AROME (Etalab Open Licence 2.0), read from the Open-Meteo open-data bucket on AWS
(s3://openmeteo, CC BY 4.0), product meteofrance_arome_france0025 = AROME on a 0.025 deg grid
(12W-16E, 37.5N-55.4N), hourly to about +51 h. We take every 3rd hour and write PNGs to site/data/arome/<run>/.
latest.json carries a 'grid' entry so the map knows where the regional picture sits.
"""
import os, sys, json, shutil, datetime as dt
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import gustline_server as g

S3 = 'https://openmeteo.s3.amazonaws.com/data_spatial/meteofrance_arome_france0025/'
OUT = os.path.join(g.DATA, 'arome')
STEPS = list(range(0, 49, 3))
# Open-Meteo name -> our layer key, and a function to SI units (encode() expects K, Pa, mm/s)
SURF = {'u': ('wind_u_component_10m', lambda a: a), 'v': ('wind_v_component_10m', lambda a: a),
        't': ('temperature_2m', lambda a: a + 273.15), 'p': ('pressure_msl', lambda a: a * 100.0),
        'c': ('cloud_cover', lambda a: a), 'g': ('wind_gusts_10m', lambda a: a),
        'h': ('relative_humidity_2m', lambda a: a), 'k': ('cape', lambda a: a),
        'r': ('precipitation', lambda a: a / 3600.0)}   # mm in the past hour -> mm/s
VARS = list(SURF)
LON0, LAT0S, D = -12.0, 37.5, 0.025               # file rows run south -> north


def latest():
    j = json.loads(g.http_get(S3 + 'latest.json'))
    if not j.get('completed'):
        raise RuntimeError('newest AROME run not complete yet')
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
        return out


def build(rt, steps):
    from scipy import ndimage
    run = rt.strftime('%Y%m%d%H')
    out_dir = os.path.join(OUT, run)
    tmp = out_dir + '.part'
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    g.LOG('Building AROME run', run, 'steps', steps)
    fields = {}

    def get(s):
        fields[s] = read_fields(g.http_get(file_url(rt, s), tries=3))
        g.LOG(f'  arome +{s:03d}h read ({len(fields[s])} fields)')

    with ThreadPoolExecutor(4) as ex:
        list(ex.map(get, steps))
    # the lat/lon box is wider than AROME's domain: crop to rows/cols that have data, fill the few gaps
    valid = ~np.isnan(fields[steps[0]]['t'])
    rows, cols = np.where(valid.any(1))[0], np.where(valid.any(0))[0]
    r0, r1, c0, c1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    sub = valid[r0:r1, c0:c1]
    near = ndimage.distance_transform_edt(~sub, return_distances=False, return_indices=True)
    ny, nx = sub.shape
    grid = {'lon0': round(float(LON0 + c0 * D), 4), 'lat0': round(float(LAT0S + (r1 - 1) * D), 4), 'd': D, 'nx': int(nx), 'ny': int(ny)}
    empty = {}
    # AROME's domain is a trapezoid inside the lat/lon box: give the map straight left/right edges
    # (grid columns at the top and bottom row, north row first) so it draws nothing outside the model
    fl = sub[::-1]
    jj = np.arange(ny)
    left = np.array([np.argmax(r) if r.any() else nx for r in fl], float)
    right = np.array([nx - 1 - np.argmax(r[::-1]) if r.any() else -1 for r in fl], float)
    wid = right - left
    ok = (left < nx) & (right >= 0) & (wid >= 0.8 * np.median(wid))
    tt = jj / max(ny - 1, 1)
    def edge(v, inward):
        a, b = np.polyfit(tt[ok], v[ok], 1)
        line = a * tt + b
        off = (v[ok] - line[ok]).max() if inward > 0 else (v[ok] - line[ok]).min()
        line = line + off
        return float(line[0]), float(line[-1])
    e_lt, e_lb = edge(left, 1)
    e_rt, e_rb = edge(right, -1)
    grid['cut'] = [round(e_lt + 1, 1), round(e_lb + 1, 1), round(e_rt - 1, 1), round(e_rb - 1, 1)]
    g.LOG('AROME rows used for the edges', int(ok.sum()), 'of', ny, 'left', left[::120].tolist(), 'right', right[::120].tolist())
    g.LOG('AROME domain edges (columns top/bottom)', grid['cut'])
    g.LOG('AROME grid', grid, 'data cells', round(float(sub.mean()) * 100, 1), '%')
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
            'model': 'AROME (Meteo-France)', 'path': f'data/arome/{run}/', 'ranges': g.RANGES, 'vars': sorted(VARS),
            'waves': False}
    with open(os.path.join(OUT, 'latest.json'), 'w') as fh:
        json.dump(meta, fh)
    for d in os.listdir(OUT):
        p = os.path.join(OUT, d)
        if os.path.isdir(p) and d != run:
            shutil.rmtree(p, ignore_errors=True)
    g.LOG('AROME run', run, 'is live')


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    rt, hours = latest()
    steps = [s for s in STEPS if s in hours]
    if len(sys.argv) > 1 and sys.argv[1] == '--test':
        steps = steps[:3]
    if len(steps) < 6:
        sys.exit(f'AROME run has too few steps: {hours[:5]}')
    run = rt.strftime('%Y%m%d%H')
    last = '/tmp/lastsite/data/arome'
    try:
        with open(os.path.join(last, 'latest.json')) as fh:
            old = json.load(fh)
        if old.get('run') == run and os.path.isdir(os.path.join(last, run)) and len(sys.argv) == 1:
            shutil.rmtree(OUT, ignore_errors=True)
            shutil.copytree(last, OUT)
            g.LOG('AROME run', run, 'already published, reused')
            sys.exit(0)
    except (OSError, ValueError):
        pass
    build(rt, steps)
