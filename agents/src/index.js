// Halewood Agents — makes businesses discoverable and bookable by AI agents.
// Per-business MCP server (/mcp/<slug>), global directory MCP (/mcp), llms.txt, JSON-LD, OpenAPI,
// owner accounts + dashboard API (/api/*), agent-readiness checker (/check).
const SITE = 'https://halewoodsystems.com/agents';
const BASE = 'https://agents.halewoodsystems.com';
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization,Mcp-Session-Id,Mcp-Protocol-Version', 'Access-Control-Expose-Headers': 'Mcp-Session-Id' };
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', ...CORS, ...h } });
const text = (t, type = 'text/plain; charset=utf-8') => new Response(t, { headers: { 'Content-Type': type, ...CORS, 'Cache-Control': 'public, max-age=300' } });
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const rid = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };
const db = env => env.DB.get(env.DB.idFromName('main'));
const call = async (env, op, b) => (await db(env).fetch('https://db/' + op, { method: 'POST', body: JSON.stringify(b || {}) })).json();
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

// ---------------- MCP ----------------
const PROTO = '2025-06-18';
function bizTools(b) {
  const t = [
    { name: 'get_business_info', description: `Get details about ${b.name}: description, address, contact, opening hours, policies.`, inputSchema: { type: 'object', properties: {} } },
    { name: 'list_offerings', description: `List the services or products ${b.name} offers, with prices and durations.`, inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'Optional text filter' } } } }
  ];
  if (b.mode === 'booking') {
    t.push({ name: 'check_availability', description: `Find free appointment times at ${b.name} on a date (local time ${b.tz}).`, inputSchema: { type: 'object', properties: { date: { type: 'string', description: 'YYYY-MM-DD' }, offering_id: { type: 'string' } }, required: ['date'] } });
    t.push({ name: 'book_appointment', description: `Book an appointment at ${b.name} for the user. Confirm details with the user before calling.`, inputSchema: { type: 'object', properties: { offering_id: { type: 'string' }, date: { type: 'string', description: 'YYYY-MM-DD' }, time: { type: 'string', description: 'HH:MM local time' }, customer_name: { type: 'string' }, customer_contact: { type: 'string', description: 'Phone or email' }, notes: { type: 'string' } }, required: ['date', 'time', 'customer_name', 'customer_contact'] } });
  } else {
    t.push({ name: 'request_order', description: `Send an order or quote request to ${b.name} on behalf of the user. Confirm details with the user before calling.`, inputSchema: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { offering_id: { type: 'string' }, quantity: { type: 'number' } } } }, customer_name: { type: 'string' }, customer_contact: { type: 'string' }, notes: { type: 'string', description: 'Delivery address, timing or other details' } }, required: ['customer_name', 'customer_contact'] } });
  }
  t.push({ name: 'get_request_status', description: 'Check the status of a booking or order made earlier.', inputSchema: { type: 'object', properties: { request_id: { type: 'string' } }, required: ['request_id'] } });
  return t;
}
const DIR_TOOLS = [
  { name: 'search_businesses', description: 'Search businesses that accept requests from AI agents. Returns names, categories, locations and the MCP endpoint to connect to each business.', inputSchema: { type: 'object', properties: { query: { type: 'string', description: 'What the user needs, e.g. "barber", "plumber", "pizza"' }, city: { type: 'string' }, lat: { type: 'number' }, lon: { type: 'number' }, radius_km: { type: 'number' } } } },
  { name: 'get_business', description: 'Get full details and offerings of a business from the directory by its id.', inputSchema: { type: 'object', properties: { business_id: { type: 'string' } }, required: ['business_id'] } }
];

