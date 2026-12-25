"""Hourly guard for the forecast workflow: print skip=yes when windrova.com already shows the newest complete GFS run.
GitHub drops many scheduled runs, so the workflow is scheduled every hour and this keeps the extra runs short."""
import json, sys, datetime as dt, urllib.request
AWS = 'https://noaa-gfs-bdp-pds.s3.amazonaws.com'
def ready(run):
    d, h = run[:8], run[8:]
    try:
        with urllib.request.urlopen(f'{AWS}/gfs.{d}/{h}/atmos/gfs.t{h}z.pgrb2full.0p50.f384.idx', timeout=30) as r:
            return b':PRMSL:' in r.read()
    except Exception:
        return False
now = dt.datetime.now(dt.timezone.utc)
base = now.replace(minute=0, second=0, microsecond=0, hour=now.hour - now.hour % 6)
newest = next((r for r in ((base - dt.timedelta(hours=6 * k)).strftime('%Y%m%d%H') for k in range(5)) if ready(r)), None)
try:
    published = json.load(open(sys.argv[1]))['run']
except Exception:
    published = None
print(f'newest GFS run {newest}, published {published}', file=sys.stderr)
print('skip=yes' if newest and newest == published else 'skip=no')
