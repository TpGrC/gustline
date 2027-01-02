// Warsonar live relay. GET /live -> { now, sha, ua }
//  sha: newest data snapshot of the warsonar-data branch (the page then reads that exact version, never a stale cached one)
//  ua:  air raid sirens in Ukraine by region, from the open API ubilling.net.ua/aerialalerts (no key, max 2 requests/s, 3 s source cache)
const REFS = 'https://github.com/TpGrC/halewood-site.git/info/refs?service=git-upload-pack', UA = 'https://ubilling.net.ua/aerialalerts/';
const H = { 'User-Agent': 'Warsonar/1.0 (+https://halewoodsystems.com)' }, mem = {};
async function kept(key, ttl, load) { // one upstream request per data centre and period; on failure the last good answer stays, with its age
  const now = Date.now(), m = mem[key];
  if (m && now - m.at < ttl) return m;
  const c = caches.default, k = new Request('https://warsonar.internal/' + key), hit = await c.match(k);
  if (hit) { const h = await hit.json(); if (now - h.at < ttl) return mem[key] = h; }
  try {
    const v = { at: now, v: await load() }; mem[key] = v;
    await c.put(k, new Response(JSON.stringify(v), { headers: { 'Cache-Control': 'max-age=' + Math.ceil(ttl / 1000) } }));
    return v;
  } catch (e) { return m || { at: 0, v: null }; }
}
// Kyiv local time "YYYY-MM-DD HH:MM:SS" -> unix seconds, summer time included
export function kyiv(s) {
  const t = Date.parse(s.replace(' ', 'T') + 'Z'); if (isNaN(t)) return null;
  const off = x => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(x).map(q => [q.type, q.value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`) - x; };
  return Math.round((t - off(t - off(t))) / 1000);
}
const sirens = async () => {
  const r = await fetch(UA, { headers: H, signal: AbortSignal.timeout(6000) }); if (!r.ok) throw 0;
  const o = {}, s = (await r.json()).states; if (!s || Object.keys(s).length < 20) throw 0;
  for (const k in s) if (s[k].alertnow === true) o[k] = kyiv(s[k].changed);
  return o;
};
const head = async () => {
  const r = await fetch(REFS, { headers: H, signal: AbortSignal.timeout(6000) }); if (!r.ok) throw 0;
  const m = (await r.text()).match(/([0-9a-f]{40}) refs\/heads\/warsonar-data\n/); if (!m) throw 0; return m[1];
};
export default {
  async fetch(req) {
    const u = new URL(req.url), C = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', 'Content-Type': 'application/json' };
    if (req.method !== 'GET' || u.pathname !== '/live') return new Response('{"error":"not found"}', { status: 404, headers: C });
    const [s, a] = await Promise.all([kept('sha', 20000, head), kept('ua', 10000, sirens)]);
    return new Response(JSON.stringify({ now: Math.round(Date.now() / 1000), sha: s.v, ua: a.v, uaAt: Math.round(a.at / 1000) }), { headers: C });
  },
};
