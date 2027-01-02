# Tells Bing, Yandex, Seznam and Naver (IndexNow) about new or changed pages. Run by GitHub Actions on push.
import json, re, sys, urllib.request
KEY = '586c073e5d1d5e73d8c33b678424850d'
if 'news' in sys.argv:   # after every forecast update: only the weather news pages that are new or changed
    try: urls = re.findall(r'<loc>([^<]+)</loc>', open('site/sitemap-news.xml', encoding='utf-8').read())
    except OSError: urls = []
    urls += ['https://windrova.com/news/', 'https://windrova.com/el/kairos/']
else:
    urls = re.findall(r'<loc>([^<]+)</loc>', open('site/sitemap.xml', encoding='utf-8').read())
urls = [u for u in urls if '/weather/' not in u or u.endswith('/weather/')]  # spots, widget, home; city pages change daily anyway
try: urls += [] if 'news' in sys.argv else re.findall(r'<loc>([^<]+)</loc>', open('site/sitemap-places.xml', encoding='utf-8').read())  # beach/port/village pages
except OSError: pass
urls = list(dict.fromkeys(urls))
for i in range(0, len(urls), 10000):
    part = urls[i:i + 10000]
    body = json.dumps({'host': 'windrova.com', 'key': KEY, 'keyLocation': f'https://windrova.com/{KEY}.txt', 'urlList': part}).encode()
    req = urllib.request.Request('https://api.indexnow.org/indexnow', data=body, headers={'Content-Type': 'application/json; charset=utf-8'})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: print('IndexNow', r.status, len(part), 'urls')
    except Exception as e: print('IndexNow failed (not critical):', e)
