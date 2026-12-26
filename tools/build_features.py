# Builds /features/ (English) and /el/features/ (Greek). Run: python3 tools/build_features.py
import os, json
SITE = os.path.join(os.path.dirname(__file__), '..', 'site')
CSS = """:root{color-scheme:dark}body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d1117;color:#e9eef3}
a{color:#4da3ff}header{display:flex;align-items:center;gap:10px;padding:14px 18px;border-bottom:1px solid rgba(255,255,255,.08)}header a{color:#fff;text-decoration:none;font-weight:700}
main{max-width:860px;margin:0 auto;padding:22px 18px 40px}h1{font-size:30px;margin:6px 0 6px;letter-spacing:-.02em}.sub{color:#93a0ad;margin:0 0 18px;line-height:1.5}
.nums{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:18px 0}.nums div{background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:14px}.nums b{display:block;font-size:30px;color:#4da3ff}
h2{font-size:19px;margin:28px 0 10px}ul{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;list-style:none;padding:0}li{background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);border-radius:12px;padding:10px 12px;line-height:1.4;font-size:14px}li b{display:block;color:#fff}
.p{display:inline-block;font-size:11px;background:#e0892a;color:#1a1200;border-radius:6px;padding:1px 6px;margin-left:6px;font-weight:700;vertical-align:middle}
.cta{display:inline-flex;background:linear-gradient(135deg,#4da3ff,#2f6df0);color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:12px;margin:6px 8px 6px 0}
footer{color:#7d8894;font-size:12px;text-align:center;padding:24px 18px}"""
T = {
 'en': dict(title='Windrova features: every model, layer and tool', desc='Everything in Windrova: 6 weather models (ECMWF, GFS, ICON, ICON-EU, AROME, GEM), 30 map layers, live stations, radar, lightning, smart forecast, alerts, route weather and more. Free, no login, no ads.',
  h1='Everything Windrova can do', sub='A fast global weather map. Free to use, no login, no ads. Premium adds the long range, the extra layers and pro tools.',
  nums=[('6','weather models'),('30','map layers'),('8','live overlays'),('16','days of forecast'),('5,000+','live airport stations'),('1940','weather history from')],
  open='Open the map', prem='Premium', back='windrova.com',
  secs=[('Weather models',[('ECMWF','Europe\'s global model, the reference worldwide',0),('GFS','US global model, up to 16 days',0),('ICON','German global model',0),('ICON-EU','7 km high resolution for all of Europe',0),('AROME','1.3 km very high resolution for France and nearby',0),('GEM','Canadian global model',0),('Compare models','All models side by side for any place',1)]),
   ('Map layers',[('Wind & gusts','Animated particles, surface and altitude levels',0),('Temperature, feels like, wind chill','',0),('Rain, rain total, live radar','',0),('Clouds, cloud base, visibility','',0),('Pressure & isobars, humidity, dew point','',0),('Thunderstorms, snow depth, new snow, freezing level','',0),('Thermals','Climb strength for paragliding and gliding',0),('UV index','',0),('Satellite','',1),('Waves, wave period','',1),('Ocean currents','NOAA RTOFS',1),('Sea temperature & anomaly','',0),('Smoke, dust & air quality','',0)]),
   ('Live overlays',[('Live stations','5,000+ airports and 800 ocean buoys: real wind, waves, temp',0),('User reports','Thermals, hail, fog… reported by people on the spot',0),('Weather warnings','',0),('Lightning','',0),('Earthquakes','',0),('Wildfires','',0),('Volcanoes','',0),('Aurora','',0)]),
   ('For any place on the map',[('Smart summary','One plain sentence: what the day will be like',0),('Windrova Smart forecast','All models blended, weighted by how well each did at the nearest live station in the last 48 h; range band, agree / disagree, confidence %',0),('Hourly table','Every hour, 2 days free, 16 days with Premium',0),('Best time for your activity','Kite, windsurf, sailing, fishing, cycling, hiking, paragliding…',0),('Tides, sea temperature and currents','',0),('Last 7 days','',0),('Weather on any past date','Back to 1940',1),('Spraying window & frost','For farmers',1),('Solar PV output','Expected kWh for your panels',1),('Share with a live preview','Looks great on WhatsApp, Viber, Telegram, X',0)]),
   ('Tools',[('Spot alerts by email','“Tell me when wind at my spot is above 18 kt on the weekend”',0),('Boat route weather','Wind and waves at every point, at the hour you pass',1),('AI answers','Ask about the weather in plain words',0),('Free embed widget','Put a live Windrova map or spot widget on your site',0),('Spot pages','300+ kite, windsurf, surf and sailing spots with GO / NO GO',0),('Install as an app','Android, iPhone, computer',0),('Units & 10+ languages','kt, m/s, km/h, mph, Beaufort, °C/°F',0)])]),
 'el': dict(title='Windrova: όλα τα μοντέλα, layers και εργαλεία', desc='Όλα όσα έχει το Windrova: 6 μοντέλα καιρού (ECMWF, GFS, ICON, ICON-EU, AROME, GEM), 30 layers, ζωντανοί σταθμοί, ραντάρ, κεραυνοί, έξυπνη πρόγνωση, ειδοποιήσεις και άλλα. Δωρεάν, χωρίς λογαριασμό, χωρίς διαφημίσεις.',
  h1='Όλα όσα κάνει το Windrova', sub='Γρήγορος παγκόσμιος χάρτης καιρού. Δωρεάν, χωρίς λογαριασμό, χωρίς διαφημίσεις. Το Premium προσθέτει μεγαλύτερη πρόγνωση, extra layers και επαγγελματικά εργαλεία.',
  nums=[('6','μοντέλα καιρού'),('30','layers χάρτη'),('8','ζωντανά επίπεδα'),('16','ημέρες πρόγνωση'),('5.000+','ζωντανοί σταθμοί'),('1940','ιστορικό από το')],
  open='Άνοιξε τον χάρτη', prem='Premium', back='windrova.com',
  secs=[('Μοντέλα καιρού',[('ECMWF','Το ευρωπαϊκό μοντέλο, σημείο αναφοράς',0),('GFS','Αμερικανικό, έως 16 ημέρες',0),('ICON','Γερμανικό παγκόσμιο',0),('ICON-EU','7 χλμ. ανάλυση για όλη την Ευρώπη',0),('AROME','1,3 χλμ. για Γαλλία και γύρω',0),('GEM','Καναδικό παγκόσμιο',0),('Σύγκριση μοντέλων','Όλα μαζί για κάθε σημείο',1)]),
   ('Layers χάρτη',[('Άνεμος & ριπές','Κινούμενα σωματίδια, επιφάνεια και ύψος',0),('Θερμοκρασία, αισθητή, ψύχρα ανέμου','',0),('Βροχή, σύνολο βροχής, ζωντανό ραντάρ','',0),('Σύννεφα, βάση νεφών, ορατότητα','',0),('Πίεση & ισοβαρείς, υγρασία, σημείο δρόσου','',0),('Καταιγίδες, χιόνι, νέο χιόνι, ισόθερμη 0°','',0),('Θερμικά','Για αλεξίπτωτο πλαγιάς',0),('Δείκτης UV','',0),('Δορυφόρος','',1),('Κύμα, περίοδος κύματος','',1),('Θαλάσσια ρεύματα','NOAA RTOFS',1),('Θερμοκρασία θάλασσας & απόκλιση','',0),('Καπνός, σκόνη, ποιότητα αέρα','',0)]),
   ('Ζωντανά επίπεδα',[('Ζωντανοί σταθμοί','5.000+ αεροδρόμια και 800 σημαδούρες: πραγματικός αέρας, κύμα, θερμοκρασία',0),('Αναφορές χρηστών','Θερμικά, χαλάζι, ομίχλη… από ανθρώπους εκεί',0),('Προειδοποιήσεις','',0),('Κεραυνοί','',0),('Σεισμοί','',0),('Φωτιές','',0),('Ηφαίστεια','',0),('Σέλας','',0)]),
   ('Για κάθε σημείο του χάρτη',[('Έξυπνη σύνοψη','Μία απλή πρόταση για το πώς θα είναι η μέρα',0),('Έξυπνη πρόγνωση Windrova','Συνδυασμός όλων των μοντέλων, με βάρος ανάλογα με το πόσο πέτυχε το καθένα στον κοντινότερο ζωντανό σταθμό τις τελευταίες 48 ώρες· εύρος, συμφωνία / διαφωνία, σιγουριά %',0),('Ωριαίος πίνακας','Κάθε ώρα, 2 ημέρες δωρεάν, 16 με Premium',0),('Καλύτερη ώρα για τη δραστηριότητά σου','Kite, windsurf, ιστιοπλοΐα, ψάρεμα, ποδήλατο, πεζοπορία…',0),('Παλίρροια, θερμοκρασία θάλασσας, ρεύματα','',0),('Τελευταίες 7 ημέρες','',0),('Καιρός σε οποιαδήποτε παλιά ημερομηνία','Από το 1940',1),('Παράθυρο ψεκασμού & παγετός','Για αγρότες',1),('Παραγωγή φωτοβολταϊκών','kWh για τα πάνελ σου',1),('Κοινοποίηση με προεπισκόπηση','Ωραία εμφάνιση σε Viber, WhatsApp, Messenger',0)]),
   ('Εργαλεία',[('Ειδοποιήσεις για σημείο με email','«Πες μου όταν ο αέρας περάσει τους 18 κόμβους το Σαββατοκύριακο»',0),('Καιρός διαδρομής σκάφους','Άνεμος και κύμα σε κάθε σημείο, την ώρα που περνάς',1),('Απαντήσεις AI','Ρώτα για τον καιρό με απλά λόγια',0),('Δωρεάν widget','Βάλε ζωντανό χάρτη Windrova στο site σου',0),('Σελίδες spots','300+ spots με GO / NO GO',0),('Εγκατάσταση σαν εφαρμογή','Android, iPhone, υπολογιστής',0),('Μονάδες & 10+ γλώσσες','kt, m/s, km/h, mph, μποφόρ, °C/°F',0)])]),
}
from features_i18n import T as X
for L, x in X.items():
    x['secs'] = [(h, [(n, d, T['en']['secs'][si][1][ii][2]) for ii, (n, d) in enumerate(items)]) for si, (h, items) in enumerate(x['secs'])]
    T[L] = x
