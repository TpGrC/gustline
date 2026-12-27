"""Gustline data server.
Downloads the NOAA GFS 0.5-degree global forecast every 6 hours, turns each
weather variable into a small greyscale PNG grid, and serves the website
(site/ folder) plus that data on http://127.0.0.1:8765.
"""
import os, sys, json, time, zlib, struct, shutil, threading, datetime as dt
import urllib.request, urllib.error, traceback
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import numpy as np
import eccodes

ROOT = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(ROOT, 'site')
DATA = os.path.join(SITE, 'data')
PORT = 8765
STEPS = list(range(0, 121, 3)) + list(range(126, 241, 6)) + list(range(252, 385, 12))   # 3-hourly to day 5, 6-hourly to day 10, 12-hourly to day 16 (Premium after day 5)
NX, NY = 720, 361                         # 0.5 degree global grid
FILTER = 'https://nomads.ncep.noaa.gov/cgi-bin/filter_gfs_0p50.pl'
AWS = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com'          # NOAA Open Data on AWS (same files, much more reliable)
# idx search text for each of our variables (first match wins)
IDX_ATMOS = {'u': ':UGRD:10 m above ground:', 'v': ':VGRD:10 m above ground:', 't': ':TMP:2 m above ground:',
             'p': ':PRMSL:mean sea level:', 'c': ':TCDC:entire atmosphere', 'r': ':PRATE:surface:', 'g': ':GUST:surface:',
             'h': ':RH:2 m above ground:', 'k': ':CAPE:surface:', 'n': ':SNOD:surface:',
             # upper air (altitude levels): 850 hPa ~1.5 km, 500 hPa ~5.5 km, 250 hPa ~10 km (jet stream)
             'u8': ':UGRD:850 mb:', 'v8': ':VGRD:850 mb:', 't8': ':TMP:850 mb:',
             'u5': ':UGRD:500 mb:', 'v5': ':VGRD:500 mb:', 't5': ':TMP:500 mb:',
             'u2': ':UGRD:250 mb:', 'v2': ':VGRD:250 mb:',
             # extra surface layers: visibility (m), freezing level height (m), dew point (K)
             'vis': ':VIS:surface:', 'fz': ':HGT:0C isotherm:', 'dp': ':DPT:2 m above ground:',
             # helpers for thermals: boundary-layer height (m) and surface sensible heat flux (W/m2, upward +)
             'hpbl': ':HPBL:surface:', 'shf': ':SHTFL:surface:',
             # helper for the UV index: total column ozone (Dobson units)
             'o3': ':TOZNE:',
             # helper for new snow: categorical snow (1 = the precipitation falls as snow)
             'csn': ':CSNOW:surface:',
             # helpers for the precipitation type layer: categorical rain, freezing rain, ice pellets (1 = yes)
             'crn': ':CRAIN:surface:', 'cfz': ':CFRZR:surface:', 'cip': ':CICEP:surface:',
             # cloud cover by height: low (below ~2 km), middle (~2-7 km), high (above ~7 km), %
             'lc': ':LCDC:low cloud layer:', 'mc': ':MCDC:middle cloud layer:', 'hc': ':HCDC:high cloud layer:',
             # soil moisture of the top 10 cm (volumetric fraction m3/m3) and the land mask (1 = land) for it
             'soilw': ':SOILW:0-0.1 m below ground:', 'lnd': ':LAND:surface:'}
IDX_WAVE = {'w': ':HTSGW:surface:', 'wd': ':DIRPW:surface:', 'wp': ':PERPW:surface:',
            # primary swell partition (height m, mean period s, direction it comes from) and wind sea (height, direction)
            'sw': ':SWELL:1 in sequence:', 'sp': ':SWPER:1 in sequence:', 'sd': ':SWDIR:1 in sequence:',
            'ww': ':WVHGT:surface:', 'wwd': ':WVDIR:surface:'}