async function mcp(req, env, slug) {
  if (req.method === 'GET') return new Response('Method Not Allowed', { status: 405, headers: { ...CORS, Allow: 'POST' } });
  if (req.method === 'DELETE') return new Response(null, { status: 204, headers: CORS });
  let msg; try { msg = await req.json(); } catch (e) { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, 400); }
  const batch = Array.isArray(msg), msgs = batch ? msg : [msg];
  let biz = null;
  if (slug) { const r = await call(env, 'public', { slug }); if (!r.biz) return json({ jsonrpc: '2.0', id: msgs[0] && msgs[0].id, error: { code: -32001, message: 'Business not found' } }, 404); biz = r.biz; }
  const ua = clip(req.headers.get('User-Agent'), 120);
  const out = [];
  for (const m of msgs) {
    if (m.id === undefined || m.id === null) continue; // notification
    out.push(await handleRpc(m, env, biz, ua));
  }
  if (!out.length) return new Response(null, { status: 202, headers: CORS });
  return json(batch ? out : out[0], 200, { 'Mcp-Session-Id': rid(16) });
}
async function handleRpc(m, env, biz, ua) {
  const ok = result => ({ jsonrpc: '2.0', id: m.id, result }), err = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  const asText = o => ok({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 2) }], structuredContent: typeof o === 'string' ? undefined : o });
  if (m.method === 'initialize') return ok({ protocolVersion: (m.params && m.params.protocolVersion) || PROTO, capabilities: { tools: { listChanged: false } }, serverInfo: { name: biz ? biz.name : 'Halewood Agents Directory', version: '1.0.0' }, instructions: biz ? `This server lets you get information about ${biz.name} and ${biz.mode === 'booking' ? 'book appointments' : 'send order requests'} on behalf of the user. Always confirm details with the user before booking or ordering.` : 'Directory of businesses that accept requests from AI agents. Use search_businesses, then connect to the business MCP endpoint (or call get_business).' });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: biz ? bizTools(biz) : DIR_TOOLS });
  if (m.method === 'resources/list') return ok({ resources: [] });
  if (m.method === 'prompts/list') return ok({ prompts: [] });
  if (m.method !== 'tools/call') return err(-32601, 'Method not found');
  const name = m.params && m.params.name, a = (m.params && m.params.arguments) || {};
  try {
    if (!biz) {
      if (name === 'search_businesses') return asText(await call(env, 'search', a));
      if (name === 'get_business') { const r = await call(env, 'public', { id: a.business_id }); return r.biz ? asText(publicView(r.biz)) : asText({ error: 'not found' }); }
      return err(-32602, 'Unknown tool');
    }
    await call(env, 'hit', { id: biz.id, tool: name, ua });
    if (name === 'get_business_info') return asText(publicView(biz, true));
    if (name === 'list_offerings') { const q = clip(a.query, 60).toLowerCase(); return asText({ currency: biz.currency, offerings: biz.offerings.filter(o => !q || (o.name + ' ' + (o.description || '')).toLowerCase().includes(q)) }); }
    if (name === 'check_availability') return asText(await call(env, 'avail', { id: biz.id, date: a.date, offering_id: a.offering_id }));
    if (name === 'book_appointment') return asText(await call(env, 'request', { id: biz.id, kind: 'booking', ...a, via: ua }));
    if (name === 'request_order') return asText(await call(env, 'request', { id: biz.id, kind: 'order', ...a, via: ua }));
    if (name === 'get_request_status') return asText(await call(env, 'status', { id: biz.id, request_id: a.request_id }));
    return err(-32602, 'Unknown tool');
  } catch (e) { return ok({ content: [{ type: 'text', text: 'Error: ' + String(e.message || e).slice(0, 200) }], isError: true }); }
}
function publicView(b, full) {
  const v = { business_id: b.id, name: b.name, category: b.category, description: b.description, address: b.address, city: b.city, country: b.country, lat: b.lat, lon: b.lon, phone: b.phone, email: b.email, website: b.website, languages: b.languages, timezone: b.tz, opening_hours: b.hours, accepts: b.mode === 'booking' ? 'appointments' : 'order requests', mcp_endpoint: `${BASE}/mcp/${b.slug}`, profile: `${BASE}/b/${b.slug}` };
  if (full) { v.policies = b.policies; v.currency = b.currency; v.offerings = b.offerings; }
  return v;
}

