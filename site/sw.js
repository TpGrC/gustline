// Windrova service worker: makes the site installable and opens instantly.
// Pages are network-first (always fresh); icons are cached; forecast data is never cached here.
const C = 'windrova-v38', SHELL = ['/', '/index.html', '/logo.svg', '/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/data/')) return;
  const req = e.request.mode === 'navigate' || SHELL.includes(u.pathname) ? new Request(e.request, { cache: 'no-cache' }) : e.request;
  e.respondWith(fetch(req).then(r => { if (r.ok && SHELL.includes(u.pathname)) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request).then(r => r || caches.match('/'))));
});

// Browser push for spot alerts (sent by the Windrova relay, payload encrypted per RFC 8291)
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.t || 'Windrova', { body: d.b || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: 'wr-' + (d.tok || ''), data: d,
    actions: d.tok ? [{ action: 'off', title: d.l === 'el' ? 'Σταμάτα την ειδοποίηση' : 'Stop this alert' }] : [] }));
});
self.addEventListener('notificationclick', e => {
  const d = e.notification.data || {}; e.notification.close();
  if (e.action === 'off' && d.tok) { e.waitUntil(fetch('https://windrova-api.thomaslipknot1.workers.dev/alerts/off?t=' + encodeURIComponent(d.tok) + '&l=' + (d.l === 'el' ? 'el' : 'en')).catch(() => {})); return; }
  const u = /^https:\/\/windrova\.com\//.test(d.u || '') ? d.u : '/';
  e.waitUntil(self.clients.openWindow(u));
});