SM_MAX = 60.0     # soil moisture, % volume; stored as 1..255 over land, 0 = sea / land ice / no data
WAVE_MAX = {'w': 15.0, 'wd': 360.0, 'wp': 25.0, 'sw': 15.0, 'sp': 25.0, 'sd': 360.0, 'ww': 15.0, 'wwd': 360.0}     # stored as 1..255 over sea, 0 = land
QUERY = ('var_UGRD=on&var_VGRD=on&var_TMP=on&var_PRMSL=on&var_TCDC=on&var_PRATE=on&var_GUST=on'
         '&var_RH=on&var_CAPE=on&var_SNOD=on'
         '&lev_10_m_above_ground=on&lev_2_m_above_ground=on&lev_mean_sea_level=on'
         '&lev_entire_atmosphere=on&lev_surface=on')
# our name -> GRIB shortName
WANT = {'u': '10u', 'v': '10v', 't': '2t', 'p': 'prmsl', 'c': 'tcc', 'r': 'prate', 'g': 'gust',
        'h': '2r', 'k': 'cape', 'n': 'sde'}
RANGES = {'u': (-50, 50), 'v': (-50, 50), 't': (-60, 50), 'p': (950, 1060), 'c': (0, 100), 'g': (0, 60),
          'h': (0, 100), 'k': (0, 4000), 'vis': (0, 24000), 'fz': (0, 6000), 'dp': (-50, 35),
          'th': (0, 6), 'bl': (0, 5000), 'cb': (0, 5000), 'fl': (-60, 50), 'wc': (-60, 50), 'uv': (0, 16),
          'lc': (0, 100), 'mc': (0, 100), 'hc': (0, 100), 'pt': (0, 5), 'gx': (0, 30),
          'sm': (-SM_MAX / 254.0, SM_MAX)}
RANGES.update({k: (-m / 254.0, m) for k, m in WAVE_MAX.items()})
RANGES.update({'u8': (-60, 60), 'v8': (-60, 60), 'u5': (-90, 90), 'v5': (-90, 90), 'u2': (-110, 110), 'v2': (-110, 110),
               't8': (-50, 40), 't5': (-70, 10)})
UPPER = ['u8', 'v8', 't8', 'u5', 'v5', 't5', 'u2', 'v2']   # so that stored 1 -> 0 and 255 -> max
ALLVARS = list(WANT) + list(IDX_WAVE) + UPPER + ['vis', 'fz', 'dp', 'th', 'bl', 'cb', 'fl', 'wc', 'uv', 'lc', 'mc', 'hc', 'pt', 'sm', 'gx']
LOG = lambda *a: print(time.strftime('%H:%M:%S'), *a, flush=True)
state = {'busy': False, 'status': 'starting'}


def png_gray(path, img):
    h, w = img.shape
    raw = b''.join(b'\x00' + img[i].tobytes() for i in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(data)


def http_get(url, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Gustline/1.0 (personal weather map)'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            LOG('  retry', k + 1, 'after error:', e)
            time.sleep(5 * (k + 1))
    raise RuntimeError('download failed: ' + url)


def url_for(run, step, query=QUERY):
    d, h = run[:8], run[8:]
    return f'{FILTER}?dir=%2Fgfs.{d}%2F{h}%2Fatmos&file=gfs.t{h}z.pgrb2full.0p50.f{step:03d}&{query}'


def aws_path(run, step, kind):
    d, h = run[:8], run[8:]
    if kind == 'wave':
        return f'{AWS}/gfs.{d}/{h}/wave/gridded/gfswave.t{h}z.global.0p25.f{step:03d}.grib2'
    return f'{AWS}/gfs.{d}/{h}/atmos/gfs.t{h}z.pgrb2full.0p50.f{step:03d}'


def run_ready(run):
    """A run is ready when its last forecast step exists (AWS first, then NOMADS)."""
    try:
        idx = http_get(aws_path(run, STEPS[-1], 'atmos') + '.idx', tries=1)
        if b':PRMSL:' in idx:
            return True
    except Exception:
        pass
    try:
        b = http_get(url_for(run, STEPS[-1], 'var_PRMSL=on&lev_mean_sea_level=on'), tries=1)
        return b[:4] == b'GRIB'
    except Exception:
        return False


def http_range(url, start, end, tries=4):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'Windrova/1.0 (weather map)',
                                                       'Range': f'bytes={start}-{end}'})
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as e:
            LOG('  range retry', k + 1, e)
            time.sleep(3 * (k + 1))
    raise RuntimeError('range download failed: ' + url)