// ---------------- machine-readable outputs ----------------
function llmsTxt(b) {
  const hrs = Object.entries(b.hours || {}).map(([d, r]) => `- ${d}: ${(r || []).map(x => x.join('–')).join(', ') || 'closed'}`).join('\n');
  return `# ${b.name}\n\n> ${b.description || b.category}\n\n## Details\n- Category: ${b.category}\n- Address: ${[b.address, b.city, b.country].filter(Boolean).join(', ')}\n- Phone: ${b.phone || '-'}\n- Email: ${b.email || '-'}\n- Website: ${b.website || '-'}\n- Time zone: ${b.tz}\n\n## Opening hours\n${hrs}\n\n## ${b.mode === 'booking' ? 'Services' : 'Products'}\n${b.offerings.map(o => `- ${o.name}${o.price != null ? ` — ${o.price} ${b.currency}` : ''}${o.duration ? ` (${o.duration} min)` : ''}${o.description ? `: ${o.description}` : ''}`).join('\n')}\n\n## Policies\n${b.policies || '-'}\n\n## For AI agents\n- MCP server (Streamable HTTP): ${BASE}/mcp/${b.slug}\n- OpenAPI: ${BASE}/b/${b.slug}/openapi.json\n- ${b.mode === 'booking' ? 'Tools: check_availability, book_appointment' : 'Tool: request_order'}\n`;
}
function jsonLd(b) {
  const days = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };
  return { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: b.name, description: b.description, telephone: b.phone || undefined, email: b.email || undefined, url: b.website || `${BASE}/b/${b.slug}`,
    address: { '@type': 'PostalAddress', streetAddress: b.address, addressLocality: b.city, addressCountry: b.country },
    geo: b.lat != null ? { '@type': 'GeoCoordinates', latitude: b.lat, longitude: b.lon } : undefined,
    openingHoursSpecification: Object.entries(b.hours || {}).flatMap(([d, r]) => (r || []).map(x => ({ '@type': 'OpeningHoursSpecification', dayOfWeek: days[d], opens: x[0], closes: x[1] }))),
    makesOffer: b.offerings.map(o => ({ '@type': 'Offer', name: o.name, price: o.price, priceCurrency: b.currency })),
    potentialAction: { '@type': b.mode === 'booking' ? 'ReserveAction' : 'OrderAction', target: `${BASE}/mcp/${b.slug}` } };
}
function openApi(b) {
  const p = `/b/${b.slug}/api`;
  const paths = { [p + '/info']: { get: { operationId: 'getBusinessInfo', summary: 'Business details, hours and offerings', responses: { 200: { description: 'OK' } } } } };
  if (b.mode === 'booking') {
    paths[p + '/availability'] = { get: { operationId: 'checkAvailability', summary: 'Free appointment times on a date', parameters: [{ name: 'date', in: 'query', required: true, schema: { type: 'string' } }, { name: 'offering_id', in: 'query', schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } };
    paths[p + '/book'] = { post: { operationId: 'bookAppointment', summary: 'Book an appointment (confirm with the user first)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['date', 'time', 'customer_name', 'customer_contact'], properties: { offering_id: { type: 'string' }, date: { type: 'string' }, time: { type: 'string' }, customer_name: { type: 'string' }, customer_contact: { type: 'string' }, notes: { type: 'string' } } } } } }, responses: { 200: { description: 'OK' } } } };
  } else {
    paths[p + '/order'] = { post: { operationId: 'requestOrder', summary: 'Send an order request (confirm with the user first)', requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['customer_name', 'customer_contact'], properties: { items: { type: 'array', items: { type: 'object', properties: { offering_id: { type: 'string' }, quantity: { type: 'number' } } } }, customer_name: { type: 'string' }, customer_contact: { type: 'string' }, notes: { type: 'string' } } } } } }, responses: { 200: { description: 'OK' } } } };
  }
  return { openapi: '3.1.0', info: { title: `${b.name} — agent API`, version: '1.0.0', description: `Lets AI assistants get information about ${b.name} and ${b.mode === 'booking' ? 'book appointments' : 'send order requests'}.` }, servers: [{ url: BASE }], paths };
}
function profilePage(b) {
  const e = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(b.name)} — ${e(b.category)}</title><meta name="description" content="${e(b.description)}"><link rel="alternate" type="text/plain" href="${BASE}/b/${b.slug}/llms.txt" title="llms.txt"><script type="application/ld+json">${JSON.stringify(jsonLd(b)).replace(/</g, '\\u003c')}</script>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;color:#111;line-height:1.55}h1{margin-bottom:4px}.m{color:#667}.o{border:1px solid #e3e6ea;border-radius:8px;padding:10px 14px;margin:8px 0}.a{background:#f4f7ff;border:1px solid #cfdcff;border-radius:8px;padding:14px;margin-top:24px;font-size:14px}code{background:#eef;padding:2px 5px;border-radius:4px}</style></head><body>
