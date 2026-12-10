/* NextDoorWeb – Offline-Modus für iPhone/iPad
   - App selbst: aus dem Speicher, im Hintergrund aktualisieren
   - Demos: liegen im Speicher "ndw-demos" (werden von der App beim Sync abgelegt)
   - Bilder/Schriften aus dem Netz (z. B. in Demos): beim ersten Laden merken, offline aus dem Speicher */
const VERSION = '202612100708';
const SHELL = 'ndw-shell-' + VERSION;
const RUNTIME = 'ndw-runtime';
const DEMOS = 'ndw-demos';
const FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'mailbox.js', 'extras.js', 'goneo.js', 'growth.js', 'kunden.js', 'sync.js', 'config.js', 'vendor/supabase.js',
  'vertraege-vorlagen.js', 'vertraege.js', 'euer.js',
  'manifest.webmanifest', 'icon.png', 'icon-512.png', 'apple-touch-icon.png',
  'fonts/inter-400.woff2', 'fonts/inter-600.woff2', 'fonts/inter-800.woff2'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('ndw-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Supabase (Daten/Login) nie zwischenspeichern
  if (url.hostname.endsWith('.supabase.co')) return;

  // Demos aus dem Offline-Speicher
  const scope = new URL(self.registration.scope);
  if (url.origin === scope.origin && url.pathname.startsWith(scope.pathname + 'demo/')) {
    e.respondWith((async () => {
      const c = await caches.open(DEMOS);
      const clean = url.origin + url.pathname;
      return (await c.match(clean)) || new Response('Diese Demo ist auf diesem Gerät noch nicht gespeichert.', {
        status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    })());
    return;
  }

  // App-Dateien: sofort aus dem Speicher, im Hintergrund neu holen
  if (url.origin === scope.origin) {
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then((res) => { if (res.ok) c.put(req, res.clone()); return res; }).catch(() => null);
      return hit || (await net) || (req.mode === 'navigate' ? c.match('index.html') : Response.error());
    })());
    return;
  }

  // Fremde Dateien (Schriften, Bilder in Demos): Netz zuerst, offline aus dem Speicher
  e.respondWith((async () => {
    const c = await caches.open(RUNTIME);
    try {
      const res = await fetch(req);
      if (res.ok || res.type === 'opaque') c.put(req, res.clone());
      return res;
    } catch {
      return (await c.match(req)) || Response.error();
    }
  })());
});