def grib_values(msg):
    h = eccodes.codes_new_from_message(msg)
    try:
        ni, nj = eccodes.codes_get(h, 'Ni'), eccodes.codes_get(h, 'Nj')
        vals = eccodes.codes_get_values(h).reshape(nj, ni)
        miss = eccodes.codes_get(h, 'missingValue')
        if eccodes.codes_get(h, 'jScansPositively'):
            vals = vals[::-1]
        vals = np.where(vals == miss, np.nan, vals)
        return vals
    finally:
        eccodes.codes_release(h)


def fetch_aws(run, step, kind, wanted):
    """Download only the GRIB messages we need, using the .idx byte offsets."""
    url = aws_path(run, step, kind)
    lines = http_get(url + '.idx').decode().splitlines()
    offs = [(int(l.split(':')[1]), l) for l in lines if l.count(':') > 3]
    out = {}
    for name, key in wanted.items():
        for n, (start, line) in enumerate(offs):
            if key in line:
                end = offs[n + 1][0] - 1 if n + 1 < len(offs) else ''
                out[name] = grib_values(http_range(url, start, end))
                break
    return out


def newest_run():
    now = dt.datetime.now(dt.timezone.utc)
    base = now.replace(minute=0, second=0, microsecond=0, hour=now.hour - now.hour % 6)
    for k in range(0, 5):
        r = (base - dt.timedelta(hours=6 * k)).strftime('%Y%m%d%H')
        if run_ready(r):
            return r
    return None


def decode(blob):
    """Split a GRIB2 file into messages in memory and pick the fields we need."""
    out = {}
    pos = 0
    while True:
        pos = blob.find(b'GRIB', pos)
        if pos < 0:
            break
        length = struct.unpack('>Q', blob[pos + 8:pos + 16])[0]
        msg = blob[pos:pos + length]
        pos += length
        h = eccodes.codes_new_from_message(msg)
        try:
            sn = eccodes.codes_get(h, 'shortName')
            for name, want in WANT.items():
                if name in out or sn != want:
                    continue
                ni, nj = eccodes.codes_get(h, 'Ni'), eccodes.codes_get(h, 'Nj')
                vals = eccodes.codes_get_values(h).reshape(nj, ni)
                if eccodes.codes_get(h, 'jScansPositively'):
                    vals = vals[::-1]
                out[name] = vals
        finally:
            eccodes.codes_release(h)
    return out


def encode(name, a):
    if name in WAVE_MAX:
        a = a[::2, ::2] if a.shape == (721, 1440) else a        # 0.25 deg -> our 0.5 deg grid
        sea = ~np.isnan(a)
        q = np.round(np.clip(np.nan_to_num(a), 0, WAVE_MAX[name]) / WAVE_MAX[name] * 254 + 1)
        return np.where(sea, q, 0).astype(np.uint8)
    if name == 'sm':
        ok = np.isfinite(a)
        q = np.round(np.clip(np.nan_to_num(a), 0, SM_MAX) / SM_MAX * 254 + 1)
        return np.where(ok, q, 0).astype(np.uint8)
    a = np.nan_to_num(a)
    if name in ('t', 't8', 't5', 'dp'):
        a = a - 273.15
    elif name == 'p':
        a = a / 100.0
    elif name == 'r':
        mmh = np.clip(a * 3600.0, 0, 64)
        return np.round(np.sqrt(mmh) / 8.0 * 255).astype(np.uint8)
    elif name == 'n':
        m = np.where(a > 1000, 0, a)
        m = np.clip(m, 0, 4)
        return np.round(np.sqrt(m) / 2.0 * 255).astype(np.uint8)
    lo, hi = RANGES[name]
    return np.round((np.clip(a, lo, hi) - lo) / (hi - lo) * 255).astype(np.uint8)


