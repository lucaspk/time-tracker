const CACHE = 'focus-shell-v8';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/base.css',
  './css/time-tracker.css',
  './css/focus-ui.css',
  './js/app.js',
  './js/ui/dom.js',
  './js/ui/modals.js',
  './js/ui/activity-actions.js',
  './js/ui/history.js',
  './js/ui/timer-view.js',
  './js/ui/settings.js',
  './js/pwa.js',
  './js/cloud.js',
  './js/storage.js',
  './js/model.js',
  './js/sync.js',
  './js/firebase-config.js',
  './js/activities.js',
  './js/time-math.js',
  './js/timer.js',
  './js/seed.js',
  './js/weeks.js',
  './js/theme-prefs.js',
  './js/reconcile.js',
  './js/clock.js',
  './js/appearance.js',
  './js/vendor/firebase/firebase-app.js',
  './js/vendor/firebase/firebase-auth.js',
  './js/vendor/firebase/firebase-firestore.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './apple-touch-icon.png',
];
const SHELL_URLS = new Set(SHELL.map(path => new URL(path, self.location.href).href));

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE).then(cache => cache.addAll(SHELL.map(path => new Request(path, { cache: 'reload' })))).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

function isFirebaseSdk(url) {
  return url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/');
}

async function networkFirst(request, fallbackUrl) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetch(request);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (fallbackUrl) {
      const fallback = await cache.match(fallbackUrl);
      if (fallback) return fallback;
    }
    return Response.error();
  }
}

// The shell is versioned together. Reopening never waits for the network, and
// installing the next worker refreshes its complete set of static files.
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) || networkFirst(request);
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const fetching = fetch(request)
    .then(response => {
      if (response && (response.ok || response.type === 'opaque')) {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => cached);
  return cached || fetching;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(cacheFirst('./index.html'));
    return;
  }

  if (isFirebaseSdk(url)) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  if (url.origin === self.location.origin) {
    const assetUrl = new URL(url);
    assetUrl.search = '';
    if (SHELL_URLS.has(assetUrl.href)) {
      event.respondWith(cacheFirst(assetUrl.href));
      return;
    }
    const path = url.pathname;
    if (/\.(?:js|css|json)$/.test(path) || path.endsWith('/')) {
      event.respondWith(networkFirst(request, path.endsWith('/') ? './index.html' : null));
      return;
    }
    event.respondWith(staleWhileRevalidate(request));
  }
});
