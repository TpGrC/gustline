"""Ocean surface currents for the Windrova map, from NOAA Global RTOFS (open data on AWS).

Writes cs_XXX.png (speed, m/s) and cd_XXX.png (direction the current comes FROM, like waves)
into site/data/<run>/ for every forecast step, and adds 'cs'/'cd' to latest.json.
Encoding is the same as the wave vars: 0 = land / no data, 1..255 over the sea.
"""
import datetime as dt, json, os, re, sys, urllib.request
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from gustline_server import png_gray, NX, NY   # noqa: E402

BUCKET = 'https://noaa-nws-rtofs-pds.s3.amazonaws.com'
SITE = os.environ.get('SITE_DIR', 'site')
CS_MAX, CD_MAX = 2.5, 360.0


def get(url, timeout=60):
    req = urllib.request.Request(url, headers={'User-Agent': 'windrova-currents'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def find_file():
    today = dt.datetime.now(dt.timezone.utc).date()
    for back in range(0, 3):
        d = (today - dt.timedelta(days=back)).strftime('%Y%m%d')
        xml = get(f'{BUCKET}/?list-type=2&prefix=rtofs.{d}/').decode()
        allk = re.findall(r'<Key>([^<]+)</Key>', xml)
        print(d, 'keys', len(allk), [k for k in allk if '2ds' in k][:12] or allk[:12])
        keys = [k for k in allk if re.search(r'2ds.*prog.*\.nc$', k)]
        if not keys:
            continue
        def hour(k):
            m = re.search(r'2ds_([fn])(\d{3})_prog', k)
            return (0 if m.group(1) == 'n' else 1, int(m.group(2))) if m else (9, 999)
        keys.sort(key=hour)
        nowc = [k for k in keys if hour(k)[0] == 0]
        fc = [k for k in keys if hour(k)[0] == 1]
        pick = nowc[-1] if nowc else fc[0]
        print('RTOFS files on', d, len(keys), '-> using', pick)
        return pick
    raise SystemExit('no RTOFS files found')


def main():
    key = find_file()
    path = '/tmp/rtofs.nc'
    with urllib.request.urlopen(urllib.request.Request(f'{BUCKET}/{key}', headers={'User-Agent': 'windrova'}), timeout=600) as r, open(path, 'wb') as f:
        while True:
            b = r.read(1 << 22)
            if not b:
                break
            f.write(b)
    print('downloaded', os.path.getsize(path) // 1e6, 'MB')
    from netCDF4 import Dataset
    from scipy.spatial import cKDTree
    ds = Dataset(path)
    names = list(ds.variables)
    un = next(n for n in names if n.lower() in ('u_velocity', 'u_barotropic_velocity', 'u'))
    vn = next(n for n in names if n.lower() in ('v_velocity', 'v_barotropic_velocity', 'v'))
    la = np.array(ds.variables['Latitude'][:]); lo = np.array(ds.variables['Longitude'][:])
    def surf(n):
        a = ds.variables[n][:]
        a = np.ma.filled(a.astype(np.float64), np.nan)
        while a.ndim > 2:
            a = a[0]
        return a
    u, v = surf(un), surf(vn)
    bad = ~np.isfinite(u) | ~np.isfinite(v) | (np.abs(u) > 10) | (np.abs(v) > 10)
    st = 3   # 1/12 deg -> 1/4 deg is plenty for a 0.5 deg map
    la, lo, u, v, bad = la[::st, ::st], lo[::st, ::st], u[::st, ::st], v[::st, ::st], bad[::st, ::st]
    ok = ~bad
    lat_r, lon_r = np.radians(la[ok]), np.radians(lo[ok] % 360)
    xyz = np.c_[np.cos(lat_r) * np.cos(lon_r), np.cos(lat_r) * np.sin(lon_r), np.sin(lat_r)]
    tree = cKDTree(xyz)
    glat = np.linspace(90, -90, NY); glon = np.arange(NX) * 0.5
    GL, GO = np.meshgrid(np.radians(glat), np.radians(glon), indexing='ij')
    q = np.c_[(np.cos(GL) * np.cos(GO)).ravel(), (np.cos(GL) * np.sin(GO)).ravel(), np.sin(GL).ravel()]
    dist, idx = tree.query(q, k=1)
    near = dist < np.radians(0.45)
    U = np.where(near, u[ok][idx], np.nan).reshape(NY, NX)
    V = np.where(near, v[ok][idx], np.nan).reshape(NY, NX)
    sea = np.isfinite(U)
    spd = np.hypot(np.nan_to_num(U), np.nan_to_num(V))
    frm = (np.degrees(np.arctan2(np.nan_to_num(U), np.nan_to_num(V))) + 180) % 360   # from-direction, like waves
    cs = np.where(sea, np.round(np.clip(spd, 0, CS_MAX) / CS_MAX * 254 + 1), 0).astype(np.uint8)
    cd = np.where(sea, np.round(frm / CD_MAX * 254 + 1), 0).astype(np.uint8)
    print('sea cells', int(sea.sum()), 'max speed', round(float(np.nanmax(spd)), 2), 'm/s')
    if sea.sum() < 50000:
        raise SystemExit('too few sea cells, something is off')

    meta_p = os.path.join(SITE, 'data', 'latest.json')
    meta = json.load(open(meta_p))
    out = os.path.join(SITE, meta['path'])
    os.makedirs(out, exist_ok=True)
    png_gray(os.path.join(out, 'cs_base.png'), cs); png_gray(os.path.join(out, 'cd_base.png'), cd)
    import shutil
    for s in meta['steps']:
        shutil.copyfile(os.path.join(out, 'cs_base.png'), os.path.join(out, f'cs_{s:03d}.png'))
        shutil.copyfile(os.path.join(out, 'cd_base.png'), os.path.join(out, f'cd_{s:03d}.png'))
    meta['vars'] = sorted(set(meta['vars']) | {'cs', 'cd'})
    meta.setdefault('ranges', {})['cs'] = [-CS_MAX / 254.0, CS_MAX]
    meta['ranges']['cd'] = [-CD_MAX / 254.0, CD_MAX]
    meta['currents'] = key.split('/')[-1]
    json.dump(meta, open(meta_p + '.tmp', 'w')); os.replace(meta_p + '.tmp', meta_p)
    print('currents written to', out)


if __name__ == '__main__':
    main()