def derive(f, valid=None):
    """Thermals and cloud base from GFS fields (all in SI units, temperatures in K).
    bl = boundary-layer height above ground (thermal tops), m
    th = convective velocity scale w* = (g/T * H/(rho*cp) * zi)^(1/3), a standard estimate of thermal climb strength, m/s
    cb = cumulus cloud base above ground from the dew-point spread (LCL ~ 125 m per degree C), m"""
    t, dp, zi, hf = f.get('t'), f.get('dp'), f.get('hpbl'), f.get('shf')
    if zi is not None:
        f['bl'] = np.clip(np.nan_to_num(zi), 0, 5000)
        if hf is not None and t is not None:
            h = np.clip(np.nan_to_num(hf), 0, None)
            T = np.where(np.nan_to_num(t) > 150, t, 288.0)
            f['th'] = np.cbrt(9.81 / T * h / (1.2 * 1005.0) * f['bl'])
    # soil moisture 0-10 cm in % volume, only over land (GFS uses 1.0 over water and land ice)
    sw, ln = f.get('soilw'), f.get('lnd')
    if sw is not None:
        ok = np.isfinite(sw) & (sw >= 0) & (sw < 0.99)
        if ln is not None and ln.shape == sw.shape:
            ok &= np.nan_to_num(ln) > 0.5
        f['sm'] = np.where(ok, sw * 100.0, np.nan)
    if t is not None and dp is not None:
        f['cb'] = np.clip(125.0 * (np.nan_to_num(t) - np.nan_to_num(dp)), 0, 5000)
    # wind chill (Environment Canada / NWS 2001 formula, T <= 10 C and wind > 4.8 km/h, else air temperature)
    # and feels-like = wind chill when cold, NWS heat index (Rothfusz, uses RH) when T >= 26.7 C, else air temperature; all in C
    u, v, rh = f.get('u'), f.get('v'), f.get('h')
    if t is not None and u is not None and v is not None:
        tc = np.nan_to_num(t) - 273.15
        V = np.hypot(np.nan_to_num(u), np.nan_to_num(v)) * 3.6
        vp = np.power(np.maximum(V, 0.0), 0.16)
        wcv = 13.12 + 0.6215 * tc - 11.37 * vp + 0.3965 * tc * vp
        cold = (tc <= 10) & (V > 4.8)
        f['wc'] = np.where(cold, np.minimum(wcv, tc), tc)
        fl = f['wc'].copy()
        if rh is not None:
            R = np.clip(np.nan_to_num(rh), 0, 100)
            T = tc * 9 / 5 + 32
            hi = (-42.379 + 2.04901523 * T + 10.14333127 * R - .22475541 * T * R - .00683783 * T * T
                  - .05481717 * R * R + .00122874 * T * T * R + .00085282 * T * R * R - .00000199 * T * T * R * R)
            simple = 0.5 * (T + 61.0 + (T - 68.0) * 1.2 + R * 0.094)
            hi = np.where(simple < 80, simple, hi)
            hot = tc >= 26.7
            fl = np.where(hot, np.maximum((hi - 32) * 5 / 9, tc), fl)
        f['fl'] = fl
    # gustiness: how much the gusts exceed the mean 10 m wind (GFS GUST minus 10 m wind speed), m/s, never below 0
    g = f.get('g')
    if g is not None and u is not None and v is not None and g.shape == u.shape == v.shape:
        f['gx'] = np.clip(np.nan_to_num(g) - np.hypot(np.nan_to_num(u), np.nan_to_num(v)), 0, 30)
    # precipitation type from the GFS categorical flags where it precipitates (>= 0.1 mm/h):
    # 0 none, 1 rain, 2 snow, 3 freezing rain, 4 ice pellets, 5 rain and snow; freezing rain wins, then ice pellets
    cr, cs, cz, ci, pr = f.get('crn'), f.get('csn'), f.get('cfz'), f.get('cip'), f.get('r')
    if any(x is not None for x in (cr, cs, cz, ci)):
        z = np.zeros((NY, NX), bool)
        flag = lambda a: (np.nan_to_num(a) > 0.5) if a is not None and a.shape == (NY, NX) else z
        R, Sn, Z, I = flag(cr), flag(cs), flag(cz), flag(ci)
        wet = (np.nan_to_num(pr) * 3600.0 >= 0.1) if pr is not None and pr.shape == (NY, NX) else (R | Sn | Z | I)
        pt = np.where(R, 1, 0)
        pt = np.where(Sn, 2, pt)
        pt = np.where(R & Sn, 5, pt)
        pt = np.where(I, 4, pt)
        pt = np.where(Z, 3, pt)
        f['pt'] = np.where(wet, pt, 0).astype(np.float64)
    # UV index estimate: clear-sky UVI = 12.5 * mu0^2.42 * (ozone/300 DU)^-1.23 (Madronich 2007 parametrisation),
    # mu0 = cosine of the solar zenith angle at the step's valid time, times a cloud factor 1 - 0.56 * cloud fraction
    if valid is not None:
        ny, nx = NY, NX
        lat = np.radians(90.0 - 0.5 * np.arange(ny))[:, None]
        lon = 0.5 * np.arange(nx)[None, :]
        doy = valid.timetuple().tm_yday
        g = 2 * np.pi / 365.0 * (doy - 1 + (valid.hour - 12) / 24.0)
        decl = (0.006918 - 0.399912 * np.cos(g) + 0.070257 * np.sin(g) - 0.006758 * np.cos(2 * g)
                + 0.000907 * np.sin(2 * g) - 0.002697 * np.cos(3 * g) + 0.00148 * np.sin(3 * g))
        eqt = 229.18 * (0.000075 + 0.001868 * np.cos(g) - 0.032077 * np.sin(g) - 0.014615 * np.cos(2 * g) - 0.040849 * np.sin(2 * g))
        tst = valid.hour * 60 + valid.minute + eqt + 4 * lon                       # true solar time, minutes
        ha = np.radians(tst / 4.0 - 180.0)
        mu = np.sin(lat) * np.sin(decl) + np.cos(lat) * np.cos(decl) * np.cos(ha)
        mu = np.clip(mu, 0, 1)
        o3 = f.get('o3')
        oz = np.where(np.nan_to_num(o3) > 100, np.nan_to_num(o3), 300.0) if o3 is not None and o3.shape == (ny, nx) else 300.0
        uvi = 12.5 * np.power(mu, 2.42) * np.power(oz / 300.0, -1.23)
        c = f.get('c')
        if c is not None and c.shape == (ny, nx):
            uvi = uvi * (1 - 0.56 * np.clip(np.nan_to_num(c), 0, 100) / 100.0)
        f['uv'] = np.clip(uvi, 0, 16)