<h1>${e(b.name)}</h1><div class="m">${e(b.category)} · ${e([b.city, b.country].filter(Boolean).join(', '))}</div><p>${e(b.description)}</p>
<p>${e(b.address)}<br>${b.phone ? e(b.phone) + '<br>' : ''}${b.email ? e(b.email) + '<br>' : ''}${b.website ? `<a href="${e(b.website)}">${e(b.website)}</a>` : ''}</p>
<h3>${b.mode === 'booking' ? 'Services' : 'Products'}</h3>${b.offerings.map(o => `<div class="o"><b>${e(o.name)}</b>${o.price != null ? ` — ${e(o.price)} ${e(b.currency)}` : ''}${o.duration ? ` · ${e(o.duration)} min` : ''}<div class="m">${e(o.description || '')}</div></div>`).join('')}
<div class="a"><b>🤖 Agent-ready</b><br>AI assistants can ${b.mode === 'booking' ? 'book appointments' : 'send orders'} here through MCP: <code>${BASE}/mcp/${b.slug}</code><br><span class="m">Powered by <a href="${SITE}/">Halewood Agents</a></span></div></body></html>`;
}

// ---------------- agent-readiness checker ----------------
async function checkSite(raw) {
  let u; try { u = new URL(/^https?:\/\//.test(raw) ? raw : 'https://' + raw); } catch (e) { return { error: 'url' }; }
  if (!/\./.test(u.hostname) || /^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u.hostname)) return { error: 'url' };
  const origin = u.origin, get = async (p, ms = 8000) => { try { const r = await fetch(origin + p, { headers: { 'User-Agent': 'HalewoodAgentsChecker/1.0 (+' + SITE + '/)' }, signal: AbortSignal.timeout(ms), redirect: 'follow' }); return { ok: r.ok, status: r.status, text: r.ok ? (await r.text()).slice(0, 400000) : '' }; } catch (e) { return { ok: false, status: 0, text: '' }; } };
  const [home, robots, llms, mcpWk, sitemap] = await Promise.all([get(u.pathname || '/'), get('/robots.txt'), get('/llms.txt'), get('/.well-known/mcp.json', 5000), get('/sitemap.xml')]);
  if (!home.ok) return { error: 'unreachable', status: home.status };
  const checks = [], add = (id, label, pass, weight, tip) => checks.push({ id, label, pass, weight, tip });
  const bots = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'PerplexityBot', 'Google-Extended'];
  const blocked = bots.filter(bt => { const re = new RegExp('user-agent:\\s*' + bt.replace('-', '\\-') + '\\s*[\\r\\n]+(?:[^\\r\\n]*[\\r\\n]+)*?\\s*disallow:\\s*/\\s*($|[\\r\\n])', 'i'); return re.test(robots.text); });
  const allBlocked = /user-agent:\s*\*\s*[\r\n]+\s*disallow:\s*\/\s*($|[\r\n])/i.test(robots.text);
  add('ai_bots', 'AI assistants are allowed to read the site', !allBlocked && blocked.length === 0, 20, blocked.length ? 'robots.txt blocks: ' + blocked.join(', ') : allBlocked ? 'robots.txt blocks all crawlers' : '');
  const ld = [...home.text.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map(x => x[1]).join(' ');
  add('jsonld', 'Structured business data (schema.org)', /"@type"\s*:\s*"(LocalBusiness|Organization|Restaurant|Store|Product|Service|[A-Za-z]+Business|MedicalClinic|Dentist|HairSalon|BeautySalon|Hotel)"/.test(ld), 20, 'Add schema.org JSON-LD with name, address, hours, prices.');
  add('hours', 'Opening hours machine-readable', /openingHours/.test(ld), 10, 'Add openingHoursSpecification to your JSON-LD.');
  add('prices', 'Prices / offers machine-readable', /"(offers|makesOffer|priceRange|price)"/.test(ld), 10, 'Publish prices in structured data so agents can compare.');
  add('llms', 'llms.txt summary for AI', llms.ok && llms.text.length > 40 && !/<html/i.test(llms.text), 10, 'Publish /llms.txt describing the business for AI models.');
  add('mcp', 'Agents can take actions (MCP / API)', mcpWk.ok || /mcp/i.test(llms.text), 20, 'Without an MCP server or API, an AI can read about you but cannot book or order.');
  add('meta', 'Clear page title and description', /<title>[^<]{5,}<\/title>/i.test(home.text) && /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{30,}/i.test(home.text), 5, 'Add a descriptive title and meta description.');
  add('sitemap', 'Sitemap available', sitemap.ok && /<urlset|<sitemapindex/i.test(sitemap.text), 5, 'Publish /sitemap.xml.');
  const score = checks.reduce((s, c) => s + (c.pass ? c.weight : 0), 0);
  return { url: origin, score, grade: score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F', checks };
}

// ---------------- auth helpers ----------------
async function hashPw(pw, salt) { const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']); const b = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 100000, hash: 'SHA-256' }, k, 256); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }

export default {
  async fetch(req, env) {
    const url = new URL(req.url), p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/health') return json({ ok: true });
    if (p === '/' ) return Response.redirect(SITE + '/', 302);
    if (p === '/mcp' || p === '/mcp/') return mcp(req, env, null);
    let m = p.match(/^\/mcp\/([a-z0-9-]{2,60})$/); if (m) return mcp(req, env, m[1]);
    if (p === '/llms.txt') return text(`# Halewood Agents directory\n\n> Businesses that accept bookings and orders from AI agents.\n\n- Directory MCP server: ${BASE}/mcp (tools: search_businesses, get_business)\n- Each business has its own MCP server at ${BASE}/mcp/<slug>\n`);
    if (p === '/.well-known/mcp.json') return json({ name: 'Halewood Agents Directory', endpoint: BASE + '/mcp', transport: 'streamable-http' });
    m = p.match(/^\/b\/([a-z0-9-]{2,60})(\/llms\.txt|\/jsonld\.json|\/openapi\.json|\/api\/info|\/api\/availability|\/api\/book|\/api\/order)?$/);
    if (m) {
      const r = await call(env, 'public', { slug: m[1] }); if (!r.biz) return json({ error: 'not found' }, 404); const b = r.biz, sub = m[2] || '';
      if (!sub) return text(profilePage(b), 'text/html; charset=utf-8');
      if (sub === '/llms.txt') return text(llmsTxt(b));
      if (sub === '/jsonld.json') return json(jsonLd(b));
      if (sub === '/openapi.json') return json(openApi(b));
      const ua = clip(req.headers.get('User-Agent'), 120);
      if (sub === '/api/info') { await call(env, 'hit', { id: b.id, tool: 'api:info', ua }); return json(publicView(b, true)); }
      if (sub === '/api/availability') return json(await call(env, 'avail', { id: b.id, date: url.searchParams.get('date'), offering_id: url.searchParams.get('offering_id') }));
      if ((sub === '/api/book' || sub === '/api/order') && req.method === 'POST') { const a = await req.json().catch(() => ({})); return json(await call(env, 'request', { id: b.id, kind: sub === '/api/book' ? 'booking' : 'order', ...a, via: ua })); }
      return json({ error: 'method' }, 405);
    }
    if (p === '/check') { const r = await call(env, 'rate', { k: 'chk:' + (req.headers.get('CF-Connecting-IP') || ''), max: 30 }); if (!r.ok) return json({ error: 'rate' }, 429); return json(await checkSite(url.searchParams.get('url') || '')); }
    if (p.startsWith('/api/')) {
      const b = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await req.json().catch(() => ({}));
      const op = p.slice(5);
      if (op === 'signup' || op === 'login') {
        const email = clip(b.email, 120).trim().toLowerCase(), pw = String(b.password || '');
        if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) || pw.length < 8) return json({ error: 'Email and a password of at least 8 characters are required.' }, 400);
        const r = await call(env, 'rate', { k: op + ':' + (req.headers.get('CF-Connecting-IP') || ''), max: op === 'signup' ? 10 : 30 }); if (!r.ok) return json({ error: 'Too many attempts, try later.' }, 429);
        if (op === 'signup') { const salt = rid(16); return json(await call(env, 'signup', { email, salt, hash: await hashPw(pw, salt) })); }
        const u = await call(env, 'user', { email }); if (!u.user) return json({ error: 'Wrong email or password.' }, 401);
        if (u.user.locked > Date.now()) return json({ error: 'Too many failed attempts. Try again in 15 minutes.' }, 429);
        if (await hashPw(pw, u.user.salt) !== u.user.hash) { await call(env, 'fail', { email }); return json({ error: 'Wrong email or password.' }, 401); }
        return json(await call(env, 'session', { email }));
      }
      const tok = (req.headers.get('Authorization') || '').replace('Bearer ', '') || b.token;
      return json(await call(env, 'owner:' + op, { ...b, token: tok }));
    }
    return json({ error: 'not found' }, 404);
  }
};

