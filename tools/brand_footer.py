"""Adds the shared "Part of Halewood Systems" strip under every Windrova page except the live map and embeds.
Runs on the finished site folder just before publishing, so generated pages get it too. Safe to run twice."""
import os, re, sys
ROOT = sys.argv[1] if len(sys.argv) > 1 else 'site'
SKIP = ('data', 'embed', 'family-', 'widget')
WORDS = {'el': ('Μέλος της', 'Η εταιρεία'), 'de': ('Teil von', 'Unternehmen'), 'es': ('Parte de', 'La empresa'),
         'fr': ('Fait partie de', 'La société'), 'it': ('Parte di', "L'azienda"), 'pt': ('Parte da', 'A empresa')}
MARK = ('<svg viewBox="4 2 92 96" width="24" height="25" fill="none" aria-hidden="true"><path stroke="#fff" stroke-width="22" d="M85 2V32A18 18 0 0 1 67 50H33A18 18 0 0 0 15 68V98"/>'
        '<path fill="#2563FF" d="M4 2H26V34.7A34 34 0 0 0 4 50.3ZM96 98H74V65.3A34 34 0 0 0 96 49.7Z"/></svg>')
CSS = ('<style>#hwx{background:#0c1222;color:#9fb0c6;font:14px/1.35 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;padding:18px 20px;margin:28px 0 0;text-align:left}'
       '#hwx .i{max-width:1080px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:14px 28px;flex-wrap:wrap}'
       '#hwx a{color:#c6d2e2;text-decoration:none}#hwx a:hover{color:#fff}#hwx .b{display:flex;align-items:center;gap:11px;font-size:12px}#hwx .b b{display:block;color:#fff;font-size:15px}'
       '#hwx nav{display:flex;flex-wrap:wrap;gap:8px 20px;margin:0;padding:0;background:none;border:0;position:static}#hwx .on{color:#fff;font-weight:700}</style>')


def strip(lang):
    part, about = WORDS.get(lang, ('Part of', 'About the company'))
    home = 'https://halewoodsystems.com/' + ('el/' if lang == 'el' else '')
    return (CSS + f'<div id="hwx"><div class="i"><a class="b" href="{home}">{MARK}<span>{part}<b>Halewood Systems</b></span></a>'
            f'<nav aria-label="Halewood Systems"><a class="on" href="/">Windrova</a><a href="https://sidegust.com/">Sidegust</a>'
            f'<a href="https://lessencedenina.com/">L\'Essence de Nina</a><a href="{home}about/">{about}</a></nav></div></div>')


CACHE, n = {}, 0
for d, dirs, files in os.walk(ROOT):
    if d == ROOT:
        dirs[:] = [x for x in dirs if not x.startswith(SKIP) and x != '.git']
    for f in files:
        if not f.endswith('.html') or f.startswith('google') or (d == ROOT and f == 'index.html'):
            continue
        p = os.path.join(d, f)
        s = open(p, encoding='utf-8').read()
        k = s.rfind('</body>')
        if k < 0 or 'id="hwx"' in s or 'http-equiv="refresh"' in s:
            continue
        m = re.search(r'<html[^>]*\blang="([a-z]{2})', s[:600])
        lang = m.group(1) if m else 'en'
        CACHE.setdefault(lang, strip(lang))
        open(p, 'w', encoding='utf-8').write(s[:k] + CACHE[lang] + s[k:])
        n += 1
print('brand strip added to', n, 'pages')
