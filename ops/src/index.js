// Halewood Command — operations backend: workspaces, real-time sync, feeds, AI brief
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', ...CORS } });
const rid = (n) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''); };
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const num = (v, lo, hi) => { v = +v; return isFinite(v) ? Math.max(lo, Math.min(hi, v)) : null; };

export default {
  async fetch(req, env) {
    const url = new URL(req.url); const p = url.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (p === '/health') return json({ ok: true });
    if (p === '/workspace' && req.method === 'POST') {
      const b = await req.json().catch(() => ({}));
      const id = rid(10), key = rid(24);
      const stub = env.WS.get(env.WS.idFromName(id));
      const r = await stub.fetch('https://do/init', { method: 'POST', body: JSON.stringify({ id, key, name: clip(b.name || 'Operations', 60) }) });
      if (!r.ok) return json({ error: 'init' }, 500);
      return json({ id, key });
    }
    let m = p.match(/^\/w\/([a-z0-9]{10})\/(connect|state|brief|op)$/);
    if (m) {
      const stub = env.WS.get(env.WS.idFromName(m[1]));
      return stub.fetch(new Request('https://do/' + m[2] + url.search, req));
    }
    if (p === '/feed/gdacs') {
      const c = caches.default; const ck = new Request('https://cache/gdacs');
      let r = await c.match(ck);
      if (!r) {
        const up = await fetch('https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP', { headers: { Accept: 'application/json', 'User-Agent': 'HalewoodCommand/1.0' } });
        if (!up.ok) return json({ features: [], err: up.status });
        r = new Response(await up.text(), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=300', ...CORS } });
        await c.put(ck, r.clone());
      }
      return r;
    }
    return json({ error: 'not found' }, 404);
  }
};

export class Workspace {
  constructor(state, env) { this.state = state; this.env = env; this.s = null; }
  async load() { if (!this.s) this.s = (await this.state.storage.get('s')) || null; return this.s; }
  async save() { await this.state.storage.put('s', this.s); }
  broadcast(msg, except) { const t = JSON.stringify(msg); for (const ws of this.state.getWebSockets()) { if (ws !== except) try { ws.send(t); } catch (e) {} } }
  log(text, kind) { const e = { t: Date.now(), text: clip(text, 300), kind: kind || 'info' }; this.s.log.push(e); this.s.log = this.s.log.slice(-500); return e; }
  pub() { const { key, ...rest } = this.s; return { ...rest, online: this.state.getWebSockets().length }; }

  async fetch(req) {
    const url = new URL(req.url); const p = url.pathname.slice(1);
    if (p === 'init') {
      if (await this.load()) return new Response('exists', { status: 409 });
      const b = await req.json();
      this.s = { id: b.id, key: b.key, name: b.name, created: Date.now(), incidents: [], units: [], zones: [], log: [] };
      this.log('Workspace created', 'sys'); await this.save();
      return new Response('ok');
    }
    const s = await this.load(); if (!s) return json({ error: 'workspace' }, 404);
    const key = url.searchParams.get('key') || (req.headers.get('Authorization') || '').replace('Bearer ', '');
    if (key !== s.key) return json({ error: 'key' }, 403);
    if (p === 'connect') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'ws' }, 426);
      const pair = new WebSocketPair();
      const who = clip(url.searchParams.get('who') || 'Operator', 40);
      this.state.acceptWebSocket(pair[1]); pair[1].serializeAttachment({ who });
      pair[1].send(JSON.stringify({ type: 'state', state: this.pub() }));
      this.broadcast({ type: 'presence', online: this.state.getWebSockets().length, who, joined: true }, pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    if (p === 'state') return json(this.pub());
    if (p === 'op' && req.method === 'POST') { const r = await this.apply(await req.json().catch(() => ({})), 'API'); return json(r); }
    if (p === 'brief' && req.method === 'POST') return json(await this.brief(await req.json().catch(() => ({}))));
    return json({ error: 'nf' }, 404);
  }

  async webSocketMessage(ws, msg) {
    let o; try { o = JSON.parse(msg); } catch (e) { return; }
    const who = (ws.deserializeAttachment() || {}).who || 'Operator';
    await this.load(); const r = await this.apply(o, who);
    if (r.error) ws.send(JSON.stringify({ type: 'error', error: r.error }));
  }
  async webSocketClose(ws) { this.broadcast({ type: 'presence', online: Math.max(0, this.state.getWebSockets().length - 1) }); }

  async apply(o, who) {
    const s = this.s; const op = o.op; const now = Date.now();
    const find = (arr, id) => arr.find(x => x.id === id);
    let changed = null, logE = null, quiet = false;
    if (op === 'incident.add') {
      const lat = num(o.lat, -90, 90), lng = num(o.lng, -180, 180); if (lat == null || lng == null) return { error: 'pos' };
      if (s.incidents.length >= 500) return { error: 'limit' };
      const it = { id: rid(8), type: clip(o.type || 'other', 20), title: clip(o.title || 'Incident', 80), sev: num(o.sev, 1, 4) || 2, status: 'open', lat, lng, notes: clip(o.notes, 1000), units: [], created: now, updated: now, by: who };
      s.incidents.push(it); changed = { incidents: s.incidents }; logE = this.log(`${who} opened incident "${it.title}" (S${it.sev})`, 'incident');
    } else if (op === 'incident.update') {
      const it = find(s.incidents, o.id); if (!it) return { error: 'nf' };
      const before = it.status;
      if (o.title != null) it.title = clip(o.title, 80); if (o.type != null) it.type = clip(o.type, 20);
      if (o.sev != null) it.sev = num(o.sev, 1, 4) || it.sev; if (o.notes != null) it.notes = clip(o.notes, 1000);
      if (o.status && ['open', 'responding', 'contained', 'closed'].includes(o.status)) it.status = o.status;
      if (Array.isArray(o.units)) it.units = o.units.filter(u => find(s.units, u)).slice(0, 50);
      if (o.lat != null && o.lng != null) { it.lat = num(o.lat, -90, 90); it.lng = num(o.lng, -180, 180); }
      it.updated = now; changed = { incidents: s.incidents };
      logE = this.log(before !== it.status ? `${who}: "${it.title}" → ${it.status.toUpperCase()}` : `${who} updated "${it.title}"`, 'incident');
    } else if (op === 'incident.del') {
      const it = find(s.incidents, o.id); if (!it) return { error: 'nf' };
      s.incidents = s.incidents.filter(x => x.id !== o.id); changed = { incidents: s.incidents }; logE = this.log(`${who} removed incident "${it.title}"`, 'incident');
    } else if (op === 'unit.add') {
      if (s.units.length >= 200) return { error: 'limit' };
      const u = { id: rid(8), name: clip(o.name || 'Unit', 40), kind: clip(o.kind || 'team', 20), status: 'available', lat: num(o.lat, -90, 90), lng: num(o.lng, -180, 180), seen: now };
      s.units.push(u); changed = { units: s.units }; logE = this.log(`${who} added unit ${u.name}`, 'unit');
    } else if (op === 'unit.update') {
      const u = find(s.units, o.id); if (!u) return { error: 'nf' };
      const st0 = u.status;
      if (o.name != null) u.name = clip(o.name, 40); if (o.kind != null) u.kind = clip(o.kind, 20);
      if (o.status && ['available', 'en-route', 'on-scene', 'off-duty'].includes(o.status)) u.status = o.status;
      if (o.lat != null && o.lng != null) { u.lat = num(o.lat, -90, 90); u.lng = num(o.lng, -180, 180); u.acc = num(o.acc, 0, 100000); u.seen = now; quiet = !o.status && o.name == null; }
      changed = { units: s.units };
      if (!quiet) logE = this.log(st0 !== u.status ? `${u.name} → ${u.status.toUpperCase()}` : `${who} updated unit ${u.name}`, 'unit');
    } else if (op === 'unit.del') {
      const u = find(s.units, o.id); if (!u) return { error: 'nf' };
      s.units = s.units.filter(x => x.id !== o.id); s.incidents.forEach(i => i.units = i.units.filter(x => x !== o.id));
      changed = { units: s.units, incidents: s.incidents }; logE = this.log(`${who} removed unit ${u.name}`, 'unit');
    } else if (op === 'zone.add') {
      const lat = num(o.lat, -90, 90), lng = num(o.lng, -180, 180), r = num(o.r, 0.1, 2000); if (lat == null || lng == null || r == null) return { error: 'pos' };
      if (s.zones.length >= 100) return { error: 'limit' };
      const z = { id: rid(8), name: clip(o.name || 'Zone', 50), lat, lng, r, created: now };
      s.zones.push(z); changed = { zones: s.zones }; logE = this.log(`${who} created watch zone ${z.name} (${r} km)`, 'zone');
    } else if (op === 'zone.del') {
      const z = find(s.zones, o.id); if (!z) return { error: 'nf' };
      s.zones = s.zones.filter(x => x.id !== o.id); changed = { zones: s.zones }; logE = this.log(`${who} removed zone ${z.name}`, 'zone');
    } else if (op === 'log') {
      logE = this.log(`${who}: ${clip(o.text, 280)}`, o.kind === 'alert' ? 'alert' : 'note');
    } else if (op === 'rename') {
      s.name = clip(o.name || s.name, 60); changed = { name: s.name }; logE = this.log(`${who} renamed workspace`, 'sys');
    } else return { error: 'op' };
    await this.save();
    this.broadcast({ type: 'patch', patch: changed || {}, log: logE });
    return { ok: true };
  }

  async brief(b) {
    const s = this.s;
    const open = s.incidents.filter(i => i.status !== 'closed');
    const facts = {
      workspace: s.name,
      incidents: open.map(i => ({ title: i.title, type: i.type, severity: i.sev, status: i.status, units: i.units.length, ageMin: Math.round((Date.now() - i.created) / 60000) })),
      units: s.units.map(u => ({ name: u.name, status: u.status })),
      zones: s.zones.map(z => z.name),
      zoneThreats: (b.threats || []).slice(0, 30).map(t => clip(t, 160)),
      recentLog: s.log.slice(-15).map(l => l.text)
    };
    const lang = b.lang === 'el' ? 'Greek' : 'English';
    if (this.env.AI) {
      const msgs = [
        { role: 'system', content: `You are the duty officer of an emergency operations centre. Write a concise situation report in ${lang} using ONLY the facts given. Sections: SITUATION, PRIORITIES (numbered, max 4), RESOURCES. Max 140 words. Plain text, no markdown. No invented facts.` },
        { role: 'user', content: JSON.stringify(facts) }];
      for (const model of ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct', '@cf/meta/llama-4-scout-17b-16e-instruct']) {
        try {
          const r = await this.env.AI.run(model, { messages: msgs, max_tokens: 400 });
          const txt = r && (r.response || (r.choices && r.choices[0] && r.choices[0].message && r.choices[0].message.content));
          if (txt) return { brief: String(txt).trim(), ai: true };
          this.aiErr = 'empty';
        } catch (e) { this.aiErr = String(e && e.message || e).slice(0, 200); }
      }
    }
    const lines = [`SITUATION: ${open.length} open incident(s), ${s.units.filter(u => u.status !== 'off-duty').length} unit(s) on duty.`];
    open.sort((a, b) => b.sev - a.sev).slice(0, 4).forEach((i, n) => lines.push(`${n + 1}. ${i.title} — S${i.sev}, ${i.status}, ${i.units.length} unit(s)`));
    (b.threats || []).slice(0, 4).forEach(t => lines.push('⚠ ' + clip(t, 160)));
    return { brief: lines.join('\n'), ai: false, aiErr: this.aiErr || (this.env.AI ? '' : 'nobinding') };
  }
}
