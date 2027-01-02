// sidegust.com: serves the Sidegust pages that live on halewoodsystems.com/sidegust/
const ORIGIN = 'https://halewoodsystems.com';
const SHARED = ['/img/', '/assets/', '/favicon'];
const SG_FP = ['0E:D6:02:1C:B0:C7:BC:4D:CF:BE:1F:51:BF:16:29:A1:86:DF:D0:A7:C1:24:5D:6C:09:A8:5E:CC:DA:48:F5:C1', 'CE:17:EE:A0:7B:8A:1D:6B:67:2D:0F:0F:DA:C0:DA:4A:87:0A:15:E4:44:BA:16:D3:5F:C8:1E:CC:AC:77:8D:B1'];
const TEXT = /text\/|javascript|json|xml|manifest/;
function rewrite(t) {
  return t.replace(/https:\/\/(www\.)?halewoodsystems\.com\/sidegust\//g, 'https://sidegust.com/')
          .replace(/(^|[^\w\/.-])\/sidegust\//g, '$1/');
}
export default {
  async fetch(req) {
    const u = new URL(req.url);
    if (u.hostname.startsWith('www.') || u.protocol === 'http:') return Response.redirect('https://sidegust.com' + u.pathname + u.search, 301);
    const p = u.pathname;
    if (p === '/.well-known/assetlinks.json') return new Response(JSON.stringify([{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: 'com.halewoodsystems.sidegust', sha256_cert_fingerprints: SG_FP } }]), { headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } });
    if (p === '/robots.txt') return new Response('User-agent: *\nAllow: /\nSitemap: https://sidegust.com/sitemap.xml\n', { headers: { 'content-type': 'text/plain' } });
    if (p === '/sitemap.xml') {
      const sm = await fetch(ORIGIN + '/sitemap.xml').then(r => r.text()).catch(() => '');
      const urls = [...sm.matchAll(/<loc>(https:\/\/halewoodsystems\.com\/sidegust\/[^<]*)<\/loc>/g)].map(m => rewrite(m[1]));
      if (!urls.includes('https://sidegust.com/')) urls.unshift('https://sidegust.com/');
      return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + urls.map(x => `<url><loc>${x}</loc></url>`).join('\n') + '\n</urlset>', { headers: { 'content-type': 'application/xml' } });
    }
    if (/^\/(legal|about|contact)(\/|$)/.test(p)) return Response.redirect(ORIGIN + p, 301);
    const target = SHARED.some(s => p.startsWith(s)) ? ORIGIN + p : ORIGIN + '/sidegust' + p;
    let r = await fetch(target + u.search, { headers: { 'user-agent': req.headers.get('user-agent') || '' }, redirect: 'manual', cf: { cacheTtl: 120 } });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get('location') || '/';
      return Response.redirect(rewrite(new URL(loc, target).href.replace(ORIGIN + '/sidegust/', 'https://sidegust.com/')), r.status === 301 ? 301 : 302);
    }
    const ct = r.headers.get('content-type') || '';
    const h = new Headers(r.headers);
    h.delete('content-length'); h.set('x-served-by', 'sidegust');
    if (!TEXT.test(ct)) return new Response(r.body, { status: r.status, headers: h });
    return new Response(rewrite(await r.text()), { status: r.status, headers: h });
  }
};
