"""Windrova: air quality map layers from CAMS (Copernicus Atmosphere Monitoring Service) global forecasts.
Data: CAMS global composition forecast (ECMWF / Copernicus, free licence with attribution), read from the
Open-Meteo open-data bucket on AWS (s3://openmeteo, CC BY 4.0), product cams_global = 0.4 deg grid, hourly to +120 h,
runs 00/12 UTC. We sample it at the valid time of every step of the published GFS run and write into site/data/<gfs run>/:
  pm_XXX.png  PM2.5 at the surface, ug/m3, stored 1..255 = 0..300, 0 = no data (beyond the CAMS forecast)
  aq_XXX.png  European Air Quality Index 0..100 from hourly PM2.5, PM10, NO2, O3, SO2 (EEA bands), stored 1..255, 0 = no data
latest.json gets 'pm' and 'aq' in vars, their ranges, and 'cams': the CAMS run used.
"""
import os, sys, json, datetime as dt, tempfile
import numpy as np
from concurrent.futures import ThreadPoolExecutor
import gustline_server as g

S3 = 'https://openmeteo.s3.amazonaws.com/data_spatial/cams_global/'
PM_MAX, AQ_MAX = 300.0, 100.0
RANGES = {'pm': (-PM_MAX / 254.0, PM_MAX), 'aq': (-AQ_MAX / 254.0, AQ_MAX)}
NAMES = ('pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone', 'sulphur_dioxide')
# European Air Quality Index band limits (ug/m3), index 0-20 good, 20-40 fair, 40-60 moderate, 60-80 poor,
# 80-100 very poor, 100 extremely poor
BANDS = {'pm2_5': [0, 10, 20, 25, 50, 75], 'pm10': [0, 20, 40, 50, 100, 150], 'nitrogen_dioxide': [0, 40, 90, 120, 230, 340],
         'ozone': [0, 50, 100, 130, 240, 380], 'sulphur_dioxide': [0, 100, 200, 350, 500, 750]}


def parse(s):
    return dt.datetime.strptime(s[:16], '%Y-%m-%dT%H:%M').replace(tzinfo=dt.timezone.utc)


def file_url(rt, vt):
    return S3 + rt.strftime('%Y/%m/%d/%H%MZ/') + vt.strftime('%Y-%m-%dT%H%M') + '.om'


def read(raw):
    import omfiles
    with tempfile.NamedTemporaryFile(suffix='.om') as fh:
        fh.write(raw)
        fh.flush()
        r = omfiles.OmFileReader(fh.name)
        idx = {r.get_child_by_index(i).name: i for i in range(r.num_children)}
        return {n: np.asarray(r.get_child_by_index(idx[n])[:], dtype=np.float32) for n in NAMES if n in idx}


def regrid(a):
    """CAMS 0.4 deg (rows south -> north from 90S, columns from 180W) -> our 0.5 deg grid (row 0 = 90N, column 0 = 0E)."""
    from scipy import ndimage
    ny, nx = a.shape
    lat = 90.0 - 0.5 * np.arange(g.NY)
    lon = 0.5 * np.arange(g.NX)
    rr = (lat + 90.0) / (180.0 / (ny - 1))
    cc = ((lon + 180.0) % 360.0) / (360.0 / nx)
    R, C = np.meshgrid(rr, cc, indexing='ij')
    return ndimage.map_coordinates(np.nan_to_num(a), [R, C], order=1, mode='grid-wrap').astype(np.float32)


def eaqi(f):
    out = np.zeros((g.NY, g.NX), np.float32)
    for n, b in BANDS.items():
        c = f.get(n)
        if c is None:
            continue
        c = np.clip(c, 0, None)
        idx = np.full(c.shape, AQ_MAX, np.float32)
        for k in range(len(b) - 2, -1, -1):
            lo, hi = b[k], b[k + 1]
            inb = c < hi
            idx = np.where(inb, 20.0 * k + 20.0 * (c - lo) / (hi - lo), idx)
        out = np.maximum(out, idx)
    return np.clip(out, 0, AQ_MAX)


def enc(a, mx):
    return np.round(np.clip(a, 0, mx) / mx * 254 + 1).astype(np.uint8)


def main():
    meta_p = os.path.join(g.DATA, 'latest.json')
    with open(meta_p) as fh:
        meta = json.load(fh)
    run_dir = os.path.join(g.SITE, meta['path'])
    rt0 = dt.datetime.fromtimestamp(meta['runTime'], dt.timezone.utc)
    j = json.loads(g.http_get(S3 + 'latest.json'))
    if not j.get('completed'):
        raise RuntimeError('newest CAMS run not complete yet')
    crt = parse(j['reference_time'])
    have = {parse(v) for v in j['valid_times']}
    tag = crt.strftime('%Y%m%d%H')
    if meta.get('cams') == tag and 'pm' in meta.get('vars', []) and os.path.exists(os.path.join(run_dir, f"pm_{meta['steps'][0]:03d}.png")):
        g.LOG('CAMS', tag, 'already in GFS run', meta['run'])
        return
    prev = crt - dt.timedelta(hours=12)        # for steps before the newest CAMS run starts

    plan = {}
    for s in meta['steps']:
        vt = rt0 + dt.timedelta(hours=s)
        if vt in have:
            plan[s] = (crt, vt)
        elif prev <= vt < crt:
            plan[s] = (prev, vt)
    g.LOG('CAMS run', tag, 'covers', len(plan), 'of', len(meta['steps']), 'GFS steps')
    if len(plan) < 8:
        raise RuntimeError('CAMS covers too few steps')
    res = {}

    def one(s):
        rt, vt = plan[s]
        try:
            f = {k: regrid(v) for k, v in read(g.http_get(file_url(rt, vt), tries=3)).items()}
        except Exception as e:
            g.LOG(f'  cams f{s:03d} failed ({e})')
            return
        if 'pm2_5' in f:
            res[s] = (enc(f['pm2_5'], PM_MAX), enc(eaqi(f), AQ_MAX))

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(one, sorted(plan)))
    if len(res) < 8:
        raise RuntimeError(f'only {len(res)} CAMS steps read')
    zero = np.zeros((g.NY, g.NX), np.uint8)
    for s in meta['steps']:
        pm, aq = res.get(s, (zero, zero))
        g.png_gray(os.path.join(run_dir, f'pm_{s:03d}.png'), pm)
        g.png_gray(os.path.join(run_dir, f'aq_{s:03d}.png'), aq)
    s0 = min(res)
    pm0 = (res[s0][0].astype(float) - 1) / 254 * PM_MAX
    for nm, (la, lo) in {'Sahara': (23, 10), 'Delhi': (28.5, 77), 'Beijing': (40, 116.5), 'Pacific': (0, -150), 'Athens': (38, 23.7)}.items():
        jj, ii = int(round((90 - la) * 2)), int(round((lo % 360) * 2))
        g.LOG(f'  step {s0} {nm}: PM2.5 {pm0[jj, ii]:.1f} ug/m3, EAQI {(res[s0][1][jj, ii] - 1) / 254 * AQ_MAX:.0f}')
    meta['vars'] = sorted(set(meta.get('vars', [])) | {'pm', 'aq'})
    meta.setdefault('ranges', {}).update(RANGES)
    meta['cams'] = tag
    tmp = meta_p + '.tmp'
    with open(tmp, 'w') as fh:
        json.dump(meta, fh)
    os.replace(tmp, meta_p)
    g.LOG('CAMS air quality written for', len(res), 'steps of GFS run', meta['run'])


if __name__ == '__main__':
    main()