def build(run):
    state['busy'] = True
    out_dir = os.path.join(DATA, run)
    tmp_dir = out_dir + '.part'
    shutil.rmtree(tmp_dir, ignore_errors=True)
    os.makedirs(tmp_dir)
    LOG('Building GFS run', run)
    from concurrent.futures import ThreadPoolExecutor

    rq = {}
    sq = {}   # snowfall rate per step, mm of water per hour (precipitation rate where GFS says it falls as snow)

    def one_step(s):
        try:
            f = fetch_aws(run, s, 'atmos', IDX_ATMOS)
            src = 'aws'
        except Exception as e:
            LOG(f'  f{s:03d} AWS atmos failed ({e}), trying NOMADS')
            f = decode(http_get(url_for(run, s))); src = 'nomads'
        try:
            f.update(fetch_aws(run, s, 'wave', IDX_WAVE))
        except Exception as e:
            LOG(f'  f{s:03d} waves unavailable ({e})')
        derive(f, dt.datetime.strptime(run, '%Y%m%d%H') + dt.timedelta(hours=s))
        for name in ALLVARS:
            arr = f.get(name)
            img = encode(name, arr) if arr is not None else np.zeros((NY, NX), np.uint8)
            if img.shape != (NY, NX):
                raise RuntimeError(f'unexpected grid {name} {img.shape}')
            png_gray(os.path.join(tmp_dir, f'{name}_{s:03d}.png'), img)
            if name == 'r':
                rq[s] = img
        try:
            pr = f.get('r')
            if pr is not None and pr.shape == (NY, NX):
                cs = f.get('csn')
                if cs is not None and cs.shape == (NY, NX):
                    is_snow = np.nan_to_num(cs) > 0.5
                else:
                    tt = f.get('t')
                    is_snow = (np.nan_to_num(tt) > 150) & (np.nan_to_num(tt) <= 274.15) if tt is not None else np.zeros((NY, NX), bool)
                sq[s] = np.where(is_snow, np.clip(np.nan_to_num(pr) * 3600.0, 0, 64), 0).astype(np.float32)
        except Exception as e:
            LOG(f'  f{s:03d} snowfall rate failed ({e})')
        LOG(f'  step f{s:03d} ok via {src} ({", ".join(sorted(f))})')

    with ThreadPoolExecutor(6) as ex:
        list(ex.map(one_step, STEPS))
    # accumulated rain since the forecast start (mm), sqrt-encoded up to 400 mm -> ra_XXX.png
    try:
        tot = np.zeros((NY, NX), np.float64); prev = None
        for s in STEPS:
            q = rq.get(s)
            if prev is not None and q is not None:
                tot += (q.astype(np.float64) / 255 * 8) ** 2 * (s - prev)
            prev = s
            png_gray(os.path.join(tmp_dir, f'ra_{s:03d}.png'), np.round(np.sqrt(np.clip(tot, 0, 400)) / 20 * 255).astype(np.uint8))
        has_ra = True
    except Exception as e:
        LOG('  rain accumulation failed', e); has_ra = False
    # new snow since the forecast start (cm), 10:1 snow-to-water ratio (1 mm of water = 1 cm of snow), sqrt-encoded up to 256 cm -> ns_XXX.png
    try:
        has_ns = len(sq) > len(STEPS) // 2
        tot = np.zeros((NY, NX), np.float64); prev = None
        for s in STEPS:
            q = sq.get(s)
            if prev is not None and q is not None:
                tot += q.astype(np.float64) * (s - prev)
            prev = s
            png_gray(os.path.join(tmp_dir, f'ns_{s:03d}.png'), np.round(np.sqrt(np.clip(tot, 0, 256)) / 16 * 255).astype(np.uint8))
    except Exception as e:
        LOG('  new snow accumulation failed', e); has_ns = False
    shutil.rmtree(out_dir, ignore_errors=True)
    os.replace(tmp_dir, out_dir)
    run_time = dt.datetime.strptime(run, '%Y%m%d%H').replace(tzinfo=dt.timezone.utc)
    meta = {'run': run, 'runTime': int(run_time.timestamp()), 'steps': STEPS, 'nx': NX, 'ny': NY,
            'model': 'GFS 0.5°', 'path': f'data/{run}/', 'ranges': RANGES, 'rain': 'sqrt8', 'snow': 'sqrt2',
            'vars': sorted(ALLVARS + (['ra'] if has_ra else []) + (['ns'] if has_ns else [])), 'waves': True}
    tmpm = os.path.join(DATA, 'latest.json.tmp')
    with open(tmpm, 'w') as fh:
        json.dump(meta, fh)
    os.replace(tmpm, os.path.join(DATA, 'latest.json'))
    for d in os.listdir(DATA):
        p = os.path.join(DATA, d)
        if os.path.isdir(p) and d not in (run, 'ecmwf', 'gem', 'icon'):
            shutil.rmtree(p, ignore_errors=True)
    LOG('Run', run, 'is live')
    state['busy'] = False


