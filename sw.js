// SpesaSmart service worker: network-first con fallback offline.
// Gli aggiornamenti passano da version.json (controllato dall'app): la cache non trattiene mai i file vecchi quando c'è rete.
const CACHE = 'spesasmart-v15-14-1';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './css/styles.css', './js/main.js'];

// Il controllo aggiornamenti chiama version.json ogni minuto con un parametro
// anti-cache sempre diverso: va servito solo dalla rete, mai memorizzato.
function isVersionCheck(url) {
  return url.pathname.endsWith('/version.json');
}

// La chiave di cache ignora la query: version.json a parte, i parametri qui sono
// solo anti-cache (?v= sui fogli di stile, ?refresh= dopo un aggiornamento forzato).
// Senza questa normalizzazione ogni controllo lasciava una copia in più nella cache
// del telefono, e la pagina ricaricata con ?refresh= non si ritrovava offline.
function cacheKey(request) {
  const url = new URL(request.url);
  url.search = '';
  return url.toString();
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    // cache: 'reload' evita di precaricare copie già vecchie prese dalla cache HTTP.
    caches.open(CACHE)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' }))))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_CACHES') {
    event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k)))));
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list[0];
      if (open) {
        open.postMessage({ type: 'OPEN_VIEW', view: 'prep' });
        return open.focus();
      }
      return clients.openWindow('./');
    })
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;

  if (isVersionCheck(url)) {
    event.respondWith(fetch(new Request(event.request, { cache: 'no-store' })));
    return;
  }

  const key = cacheKey(event.request);
  event.respondWith(
    fetch(new Request(event.request, { cache: 'no-store' }))
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        return response;
      })
      .catch(() => caches.match(key).then((hit) => hit || caches.match('./index.html')))
  );
});
