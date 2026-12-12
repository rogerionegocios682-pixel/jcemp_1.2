// JC Emp Gestor — cache do aplicativo para abrir sem internet.
// Estratégia: navegação network-first (sempre a versão nova quando há
// rede) com fallback para a última versão guardada; bibliotecas de CDN
// cache-first; API nunca é cacheada (dados vêm do servidor ou do
// armazenamento local do próprio sistema).
const CACHE = 'jcemp-app-v1';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;
  if (url.pathname.startsWith('/api/')) return; // dados: nunca cachear

  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copia = res.clone();
          caches.open(CACHE).then((cache) => cache.put('/index.html', copia));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  const ehCdn = ['cdn.tailwindcss.com', 'unpkg.com', 'cdnjs.cloudflare.com',
                 'fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname);
  if (ehCdn || url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((guardado) => {
        const rede = fetch(event.request)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              const copia = res.clone();
              caches.open(CACHE).then((cache) => cache.put(event.request, copia));
            }
            return res;
          })
          .catch(() => guardado);
        return guardado || rede;
      })
    );
  }
});