LANGS = list(T.keys())
for L, t in T.items():
    pre = '' if L == 'en' else L + '/'
    url = f'https://windrova.com/{pre}features/'
    alt = ''.join(f'<link rel="alternate" hreflang="{l}" href="https://windrova.com/{"" if l == "en" else l + "/"}features/">' for l in LANGS) + '<link rel="alternate" hreflang="x-default" href="https://windrova.com/features/">'
    secs = ''.join(f'<h2>{h}</h2><ul>' + ''.join(f'<li><b>{n}{"<span class=p>" + t["prem"] + "</span>" if p else ""}</b>{d}</li>' for n, d, p in items) + '</ul>' for h, items in t['secs'])
    nums = ''.join(f'<div><b>{a}</b>{b}</div>' for a, b in t['nums'])
    ld = json.dumps({'@context': 'https://schema.org', '@type': 'SoftwareApplication', 'name': 'Windrova', 'applicationCategory': 'WeatherApplication', 'operatingSystem': 'Web, Android, iOS', 'url': 'https://windrova.com/', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'}, 'featureList': [n for _, items in t['secs'] for n, _, _ in items]}, ensure_ascii=False)
    html = f'''<!DOCTYPE html><html lang="{L}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{t["title"]} | Windrova</title><meta name="description" content="{t["desc"]}"><link rel="canonical" href="{url}">{alt}
<meta property="og:title" content="{t["title"]}"><meta property="og:description" content="{t["desc"]}"><meta property="og:image" content="https://windrova.com/og-image.png"><meta property="og:url" content="{url}"><link rel="icon" href="/favicon.ico">
<script type="application/ld+json">{ld}</script><style>{CSS}</style></head><body><header><a href="/">🌬️ Windrova</a></header><main><h1>{t["h1"]}</h1><p class="sub">{t["sub"]}</p><a class="cta" href="/">{t["open"]} →</a>
<div class="nums">{nums}</div>{secs}<p style="margin-top:26px"><a class="cta" href="/">{t["open"]} →</a> <a href="/windy-alternative/">Windy alternative</a> · <a href="/embed/">Widget</a> · <a href="/spots/">Spots</a></p></main><footer>© Windrova · Halewood Systems</footer></body></html>'''
    d = os.path.join(SITE, pre, 'features'); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w').write(html)
# sitemap
sm = os.path.join(SITE, 'sitemap.xml'); s = open(sm).read()
for u in [f'https://windrova.com/{"" if l == "en" else l + "/"}features/' for l in LANGS]:
    if u not in s: s = s.replace('</urlset>', f'<url><loc>{u}</loc><changefreq>weekly</changefreq><priority>0.8</priority></url></urlset>')
open(sm, 'w').write(s)
print('ok')