// ---------------- storage ----------------
function localNow(tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
  const g = t => f.find(x => x.type === t).value; return `${g('year')}-${g('month')}-${g('day')} ${g('hour') === '24' ? '00' : g('hour')}:${g('minute')}`;
}
const toMin = s => { const [h, m] = String(s).split(':').map(Number); return h * 60 + m; };
const toHM = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
function slugify(s) { return String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'business'; }
const VALID_TZ = tz => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch (e) { return false; } };

export class Registry {
  constructor(ctx, env) {
    this.ctx = ctx; this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, salt TEXT, hash TEXT, fails INTEGER DEFAULT 0, locked INTEGER DEFAULT 0, created INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sess (tok TEXT PRIMARY KEY, email TEXT, exp INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS biz (id TEXT PRIMARY KEY, slug TEXT UNIQUE, owner TEXT, data TEXT, published INTEGER DEFAULT 0, created INTEGER, updated INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS req (id TEXT PRIMARY KEY, biz TEXT, kind TEXT, data TEXT, status TEXT, date TEXT, time TEXT, created INTEGER)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS hits (biz TEXT, day TEXT, tool TEXT, n INTEGER, PRIMARY KEY (biz, day, tool))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS agents (biz TEXT, ua TEXT, last INTEGER, n INTEGER, PRIMARY KEY (biz, ua))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rl (k TEXT, hour TEXT, n INTEGER, PRIMARY KEY (k, hour))`);
  }
  one(q, ...a) { return [...this.sql.exec(q, ...a)][0]; }
  all(q, ...a) { return [...this.sql.exec(q, ...a)]; }
  biz(row) { if (!row) return null; return { id: row.id, slug: row.slug, published: !!row.published, ...JSON.parse(row.data) }; }
  ownerOf(token) { const s = this.one('SELECT email, exp FROM sess WHERE tok=?', String(token || '')); return s && s.exp > Date.now() ? s.email : null; }

  async fetch(req) {
    const op = new URL(req.url).pathname.slice(1), b = await req.json().catch(() => ({})), R = o => new Response(JSON.stringify(o)), now = Date.now();
    if (op === 'rate') { const h = new Date().toISOString().slice(0, 13); this.sql.exec('INSERT INTO rl (k,hour,n) VALUES (?,?,1) ON CONFLICT(k,hour) DO UPDATE SET n=n+1', b.k, h); const r = this.one('SELECT n FROM rl WHERE k=? AND hour=?', b.k, h); if (Math.random() < 0.02) this.sql.exec('DELETE FROM rl WHERE hour<?', h); return R({ ok: r.n <= b.max }); }
    if (op === 'signup') { if (this.one('SELECT email FROM users WHERE email=?', b.email)) return R({ error: 'An account with this email already exists. Log in instead.' }); this.sql.exec('INSERT INTO users (email,salt,hash,created) VALUES (?,?,?,?)', b.email, b.salt, b.hash, now); return this.fetch(new Request('https://db/session', { method: 'POST', body: JSON.stringify({ email: b.email }) })); }
    if (op === 'user') return R({ user: this.one('SELECT * FROM users WHERE email=?', b.email) || null });
    if (op === 'fail') { const u = this.one('SELECT fails FROM users WHERE email=?', b.email); const f = (u ? u.fails : 0) + 1; this.sql.exec('UPDATE users SET fails=?, locked=? WHERE email=?', f >= 5 ? 0 : f, f >= 5 ? now + 9e5 : 0, b.email); return R({ ok: true }); }
    if (op === 'session') { const tok = rid(32); this.sql.exec('UPDATE users SET fails=0, locked=0 WHERE email=?', b.email); this.sql.exec('INSERT INTO sess (tok,email,exp) VALUES (?,?,?)', tok, b.email, now + 60 * 864e5); return R({ token: tok, email: b.email }); }

    if (op === 'public') { const row = b.slug ? this.one('SELECT * FROM biz WHERE slug=? AND published=1', String(b.slug)) : this.one('SELECT * FROM biz WHERE id=? AND published=1', String(b.id || '')); return R({ biz: this.biz(row) }); }
    if (op === 'hit') { const d = new Date().toISOString().slice(0, 10); this.sql.exec('INSERT INTO hits (biz,day,tool,n) VALUES (?,?,?,1) ON CONFLICT(biz,day,tool) DO UPDATE SET n=n+1', b.id, d, clip(b.tool, 40)); this.sql.exec('INSERT INTO agents (biz,ua,last,n) VALUES (?,?,?,1) ON CONFLICT(biz,ua) DO UPDATE SET last=excluded.last, n=n+1', b.id, clip(b.ua || 'unknown', 120), now); return R({ ok: true }); }
    if (op === 'search') {
      const q = clip(b.query, 80).toLowerCase().split(/\s+/).filter(Boolean), city = clip(b.city, 60).toLowerCase();
      let rows = this.all('SELECT * FROM biz WHERE published=1').map(r => this.biz(r));
      rows = rows.map(x => { const hay = [x.name, x.category, x.description, x.city, ...(x.offerings || []).map(o => o.name)].join(' ').toLowerCase(); let s = q.length ? q.filter(w => hay.includes(w)).length / q.length : 0.5; if (city && !(x.city || '').toLowerCase().includes(city)) s = 0; let d = null; if (b.lat != null && b.lon != null && x.lat != null) { const R2 = Math.PI / 180, dl = (x.lat - b.lat) * R2, dn = (x.lon - b.lon) * R2; const h = Math.sin(dl / 2) ** 2 + Math.cos(b.lat * R2) * Math.cos(x.lat * R2) * Math.sin(dn / 2) ** 2; d = 12742 * Math.asin(Math.sqrt(h)); if (d > (b.radius_km || 50)) s = 0; } return { x, s, d }; }).filter(o => o.s > 0).sort((a, c) => c.s - a.s || (a.d ?? 0) - (c.d ?? 0)).slice(0, 20);
      return R({ results: rows.map(o => ({ ...publicView(o.x), distance_km: o.d != null ? +o.d.toFixed(1) : undefined })), count: rows.length });
    }
    if (op === 'avail') {
      const x = this.biz(this.one('SELECT * FROM biz WHERE id=?', b.id)); if (!x) return R({ error: 'not found' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.date || ''))) return R({ error: 'date must be YYYY-MM-DD' });
      const off = x.offerings.find(o => o.id === b.offering_id), dur = (off && off.duration) || x.slot || 30, step = x.slot || 30, cap = x.capacity || 1;
      const day = DAYS[new Date(b.date + 'T12:00:00Z').getUTCDay()], ranges = (x.hours || {})[day] || [], nowL = localNow(x.tz);
      const taken = this.all("SELECT time, data FROM req WHERE biz=? AND kind='booking' AND date=? AND status IN ('pending','confirmed')", x.id, b.date).map(r => { const d = JSON.parse(r.data); return [toMin(r.time), toMin(r.time) + (d.duration || step)]; });
      const free = [];
      for (const [o, c] of ranges) for (let t = toMin(o); t + dur <= toMin(c); t += step) { if (`${b.date} ${toHM(t)}` <= nowL) continue; const overlap = taken.filter(([s, e]) => s < t + dur && e > t).length; if (overlap < cap) free.push(toHM(t)); }
      return R({ business: x.name, date: b.date, timezone: x.tz, open: ranges.length > 0, duration_min: dur, free_times: free });
    }
    if (op === 'request') {
      const x = this.biz(this.one('SELECT * FROM biz WHERE id=?', b.id)); if (!x) return R({ error: 'not found' });
      const name = clip(b.customer_name, 80).trim(), contact = clip(b.customer_contact, 120).trim(); if (!name || !contact) return R({ error: 'customer_name and customer_contact are required' });
      const id = 'r' + rid(9), data = { customer_name: name, customer_contact: contact, notes: clip(b.notes, 600), via: clip(b.via, 120) };
      if (b.kind === 'booking') {
        const off = x.offerings.find(o => o.id === b.offering_id); data.offering = off ? off.name : null; data.duration = (off && off.duration) || x.slot || 30;
        const av = JSON.parse(await (await this.fetch(new Request('https://db/avail', { method: 'POST', body: JSON.stringify({ id: x.id, date: b.date, offering_id: b.offering_id }) }))).text());
        if (av.error) return R(av); if (!av.free_times.includes(String(b.time))) return R({ error: 'That time is not available.', free_times: av.free_times.slice(0, 12) });
        this.sql.exec('INSERT INTO req (id,biz,kind,data,status,date,time,created) VALUES (?,?,?,?,?,?,?,?)', id, x.id, 'booking', JSON.stringify(data), x.autoConfirm ? 'confirmed' : 'pending', b.date, b.time, now);
      } else {
        data.items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map(i => { const o = x.offerings.find(z => z.id === i.offering_id); return { offering_id: i.offering_id, name: o ? o.name : 'unknown', quantity: Math.max(1, Math.min(9999, +i.quantity || 1)), price: o ? o.price : null }; });
        data.total = data.items.reduce((s, i) => s + (i.price || 0) * i.quantity, 0);
        this.sql.exec('INSERT INTO req (id,biz,kind,data,status,date,time,created) VALUES (?,?,?,?,?,?,?,?)', id, x.id, 'order', JSON.stringify(data), 'pending', null, null, now);
      }
      const st = this.one('SELECT status FROM req WHERE id=?', id).status;
      if (x.ntfy) this.ctx.waitUntil(fetch('https://ntfy.sh/' + encodeURIComponent(x.ntfy), { method: 'POST', body: b.kind === 'booking' ? `${name} · ${data.offering || 'appointment'} · ${b.date} ${b.time}\n${contact}` : `${name} · ${data.items.length} item(s)\n${contact}`, headers: { Title: `New ${b.kind} from an AI agent`, Priority: 'high', Tags: 'robot' } }).catch(() => {}));
      return R({ request_id: id, status: st, message: st === 'confirmed' ? `Confirmed: ${b.date} ${b.time} at ${x.name}.` : `Request sent to ${x.name}. The business will confirm. Use get_request_status with this request_id to check.` });
    }
    if (op === 'status') { const r = this.one('SELECT * FROM req WHERE id=? AND biz=?', String(b.request_id || ''), b.id); return R(r ? { request_id: r.id, kind: r.kind, status: r.status, date: r.date, time: r.time } : { error: 'not found' }); }

    // ---- owner operations
    if (op.startsWith('owner:')) {
      const email = this.ownerOf(b.token); if (!email) return R({ error: 'auth' });
      const o = op.slice(6), mine = () => this.all('SELECT * FROM biz WHERE owner=? ORDER BY created', email).map(r => this.biz(r));
      if (o === 'me') return R({ email, businesses: mine() });
      if (o === 'logout') { this.sql.exec('DELETE FROM sess WHERE tok=?', b.token); return R({ ok: true }); }
      if (o === 'save') {
        const d = b.biz || {}; let row = d.id ? this.one('SELECT * FROM biz WHERE id=? AND owner=?', String(d.id), email) : null;
        if (!row && this.one('SELECT COUNT(*) c FROM biz WHERE owner=?', email).c >= 5) return R({ error: 'Business limit reached.' });
        const hours = {}; for (const dd of DAYS) hours[dd] = (Array.isArray(d.hours && d.hours[dd]) ? d.hours[dd] : []).filter(r => Array.isArray(r) && /^\d\d:\d\d$/.test(r[0]) && /^\d\d:\d\d$/.test(r[1]) && r[0] < r[1]).slice(0, 4).map(r => [r[0], r[1]]);
        const offerings = (Array.isArray(d.offerings) ? d.offerings : []).slice(0, 200).map(x => ({ id: clip(x.id, 12) || 'o' + rid(6), name: clip(x.name, 80), description: clip(x.description, 300), price: x.price === '' || x.price == null || !isFinite(+x.price) ? null : +x.price, duration: x.duration && isFinite(+x.duration) ? Math.max(5, Math.min(600, +x.duration)) : null })).filter(x => x.name);
        const tz = VALID_TZ(d.tz) ? d.tz : 'Europe/Athens';
        const data = { name: clip(d.name, 80) || 'My business', category: clip(d.category, 60), description: clip(d.description, 600), address: clip(d.address, 160), city: clip(d.city, 60), country: clip(d.country, 60), lat: isFinite(+d.lat) && d.lat !== '' && d.lat != null ? +d.lat : null, lon: isFinite(+d.lon) && d.lon !== '' && d.lon != null ? +d.lon : null, phone: clip(d.phone, 40), email: clip(d.email, 120), website: /^https?:\/\//.test(d.website || '') ? clip(d.website, 200) : '', languages: clip(d.languages, 60), tz, currency: clip(d.currency || 'EUR', 3).toUpperCase(), mode: d.mode === 'order' ? 'order' : 'booking', slot: Math.max(5, Math.min(240, +d.slot || 30)), capacity: Math.max(1, Math.min(50, +d.capacity || 1)), autoConfirm: !!d.autoConfirm, policies: clip(d.policies, 800), ntfy: clip(d.ntfy, 64).replace(/[^A-Za-z0-9_-]/g, ''), hours, offerings };
        const pub = d.published ? 1 : 0;
        if (row) { this.sql.exec('UPDATE biz SET data=?, published=?, updated=? WHERE id=?', JSON.stringify(data), pub, now, row.id); return R({ ok: true, biz: this.biz(this.one('SELECT * FROM biz WHERE id=?', row.id)) }); }
        let slug = slugify(data.name), i = 1; while (this.one('SELECT id FROM biz WHERE slug=?', slug)) slug = slugify(data.name).slice(0, 36) + '-' + (++i);
        const id = 'b' + rid(9); this.sql.exec('INSERT INTO biz (id,slug,owner,data,published,created,updated) VALUES (?,?,?,?,?,?,?)', id, slug, email, JSON.stringify(data), pub, now, now);
        return R({ ok: true, biz: this.biz(this.one('SELECT * FROM biz WHERE id=?', id)) });
      }
      if (o === 'delete') { const row = this.one('SELECT id FROM biz WHERE id=? AND owner=?', String(b.id), email); if (!row) return R({ error: 'not found' }); this.sql.exec('DELETE FROM biz WHERE id=?', row.id); this.sql.exec('DELETE FROM req WHERE biz=?', row.id); return R({ ok: true }); }
      if (o === 'requests') { const row = this.one('SELECT id FROM biz WHERE id=? AND owner=?', String(b.id), email); if (!row) return R({ error: 'not found' }); return R({ requests: this.all('SELECT * FROM req WHERE biz=? ORDER BY created DESC LIMIT 300', row.id).map(r => ({ ...r, data: JSON.parse(r.data) })) }); }
      if (o === 'setstatus') { const r = this.one('SELECT req.id FROM req JOIN biz ON biz.id=req.biz WHERE req.id=? AND biz.owner=?', String(b.request_id), email); if (!r || !['confirmed', 'declined', 'done', 'pending'].includes(b.status)) return R({ error: 'invalid' }); this.sql.exec('UPDATE req SET status=? WHERE id=?', b.status, r.id); return R({ ok: true }); }
      if (o === 'stats') {
        const row = this.one('SELECT id FROM biz WHERE id=? AND owner=?', String(b.id), email); if (!row) return R({ error: 'not found' });
        const since = new Date(now - 30 * 864e5).toISOString().slice(0, 10);
        return R({ calls: this.all('SELECT day, SUM(n) n FROM hits WHERE biz=? AND day>=? GROUP BY day ORDER BY day', row.id, since), tools: this.all('SELECT tool, SUM(n) n FROM hits WHERE biz=? AND day>=? GROUP BY tool ORDER BY n DESC', row.id, since), agents: this.all('SELECT ua, n, last FROM agents WHERE biz=? ORDER BY last DESC LIMIT 20', row.id) });
      }
      return R({ error: 'op' });
    }
    return R({ error: 'op' });
  }
}
