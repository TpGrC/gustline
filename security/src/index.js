// Halewood Security — defensive security checks for businesses.
// Website security scan, email spoofing protection, lookalike-domain monitor,
// end-to-end encrypted secret sharing, accounts + monitoring alerts.
// All checks are passive. Probing for exposed files only runs on domains the user has verified.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type,Authorization',
  'Access-Control-Max-Age': '86400',
};
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS } });
const UA = 'HalewoodSecurityScanner/1.0 (+https://halewoodsystems.com/security/)';
const TRIAL_DAYS = 14;
const FREE_DAILY = 15;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
const HOST_RE = /^(?=.{4,253}$)(?!-)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;

function stub(env, name) { return env.STORE.get(env.STORE.idFromName(name)); }
async function kv(env, name, op, body) {
  const r = await stub(env, name).fetch('https://s/' + op, { method: 'POST', body: JSON.stringify(body || {}) });
  return r.json();
}
function randId(n = 22) {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => a[x % a.length]).join('');
}
function normHost(input) {
  let s = String(input || '').trim().toLowerCase();
  if (!s) return '';
  if (!/^https?:\/\//.test(s)) s = 'https://' + s;
  try { const u = new URL(s); return u.hostname.replace(/\.$/, ''); } catch { return ''; }
}
function apexOf(host) {
  const p = host.split('.');
  const two = ['co.uk', 'com.gr', 'org.uk', 'com.au', 'co.nz', 'com.cy', 'gov.gr', 'edu.gr', 'org.gr', 'net.gr', 'com.br', 'co.jp'];
  const last2 = p.slice(-2).join('.');
  if (two.includes(last2) && p.length >= 3) return p.slice(-3).join('.');
  return p.slice(-2).join('.');
}
function isPrivateHost(h) {
  return h === 'localhost' || /\.(local|internal|lan|home|corp)$/.test(h) || /^\d+\.\d+\.\d+\.\d+$/.test(h) || h.includes(':');
}

// ---------- DNS over HTTPS ----------
async function dns(name, type) {
  try {
    const r = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=${type}&do=1`, { headers: { accept: 'application/dns-json' } });
    if (!r.ok) return { ok: false, answers: [], ad: false };
    const j = await r.json();
    const t = { A: 1, NS: 2, CNAME: 5, MX: 15, TXT: 16, AAAA: 28, CAA: 257 }[type];
    const answers = (j.Answer || []).filter((a) => a.type === t).map((a) => String(a.data));
    return { ok: true, status: j.Status, answers, ad: !!j.AD };
  } catch { return { ok: false, answers: [], ad: false }; }
}
const txtJoin = (s) => s.replace(/^"|"$/g, '').replace(/"\s+"/g, '');

// ---------- scoring helpers ----------
function finding(id, sev, ok, data = {}) { return { id, sev, ok, ...data }; } // sev: high|med|low|info
function grade(findings) {
  const w = { high: 25, med: 9, low: 3, info: 0 };
  let score = 100;
  for (const f of findings) if (!f.ok) score -= w[f.sev] || 0;
  score = Math.max(0, score);
  const g = score >= 90 ? 'A' : score >= 80 ? 'B' : score >= 65 ? 'C' : score >= 50 ? 'D' : score >= 35 ? 'E' : 'F';
  return { score, grade: g };
}

// ---------- website scan ----------
async function fetchManual(url, method = 'GET') {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const r = await fetch(url, { method, redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'text/html,*/*' }, signal: ctl.signal, cf: { cacheTtl: 0 } });
    return r;
  } catch (e) { return null; } finally { clearTimeout(t); }
}
async function followRedirects(url, max = 6) {
  const chain = [];
  let cur = url, res = null;
  for (let i = 0; i < max; i++) {
    res = await fetchManual(cur);
    if (!res) return { chain, res: null, final: cur };
    chain.push({ url: cur, status: res.status });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) { cur = new URL(loc, cur).toString(); continue; }
    break;
  }
  return { chain, res, final: cur };
}
async function certInfo(host) {
  // Certificate Transparency (crt.sh) — newest certificate covering this host.
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(`https://crt.sh/?q=${encodeURIComponent(host)}&output=json&exclude=expired`, { headers: { 'User-Agent': UA }, signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) return null;
    const arr = await r.json();
    const now = Date.now();
    const valid = arr.filter((c) => {
      const names = String(c.name_value || '').split('\n').map((x) => x.trim().toLowerCase());
      const covers = names.some((n) => n === host || (n.startsWith('*.') && host.endsWith(n.slice(1)) && host.split('.').length === n.split('.').length));
      return covers && Date.parse(c.not_after + 'Z') > now;
    });
    if (!valid.length) return { found: false };
    valid.sort((a, b) => Date.parse(b.not_after) - Date.parse(a.not_after));
    const c = valid[0];
    return { found: true, issuer: (String(c.issuer_name).match(/O=([^,]+)/) || [])[1] || c.issuer_name, notAfter: c.not_after + 'Z', daysLeft: Math.floor((Date.parse(c.not_after + 'Z') - now) / 86400000) };
  } catch { return null; }
}
function cookieIssues(setCookies) {
  const out = [];
  for (const c of setCookies) {
    const name = c.split('=')[0].trim();
    const l = c.toLowerCase();
    const miss = [];
    if (!/;\s*secure/.test(l)) miss.push('Secure');
    if (!/;\s*httponly/.test(l)) miss.push('HttpOnly');
    if (!/;\s*samesite=/.test(l)) miss.push('SameSite');
    if (miss.length) out.push({ name, missing: miss });
  }
  return out;
}
const EXPOSED = [
  ['/.git/HEAD', (t) => /^ref: refs\//.test(t)],
  ['/.env', (t) => /^[A-Z0-9_]+=.+/m.test(t) && !/<html/i.test(t)],
  ['/.DS_Store', (t, b) => b && b.length > 8 && b[4] === 0x42 && b[5] === 0x75 && b[6] === 0x64 && b[7] === 0x31],
  ['/wp-config.php.bak', (t) => /DB_PASSWORD|DB_NAME/.test(t)],
  ['/config.php.bak', (t) => /password/i.test(t) && !/<html/i.test(t)],
  ['/backup.zip', (t, b, ct) => /zip/.test(ct || '') || (b && b[0] === 0x50 && b[1] === 0x4b)],
  ['/backup.sql', (t) => /CREATE TABLE|INSERT INTO/i.test(t)],
  ['/server-status', (t) => /Apache Server Status/i.test(t)],
  ['/phpinfo.php', (t) => /phpinfo\(\)|PHP Version/i.test(t) && /<table/i.test(t)],
  ['/.svn/entries', (t) => /^\d+\s*$/m.test(t.slice(0, 20)) || /svn/i.test(t.slice(0, 200))],
];
async function exposedFiles(origin) {
  const found = [];
  await Promise.all(EXPOSED.map(async ([path, test]) => {
    const r = await fetchManual(origin + path);
    if (!r || r.status !== 200) return;
    const ct = r.headers.get('content-type') || '';
    const buf = new Uint8Array(await r.arrayBuffer()).slice(0, 4096);
    const txt = new TextDecoder().decode(buf);
    if (test(txt, buf, ct)) found.push(path);
  }));
  return found;
}
async function scanSite(input, opts = {}) {
  const host = normHost(input);
  if (!host || !HOST_RE.test(host) || isPrivateHost(host)) return { error: 'host' };
  const F = [];
  const httpsR = await followRedirects('https://' + host + '/');
  const httpR = await followRedirects('http://' + host + '/', 3);
  const httpsOk = !!(httpsR.res && httpsR.res.status < 500);
  F.push(finding('https', 'high', httpsOk));
  const httpToHttps = !!(httpR.chain.length > 1 && httpR.final.startsWith('https://')) || !!(httpR.chain[0] && httpR.chain[0].status >= 300 && String(httpR.chain[1]?.url || '').startsWith('https'));
  F.push(finding('redirect', 'med', httpToHttps));
  if (!httpsOk) {
    const g = grade(F);
    return { host, ...g, findings: F, checkedAt: new Date().toISOString(), reachable: !!httpR.res };
  }
  const h = httpsR.res.headers;
  const get = (k) => h.get(k) || '';
  const hsts = get('strict-transport-security');
  const maxAge = +(hsts.match(/max-age=(\d+)/i) || [])[1] || 0;
  F.push(finding('hsts', 'med', maxAge >= 15552000, { value: hsts || null }));
  const csp = get('content-security-policy');
  const cspWeak = csp && (/unsafe-inline/.test(csp) && /script-src|default-src/.test(csp) && !/nonce-|sha256-/.test(csp));
  F.push(finding('csp', 'med', !!csp && !cspWeak, { value: csp ? csp.slice(0, 300) : null, weak: !!cspWeak }));
  const xfo = get('x-frame-options');
  F.push(finding('clickjack', 'med', !!xfo || /frame-ancestors/.test(csp), { value: xfo || null }));
  F.push(finding('nosniff', 'low', /nosniff/i.test(get('x-content-type-options'))));
  F.push(finding('referrer', 'low', !!get('referrer-policy'), { value: get('referrer-policy') || null }));
  F.push(finding('permissions', 'low', !!get('permissions-policy')));
  const server = get('server'), xpb = get('x-powered-by');
  const leaks = [];
  if (/\d/.test(server)) leaks.push('Server: ' + server);
  if (xpb) leaks.push('X-Powered-By: ' + xpb);
  F.push(finding('versionLeak', 'low', leaks.length === 0, { value: leaks.join(' · ') || null }));
  const acao = get('access-control-allow-origin');
  F.push(finding('cors', 'med', acao !== '*' || !get('access-control-allow-credentials'), { value: acao || null }));
  const setCookies = typeof h.getSetCookie === 'function' ? h.getSetCookie() : (get('set-cookie') ? [get('set-cookie')] : []);
  const ci = cookieIssues(setCookies);
  F.push(finding('cookies', 'med', ci.length === 0, { value: ci.length ? ci : null, count: setCookies.length }));
  // HTML-based checks
  let html = '';
  try { html = (await httpsR.res.text()).slice(0, 400000); } catch {}
  const mixed = (html.match(/<(script|link|img|iframe)[^>]+(src|href)=["']http:\/\/[^"']+/gi) || []).length;
  F.push(finding('mixed', 'med', mixed === 0, { count: mixed }));
  const gen = (html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']+)/i) || [])[1] || '';
  if (gen) F.push(finding('generator', 'info', true, { value: gen }));
  const extScripts = [...html.matchAll(/<script[^>]+src=["'](https?:\/\/[^"']+)/gi)].map((m) => m[1]).filter((u) => { try { return new URL(u).hostname !== host; } catch { return false; } });
  const noSri = extScripts.filter((u) => !new RegExp('src=["\']' + u.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*integrity=', 'i').test(html));
  F.push(finding('sri', 'low', noSri.length === 0, { count: noSri.length, value: noSri.slice(0, 5) }));
  // security.txt
  const st = await fetchManual('https://' + host + '/.well-known/security.txt');
  let stOk = false;
  if (st && st.status === 200) { const t = (await st.text()).slice(0, 3000); stOk = /^contact:/im.test(t); }
  F.push(finding('securitytxt', 'low', stOk));
  // DNS: CAA + DNSSEC
  const apex = apexOf(host);
  const [caa, dsec] = await Promise.all([dns(apex, 'CAA'), dns(apex, 'A')]);
  F.push(finding('caa', 'low', caa.answers.length > 0, { value: caa.answers.slice(0, 4) }));
  F.push(finding('dnssec', 'low', dsec.ad));
  // Certificate expiry
  const cert = await certInfo(host);
  if (cert && cert.found) F.push(finding('certExpiry', cert.daysLeft < 7 ? 'high' : 'med', cert.daysLeft >= 14, { days: cert.daysLeft, issuer: cert.issuer, notAfter: cert.notAfter }));
  // Exposed files (verified domains only)
  if (opts.verified) {
    const ex = await exposedFiles('https://' + host);
    F.push(finding('exposed', 'high', ex.length === 0, { value: ex }));
  }
  const g = grade(F);
  return { host, apex, ...g, findings: F, final: httpsR.final, chain: httpsR.chain, verifiedChecks: !!opts.verified, checkedAt: new Date().toISOString() };
}

// ---------- email spoofing scan ----------
const DKIM_SELECTORS = ['google', 'selector1', 'selector2', 'default', 'k1', 'k2', 'mail', 'dkim', 's1', 's2', 'smtp', 'zoho', 'mxvault', 'protonmail', 'protonmail2', 'fm1', 'mandrill', 'everlytickey1', 'sig1', 'key1', 'em', 'hs1', 'mailjet', 'sendgrid', 'smtpapi', 'resend', 'amazonses'];
async function spfLookups(record, depth = 0, seen = new Set()) {
  if (depth > 10) return 99;
  let n = 0;
  const terms = record.split(/\s+/);
  for (const t of terms) {
    const m = t.match(/^[+~?-]?(include|a|mx|ptr|exists|redirect)[:=]?(.*)$/i);
    if (!m) continue;
    n++;
    const mech = m[1].toLowerCase();
    if ((mech === 'include' || mech === 'redirect') && m[2] && !seen.has(m[2])) {
      seen.add(m[2]);
      const r = await dns(m[2], 'TXT');
      const sub = r.answers.map(txtJoin).find((x) => /^v=spf1/i.test(x));
      if (sub) n += await spfLookups(sub, depth + 1, seen);
    }
  }
  return n;
}
async function scanEmail(input, extraSelector) {
  const host = normHost(input.includes('@') ? input.split('@')[1] : input);
  if (!host || !HOST_RE.test(host)) return { error: 'host' };
  const d = host;
  const F = [];
  const [mx, txt, dmarc, mtasts, tlsrpt, bimi] = await Promise.all([dns(d, 'MX'), dns(d, 'TXT'), dns('_dmarc.' + d, 'TXT'), dns('_mta-sts.' + d, 'TXT'), dns('_smtp._tls.' + d, 'TXT'), dns('default._bimi.' + d, 'TXT')]);
  const mxList = mx.answers.map((a) => a.split(' ').pop().replace(/\.$/, ''));
  const provider = /google|googlemail/i.test(mxList.join()) ? 'Google Workspace' : /outlook|protection\.outlook/i.test(mxList.join()) ? 'Microsoft 365' : /zoho/i.test(mxList.join()) ? 'Zoho' : /protonmail/i.test(mxList.join()) ? 'Proton' : mxList.length ? 'other' : 'none';
  F.push(finding('mx', 'info', mxList.length > 0, { value: mxList, provider }));
  const spfs = txt.answers.map(txtJoin).filter((x) => /^v=spf1/i.test(x));
  let spfAll = null, lookups = 0;
  if (spfs.length === 1) {
    spfAll = (spfs[0].match(/([+~?-]?)all\b/i) || [])[1];
    lookups = await spfLookups(spfs[0]);
  }
  F.push(finding('spf', 'high', spfs.length === 1, { value: spfs, multiple: spfs.length > 1 }));
  if (spfs.length === 1) {
    F.push(finding('spfAll', 'med', spfAll === '-' || spfAll === '~', { value: spfAll === null ? '(none)' : (spfAll || '+') + 'all' }));
    F.push(finding('spfLookups', 'med', lookups <= 10, { count: lookups }));
  }
  const dm = dmarc.answers.map(txtJoin).find((x) => /^v=DMARC1/i.test(x));
  const pol = dm ? ((dm.match(/;\s*p=(\w+)/i) || [])[1] || '').toLowerCase() : '';
  const pct = dm ? +((dm.match(/pct=(\d+)/i) || [])[1] || 100) : 0;
  const rua = dm ? ((dm.match(/rua=([^;]+)/i) || [])[1] || '') : '';
  F.push(finding('dmarc', 'high', !!dm, { value: dm || null }));
  if (dm) {
    F.push(finding('dmarcPolicy', 'high', pol === 'reject' || pol === 'quarantine', { value: pol || '(none)', pct }));
    F.push(finding('dmarcReports', 'low', !!rua, { value: rua || null }));
  }
  const sels = [...new Set([...(extraSelector ? [String(extraSelector).toLowerCase().replace(/[^a-z0-9._-]/g, '')] : []), ...DKIM_SELECTORS])].filter(Boolean);
  const dk = await Promise.all(sels.map(async (s) => {
    const r = await dns(`${s}._domainkey.${d}`, 'TXT');
    const rec = r.answers.map(txtJoin).find((x) => /p=/.test(x) && (/v=DKIM1/i.test(x) || /k=rsa|k=ed25519/i.test(x) || /p=[A-Za-z0-9+/]{40,}/.test(x)));
    if (!rec) { const c = await dns(`${s}._domainkey.${d}`, 'CNAME'); if (c.answers.length) return { s, cname: c.answers[0] }; return null; }
    const key = (rec.match(/p=([A-Za-z0-9+/=]*)/) || [])[1] || '';
    return { s, bits: key ? Math.max(256, Math.round(((key.length * 3 / 4) - 38) * 8 / 256) * 256) : 0, revoked: !key };
  }));
  const dkFound = dk.filter(Boolean);
  F.push(finding('dkim', 'med', dkFound.length > 0, { value: dkFound.map((x) => x.s), note: 'common-selectors' }));
  const weak = dkFound.filter((x) => x.bits && x.bits < 1000);
  if (weak.length) F.push(finding('dkimWeak', 'med', false, { value: weak.map((x) => x.s) }));
  F.push(finding('mtasts', 'low', mtasts.answers.some((a) => /v=STSv1/i.test(a))));
  F.push(finding('tlsrpt', 'low', tlsrpt.answers.some((a) => /v=TLSRPTv1/i.test(a))));
  F.push(finding('bimi', 'info', bimi.answers.some((a) => /v=BIMI1/i.test(a))));
  const g = grade(F);
  // Ready-made records
  const incl = provider === 'Google Workspace' ? 'include:_spf.google.com ' : provider === 'Microsoft 365' ? 'include:spf.protection.outlook.com ' : provider === 'Zoho' ? 'include:zoho.eu ' : provider === 'Proton' ? 'include:_spf.protonmail.ch ' : '';
  const fixes = {
    spf: spfs.length === 1 ? (spfAll === '-' || spfAll === '~' ? null : spfs[0].replace(/\s[+?]?all\b|$/i, ' ~all').trim()) : `v=spf1 mx ${incl}~all`.replace(/\s+/g, ' '),
    dmarcNow: `v=DMARC1; p=none; rua=mailto:dmarc@${d}; fo=1`,
    dmarcTarget: `v=DMARC1; p=reject; rua=mailto:dmarc@${d}; adkim=s; aspf=s`,
    tlsrpt: `v=TLSRPTv1; rua=mailto:tls-reports@${d}`,
  };
  const spoofable = !dm || pol === 'none' || !spfs.length;
  return { domain: d, ...g, spoofable, provider, findings: F, fixes, checkedAt: new Date().toISOString() };
}

// ---------- lookalike domains ----------
const HOMO = { o: ['0'], l: ['1', 'i'], i: ['1', 'l'], e: ['3'], a: ['4'], s: ['5'], b: ['8'], g: ['9', 'q'], m: ['rn', 'nn'], w: ['vv'], d: ['cl'] };
const KEYB = { q: 'wa', w: 'qes', e: 'wrd', r: 'etf', t: 'ryg', y: 'tuh', u: 'yij', i: 'uok', o: 'ipl', p: 'ol', a: 'qsz', s: 'awdz', d: 'sefx', f: 'drgc', g: 'fthv', h: 'gyjb', j: 'hukn', k: 'jilm', l: 'kop', z: 'asx', x: 'zsdc', c: 'xdfv', v: 'cfgb', b: 'vghn', n: 'bhjm', m: 'njk' };
const TLDS = ['com', 'net', 'org', 'gr', 'eu', 'co', 'io', 'info', 'online', 'site', 'shop', 'app', 'xyz', 'store', 'support', 'live', 'top'];
function permutations(apex) {
  const dot = apex.indexOf('.');
  const name = apex.slice(0, dot), tld = apex.slice(dot + 1);
  const out = new Map();
  const add = (n, t, kind) => { const dname = `${n}.${t || tld}`; if (n.length > 1 && dname !== apex && /^[a-z0-9-]+$/.test(n) && !n.startsWith('-') && !n.endsWith('-')) out.set(dname, kind); };
  for (let i = 0; i < name.length; i++) {
    add(name.slice(0, i) + name.slice(i + 1), null, 'omission');
    add(name.slice(0, i) + name[i] + name[i] + name.slice(i + 1), null, 'repetition');
    if (i < name.length - 1) add(name.slice(0, i) + name[i + 1] + name[i] + name.slice(i + 2), null, 'transposition');
    for (const h of HOMO[name[i]] || []) add(name.slice(0, i) + h + name.slice(i + 1), null, 'homoglyph');
    for (const k of KEYB[name[i]] || '') add(name.slice(0, i) + k + name.slice(i + 1), null, 'typo');
    if (i > 0) add(name.slice(0, i) + '-' + name.slice(i), null, 'hyphen');
  }
  for (const t of TLDS) if (t !== tld) add(name, t, 'tld');
  for (const w of ['login', 'secure', 'support', 'account', 'verify', 'pay', 'online', 'app', 'gr', 'help']) { add(name + '-' + w, null, 'keyword'); add(w + '-' + name, null, 'keyword'); add(name + w, null, 'keyword'); }
  return [...out.entries()].map(([d, kind]) => ({ d, kind }));
}
async function scanLookalikes(input, limit = 400) {
  const host = normHost(input);
  if (!host || !HOST_RE.test(host)) return { error: 'host' };
  const apex = apexOf(host);
  const perms = permutations(apex).slice(0, limit);
  const live = [];
  const batch = 25;
  for (let i = 0; i < perms.length; i += batch) {
    const res = await Promise.all(perms.slice(i, i + batch).map(async (p) => {
      const [a, ns] = await Promise.all([dns(p.d, 'A'), dns(p.d, 'NS')]);
      if (!a.answers.length && !ns.answers.length) return null;
      const mx = await dns(p.d, 'MX');
      return { ...p, ip: a.answers.slice(0, 2), mx: mx.answers.length > 0 };
    }));
    live.push(...res.filter(Boolean));
  }
  // Certificate Transparency: recent certificates whose names contain the brand
  const brand = apex.split('.')[0];
  let ct = [];
  if (brand.length >= 4) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      const r = await fetch(`https://crt.sh/?q=${encodeURIComponent('%' + brand + '%')}&output=json&exclude=expired`, { headers: { 'User-Agent': UA }, signal: ctl.signal });
      clearTimeout(t);
      if (r.ok) {
        const arr = await r.json();
        const names = new Map();
        for (const c of arr) for (const n of String(c.name_value).split('\n')) {
          const nn = n.trim().toLowerCase().replace(/^\*\./, '');
          const ap = apexOf(nn);
          if (ap === apex || !nn.includes(brand)) continue;
          if (!names.has(ap) || Date.parse(c.not_before) > Date.parse(names.get(ap).since)) names.set(ap, { d: ap, since: c.not_before + 'Z', issuer: (String(c.issuer_name).match(/O=([^,]+)/) || [])[1] || '' });
        }
        ct = [...names.values()].sort((a, b) => Date.parse(b.since) - Date.parse(a.since)).slice(0, 50);
      }
    } catch {}
  }
  const risky = live.filter((x) => x.mx || ['homoglyph', 'keyword', 'typo'].includes(x.kind));
  return { domain: apex, checked: perms.length, registered: live, certificates: ct, riskyCount: risky.length, checkedAt: new Date().toISOString() };
}

// ---------- accounts ----------
async function pbkdf2(password, saltB64) {
  const salt = Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, k, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
async function authUser(req, env) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) return null;
  const s = await kv(env, 'sess:' + t, 'get');
  if (!s.v || s.v.exp < Date.now()) return null;
  const a = await kv(env, 'acc:' + s.v.email, 'get');
  return a.v ? { ...a.v, token: t } : null;
}
function planOf(acc) {
  if (!acc) return { plan: 'guest', pro: false };
  if (acc.license && acc.licenseOk) return { plan: 'pro', pro: true };
  const left = Math.ceil((acc.created + TRIAL_DAYS * 86400000 - Date.now()) / 86400000);
  if (left > 0) return { plan: 'trial', pro: true, daysLeft: left };
  return { plan: 'free', pro: false };
}
async function verifyLicense(env, key) {
  if (!env.GUMROAD_PRODUCT_ID || !key) return false;
  try {
    const r = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: new URLSearchParams({ product_id: env.GUMROAD_PRODUCT_ID, license_key: key, increment_uses_count: 'false' }) });
    const j = await r.json();
    return !!(j.success && !j.purchase?.refunded && !j.purchase?.chargebacked && !j.purchase?.subscription_ended_at && !j.purchase?.subscription_cancelled_at && !j.purchase?.subscription_failed_at);
  } catch { return false; }
}
function publicAcc(a) {
  const p = planOf(a);
  return { email: a.email, name: a.name || '', ntfy: a.ntfy, sites: a.sites || [], team: a.team || null, buyUrl: null, ...p };
}
async function rateLimit(env, req, bucket, max) {
  const ip = req.headers.get('CF-Connecting-IP') || 'x';
  const day = new Date().toISOString().slice(0, 10);
  const r = await kv(env, `rl:${bucket}:${ip}:${day}`, 'incr', { ttl: 2 * 86400000 });
  return r.n <= max;
}

// ---------- monitoring (cron) ----------
async function notify(topic, title, msg) {
  if (!topic) return;
  try { await fetch('https://ntfy.sh/' + topic, { method: 'POST', body: msg, headers: { Title: title, Tags: 'shield', Priority: '4' } }); } catch {}
}
async function runMonitoring(env) {
  const idx = await kv(env, 'index:monitored', 'get');
  const emails = (idx.v && idx.v.emails) || [];
  for (const email of emails.slice(0, 300)) {
    const a = (await kv(env, 'acc:' + email, 'get')).v;
    if (!a || !planOf(a).pro) continue;
    let changed = false;
    for (const s of a.sites || []) {
      try {
        const site = await scanSite(s.host, { verified: s.verified });
        const mail = await scanEmail(s.host);
        const prev = s.last || {};
        const alerts = [];
        if (prev.grade && site.grade && site.grade > prev.grade) alerts.push(`Website grade dropped ${prev.grade} → ${site.grade}`);
        const cert = (site.findings || []).find((f) => f.id === 'certExpiry');
        if (cert && cert.days <= 14) alerts.push(`SSL certificate expires in ${cert.days} days`);
        const ex = (site.findings || []).find((f) => f.id === 'exposed' && !f.ok);
        if (ex) alerts.push(`Exposed files found: ${ex.value.join(', ')}`);
        if (prev.mailGrade && mail.grade && mail.grade > prev.mailGrade) alerts.push(`Email protection grade dropped ${prev.mailGrade} → ${mail.grade}`);
        if (site.error || site.reachable === false) alerts.push('Website not reachable over HTTPS');
        if (s.watchLookalikes && (new Date().getUTCDay() === 1)) {
          const lk = await scanLookalikes(s.host, 250);
          const known = new Set(s.knownLookalikes || []);
          const fresh = (lk.registered || []).map((x) => x.d).filter((d) => !known.has(d));
          if (fresh.length && known.size) alerts.push(`New lookalike domains: ${fresh.slice(0, 5).join(', ')}`);
          s.knownLookalikes = [...known, ...fresh].slice(0, 500);
        }
        s.last = { grade: site.grade, score: site.score, mailGrade: mail.grade, at: Date.now() };
        s.history = [...(s.history || []).slice(-29), { at: Date.now(), grade: site.grade, mailGrade: mail.grade }];
        changed = true;
        if (alerts.length) await notify(a.ntfy, `Halewood Security: ${s.host}`, alerts.join('\n'));
      } catch {}
    }
    if (changed) await kv(env, 'acc:' + email, 'put', { v: a });
  }
}

// ---------- router ----------
export default {
  async fetch(req, env, ctx) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(req.url);
    const p = url.pathname;
    try {
      if (p === '/' ) return Response.redirect('https://halewoodsystems.com/security/', 302);
      if (p === '/health') return json({ ok: true });

      // public scans (rate limited for guests)
      if (p === '/scan/site' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const u = await authUser(req, env);
        const pl = planOf(u);
        if (!pl.pro && !(await rateLimit(env, req, 'site', FREE_DAILY))) return json({ error: 'limit' }, 429);
        let verified = false;
        if (u && pl.pro) { const h = normHost(b.url); verified = (u.sites || []).some((s) => s.verified && (h === s.host || h.endsWith('.' + s.host))); }
        const r = await scanSite(b.url, { verified });
        return json(r, r.error ? 400 : 200);
      }
      if (p === '/scan/email' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const u = await authUser(req, env);
        if (!planOf(u).pro && !(await rateLimit(env, req, 'email', FREE_DAILY))) return json({ error: 'limit' }, 429);
        const r = await scanEmail(b.domain || '', b.selector);
        return json(r, r.error ? 400 : 200);
      }
      if (p === '/scan/lookalikes' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const u = await authUser(req, env);
        const pro = planOf(u).pro;
        if (!pro && !(await rateLimit(env, req, 'look', 3))) return json({ error: 'limit' }, 429);
        const r = await scanLookalikes(b.domain || '', pro ? 400 : 120);
        if (!pro && r.registered) { r.preview = true; }
        return json(r, r.error ? 400 : 200);
      }

      // encrypted secrets (ciphertext only — key stays in the link fragment)
      if (p === '/secret' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        if (!(await rateLimit(env, req, 'secret', 60))) return json({ error: 'limit' }, 429);
        const u = await authUser(req, env);
        const maxBytes = planOf(u).pro ? 2 * 1024 * 1024 : 256 * 1024;
        const ct = String(b.ct || '');
        if (!/^[A-Za-z0-9+/=]+$/.test(ct) || ct.length > maxBytes * 1.4) return json({ error: 'size', max: maxBytes }, 400);
        const ttlH = Math.min(Math.max(+b.ttlHours || 24, 1), 24 * 7);
        const views = Math.min(Math.max(+b.views || 1, 1), 10);
        const id = randId(22);
        await kv(env, 'sec:' + id, 'put', { v: { ct, iv: String(b.iv || '').slice(0, 64), meta: String(b.meta || '').slice(0, 2000), views, exp: Date.now() + ttlH * 3600000, pw: !!b.pw, salt: String(b.salt || '').slice(0, 64) }, ttl: ttlH * 3600000 });
        return json({ ok: true, id, expires: Date.now() + ttlH * 3600000 });
      }
      let m = p.match(/^\/secret\/([A-Za-z0-9]{22})$/);
      if (m && req.method === 'GET') {
        const r = await kv(env, 'sec:' + m[1], 'peek');
        if (!r.v || r.v.exp < Date.now()) return json({ error: 'gone' }, 404);
        return json({ exists: true, pw: r.v.pw, viewsLeft: r.v.views, expires: r.v.exp });
      }
      if (m && req.method === 'POST') {
        const r = await kv(env, 'sec:' + m[1], 'consume');
        if (!r.v || r.v.exp < Date.now()) return json({ error: 'gone' }, 404);
        return json({ ct: r.v.ct, iv: r.v.iv, meta: r.v.meta, salt: r.v.salt, pw: r.v.pw, viewsLeft: r.left });
      }

      // staff training results
      if (p === '/train/result' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const code = String(b.team || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
        if (code.length < 6) return json({ error: 'team' }, 400);
        if (!(await rateLimit(env, req, 'train', 200))) return json({ error: 'limit' }, 429);
        const t = await kv(env, 'team:' + code, 'get');
        if (!t.v) return json({ error: 'team' }, 404);
        const team = t.v;
        const name = String(b.name || '').trim().slice(0, 60);
        if (name.length < 2) return json({ error: 'name' }, 400);
        team.results = team.results || [];
        team.results.push({ name, module: String(b.module || '').slice(0, 30), score: Math.max(0, Math.min(100, +b.score || 0)), at: Date.now() });
        team.results = team.results.slice(-2000);
        await kv(env, 'team:' + code, 'put', { v: team });
        return json({ ok: true, company: team.company });
      }
      m = p.match(/^\/train\/team\/([A-Z0-9]{6,12})$/);
      if (m && req.method === 'GET') { const t = await kv(env, 'team:' + m[1], 'get'); return t.v ? json({ ok: true, company: t.v.company }) : json({ error: 'team' }, 404); }
      // accounts
      if (p === '/account/signup' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const email = String(b.email || '').trim().toLowerCase();
        if (!EMAIL_RE.test(email)) return json({ error: 'email' }, 400);
        if (String(b.password || '').length < 8) return json({ error: 'password' }, 400);
        if (!(await rateLimit(env, req, 'signup', 10))) return json({ error: 'limit' }, 429);
        const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
        const acc = { email, name: String(b.name || '').slice(0, 80), salt, hash: await pbkdf2(String(b.password), salt), created: Date.now(), sites: [], ntfy: 'hws-' + randId(14).toLowerCase() };
        const c = await kv(env, 'acc:' + email, 'create', { v: acc });
        if (c.exists) return json({ error: 'exists' }, 409);
        const token = randId(40);
        await kv(env, 'sess:' + token, 'put', { v: { email, exp: Date.now() + 60 * 86400000 }, ttl: 60 * 86400000 });
        return json({ ok: true, token, account: { ...publicAcc(acc), buyUrl: env.BUY_URL } });
      }
      if (p === '/account/login' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const email = String(b.email || '').trim().toLowerCase();
        if (!EMAIL_RE.test(email)) return json({ error: 'wrong' }, 401);
        const f = await kv(env, 'fail:' + email, 'get');
        if (f.v && f.v.n >= 5 && Date.now() - f.v.t < 15 * 60000) return json({ error: 'locked' }, 429);
        const a = (await kv(env, 'acc:' + email, 'get')).v;
        const ok = a && (await pbkdf2(String(b.password || ''), a.salt)) === a.hash;
        if (!ok) {
          const n = f.v && Date.now() - f.v.t < 15 * 60000 ? f.v.n + 1 : 1;
          await kv(env, 'fail:' + email, 'put', { v: { n, t: Date.now() }, ttl: 3600000 });
          return json({ error: 'wrong' }, 401);
        }
        await kv(env, 'fail:' + email, 'del');
        const token = randId(40);
        await kv(env, 'sess:' + token, 'put', { v: { email, exp: Date.now() + 60 * 86400000 }, ttl: 60 * 86400000 });
        return json({ ok: true, token, account: { ...publicAcc(a), buyUrl: env.BUY_URL } });
      }
      if (p.startsWith('/me')) {
        const u = await authUser(req, env);
        if (!u) return json({ error: 'auth' }, 401);
        const save = async () => kv(env, 'acc:' + u.email, 'put', { v: (({ token, ...rest }) => rest)(u) });
        if (p === '/me' && req.method === 'GET') {
          if (u.license && (!u.licenseChecked || Date.now() - u.licenseChecked > 86400000)) { u.licenseOk = await verifyLicense(env, u.license); u.licenseChecked = Date.now(); await save(); }
          return json({ ...publicAcc(u), buyUrl: env.BUY_URL });
        }
        if (p === '/me/logout' && req.method === 'POST') { await kv(env, 'sess:' + u.token, 'del'); return json({ ok: true }); }
        if (p === '/me/license' && req.method === 'POST') {
          const b = await req.json().catch(() => ({}));
          const key = String(b.key || '').trim().slice(0, 100);
          const ok = await verifyLicense(env, key);
          if (!ok) return json({ error: 'license' }, 400);
          u.license = key; u.licenseOk = true; u.licenseChecked = Date.now(); await save();
          return json({ ok: true, ...publicAcc(u) });
        }
        if (p === '/me/team' && req.method === 'POST') {
          if (!planOf(u).pro) return json({ error: 'pro' }, 403);
          if (!u.team) { u.team = randId(8).toUpperCase().replace(/[^A-Z0-9]/g, 'X'); await kv(env, 'team:' + u.team, 'put', { v: { owner: u.email, company: u.name || u.email.split('@')[1], results: [] } }); await save(); }
          return json({ ok: true, team: u.team });
        }
        if (p === '/me/team' && req.method === 'GET') {
          if (!u.team) return json({ team: null, results: [] });
          const t = await kv(env, 'team:' + u.team, 'get');
          return json({ team: u.team, company: t.v && t.v.company, results: (t.v && t.v.results) || [] });
        }
        if (p === '/me/sites' && req.method === 'POST') {
          const b = await req.json().catch(() => ({}));
          const host = apexOf(normHost(b.host));
          if (!host || !HOST_RE.test(host)) return json({ error: 'host' }, 400);
          const pl = planOf(u);
          u.sites = u.sites || [];
          if (u.sites.find((s) => s.host === host)) return json({ error: 'dup' }, 409);
          if (u.sites.length >= (pl.pro ? 10 : 1)) return json({ error: 'max' }, 403);
          u.sites.push({ host, token: 'halewood-verify=' + randId(24), verified: false, watchLookalikes: true, added: Date.now() });
          await save();
          const idx = await kv(env, 'index:monitored', 'get');
          const emails = new Set((idx.v && idx.v.emails) || []); emails.add(u.email);
          await kv(env, 'index:monitored', 'put', { v: { emails: [...emails] } });
          return json({ ok: true, sites: u.sites });
        }
        m = p.match(/^\/me\/sites\/([a-z0-9.-]+)(\/verify)?$/);
        if (m) {
          const s = (u.sites || []).find((x) => x.host === m[1]);
          if (!s) return json({ error: 'nf' }, 404);
          if (m[2] && req.method === 'POST') {
            const r = await dns(s.host, 'TXT');
            const ok = r.answers.map(txtJoin).some((x) => x === s.token);
            let okFile = false;
            if (!ok) { const f = await fetchManual(`https://${s.host}/.well-known/halewood-verify.txt`); if (f && f.status === 200) okFile = (await f.text()).trim() === s.token; }
            if (ok || okFile) { s.verified = true; s.verifiedAt = Date.now(); await save(); }
            return json({ ok: s.verified, site: s });
          }
          if (req.method === 'DELETE') { u.sites = u.sites.filter((x) => x.host !== s.host); await save(); return json({ ok: true, sites: u.sites }); }
        }
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: 'server', detail: String(e && e.message || e).slice(0, 200) }, 500);
    }
  },
  async scheduled(ev, env, ctx) { ctx.waitUntil(runMonitoring(env)); },
};

// ---------- tiny key-value Durable Object ----------
export class Store {
  constructor(ctx) { this.st = ctx.storage; }
  async fetch(req) {
    const op = new URL(req.url).pathname.slice(1);
    const b = await req.json().catch(() => ({}));
    const now = Date.now();
    const cur = await this.st.get('v');
    const exp = await this.st.get('exp');
    const alive = cur !== undefined && (!exp || exp > now);
    if (op === 'get' || op === 'peek') return json({ v: alive ? cur : null });
    if (op === 'put') { await this.st.put('v', b.v); if (b.ttl) { await this.st.put('exp', now + b.ttl); await this.st.setAlarm(now + b.ttl); } return json({ ok: true }); }
    if (op === 'create') { if (alive) return json({ exists: true }); await this.st.put('v', b.v); return json({ ok: true }); }
    if (op === 'del') { await this.st.deleteAll(); return json({ ok: true }); }
    if (op === 'incr') { const n = (alive ? cur : 0) + 1; await this.st.put('v', n); if (!alive && b.ttl) { await this.st.put('exp', now + b.ttl); await this.st.setAlarm(now + b.ttl); } return json({ n }); }
    if (op === 'consume') {
      if (!alive) return json({ v: null });
      const left = (cur.views || 1) - 1;
      if (left <= 0) await this.st.deleteAll(); else await this.st.put('v', { ...cur, views: left });
      return json({ v: cur, left: Math.max(0, left) });
    }
    return json({ error: 'op' }, 400);
  }
  async alarm() { const exp = await this.st.get('exp'); if (exp && exp <= Date.now()) await this.st.deleteAll(); }
}
