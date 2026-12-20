# Tells Bing, Yandex, Seznam and Naver (IndexNow) about new or changed pages. Run by GitHub Actions on push.
import json, re, sys, urllib.request
KEY = '586c073e5d1d5e73d8c33b678424850d'
urls = re.findall(r'<loc>([^<]+)</loc>', open('site/sitemap.xml', encoding='utf-8').read())
urls = [u for u in urls if '/weather/' not in u or u.endswith('/weather/')][:10000]  # spots, widget, home; city pages change daily anyway
body = json.dumps({'host': 'windrova.com', 'key': KEY, 'keyLocation': f'https://windrova.com/{KEY}.txt', 'urlList': urls}).encode()
req = urllib.request.Request('https://api.indexnow.org/indexnow', data=body, headers={'Content-Type': 'application/json; charset=utf-8'})
try:
    with urllib.request.urlopen(req, timeout=30) as r: print('IndexNow', r.status, len(urls), 'urls')
except Exception as e: print('IndexNow failed (not critical):', e)
