export type PwaManifest = {
  id: string
  name: string
  short_name: string
  start_url: string
  scope: string
  display: string
  theme_color: string
  background_color: string
  icons: {
    src: string
    sizes: string
    type: string
    purpose: string
  }[]
}

export function createPwaManifest(): PwaManifest {
  return {
    id: './',
    name: 'Murr',
    short_name: 'Murr',
    start_url: './',
    scope: './',
    display: 'standalone',
    theme_color: '#090909',
    background_color: '#090909',
    icons: [
      {
        src: './icons/murr-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './icons/murr-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: './icons/murr-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  }
}

const PUBLIC_ASSETS = [
  './manifest.webmanifest',
  './icons/murr-192.png',
  './icons/murr-512.png',
  './icons/murr-maskable-512.png',
  './icons/apple-touch-icon.png',
  './offline.html',
]

export function createServiceWorkerSource(
  version: string,
  assetPaths: string[],
) {
  const paths = [...new Set([...assetPaths, ...PUBLIC_ASSETS])]
  const cacheName = `murr-static-${version}`

  return `
const CACHE_PREFIX = 'murr-static-';
const CACHE_NAME = ${JSON.stringify(cacheName)};
const PRECACHE_PATHS = ${JSON.stringify(paths)};
const PRECACHE_URLS = PRECACHE_PATHS.map((path) => new URL(path, self.registration.scope).href);
const OFFLINE_URL = new URL('./offline.html', self.registration.scope).href;
const APP_ROOT = new URL(self.registration.scope).pathname;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      ),
    ).then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data !== 'CHECK_AND_SKIP_WAITING') return;
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (clients) => {
        const safeClients = await Promise.all(
          clients.map(
            (client) =>
              new Promise((resolve) => {
                const channel = new MessageChannel();
                const timeout = setTimeout(() => {
                  channel.port1.close();
                  resolve(false);
                }, 750);
                channel.port1.onmessage = (reply) => {
                  clearTimeout(timeout);
                  channel.port1.close();
                  resolve(reply.data?.safe === true);
                };
                client.postMessage({ type: 'PWA_CHECK_DIRTY' }, [channel.port2]);
              }),
          ),
        );
        if (safeClients.every(Boolean)) {
          await self.skipWaiting();
        } else {
          clients.forEach((client) =>
            client.postMessage({ type: 'PWA_UPDATE_BLOCKED' }),
          );
        }
      }),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = {}; }
  const title = typeof payload.title === 'string' ? payload.title : 'Murr';
  const body = typeof payload.body === 'string' ? payload.body : 'У вас новое уведомление в Murr клане.';
  const target = payload.target && typeof payload.target === 'object' ? payload.target : {};
  const routes = {
    event: 'events', vote: 'votes', publication: 'publications', material: 'publications',
    join_application: 'account', profile: 'account', account: 'account',
  };
  const section = routes[target.kind];
  const path = section && typeof target.id === 'string'
    ? new URL('./#/' + section + (section === 'account' ? '' : '/' + encodeURIComponent(target.id)), self.registration.scope).href
    : new URL('./#/', self.registration.scope).href;
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: new URL('./icons/murr-192.png', self.registration.scope).href,
    badge: new URL('./icons/murr-192.png', self.registration.scope).href,
    data: { path },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  const targetUrl = typeof path === 'string' && path.startsWith(self.registration.scope)
    ? path
    : new URL('./#/', self.registration.scope).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
    for (const client of clients) {
      if ('navigate' in client) {
        await client.navigate(targetUrl);
        return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  }));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (/\\/(?:functions|auth|rest)\\/v1\\//.test(url.pathname)) return;

  if (request.mode === 'navigate' && url.pathname === APP_ROOT) {
    event.respondWith(
      fetch(request).catch(async () =>
        (await caches.match(OFFLINE_URL)) ??
          new Response('Нет подключения к интернету.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          }),
      ),
    );
    return;
  }

  if (!PRECACHE_URLS.includes(url.href)) return;
  event.respondWith(
    caches.open(CACHE_NAME).then(async (cache) =>
      (await cache.match(request)) ?? fetch(request),
    ),
  );
});
`
}