def current_run():
    try:
        with open(os.path.join(DATA, 'latest.json')) as fh:
            return json.load(fh)['run']
    except Exception:
        return None


def has_all_vars():
    try:
        with open(os.path.join(DATA, 'latest.json')) as fh:
            m = json.load(fh)
        return sorted(m.get('vars', [])) == sorted(ALLVARS) and m.get('steps') == STEPS
    except Exception:
        return False


def updater():
    while True:
        try:
            r = newest_run()
            if r and (r != current_run() or not has_all_vars()):
                build(r)
            state['status'] = 'live ' + str(current_run())
        except Exception:
            state['busy'] = False
            state['status'] = 'error, retrying soon'
            traceback.print_exc()
        time.sleep(20 * 60)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=SITE, **k)

    def end_headers(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        p = self.path.split('?')[0]
        if p.endswith('.png'):
            self.send_header('Cache-Control', 'public, max-age=86400')
        else:
            self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *a):
        pass


if __name__ == '__main__' and '--build-once' in sys.argv:
    os.makedirs(DATA, exist_ok=True)
    r = newest_run()
    if not r:
        sys.exit('No complete GFS run found')
    build(r)
    sys.exit(0)

if __name__ == '__main__':
    os.makedirs(DATA, exist_ok=True)
    threading.Thread(target=updater, daemon=True).start()
    LOG(f'Gustline serving {SITE} on http://127.0.0.1:{PORT}')
    ThreadingHTTPServer(('127.0.0.1', PORT), Handler).serve_forever()
