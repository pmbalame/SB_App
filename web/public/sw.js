// Service worker simples: guarda a "casca" da aplicação para abrir rapidamente e funcionar sem rede.
// Os pedidos à API vão sempre à rede (dados em tempo real).
const CACHE = 'stayplus-v3';
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/logo-192.png', '/logo.svg'])));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api') || url.pathname.startsWith('/__/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/'))),
  );
});

// ---- Push notifications (Firebase Cloud Messaging, web) ----
// FCM delivers { notification: { title, body, icon }, data: { link, ... } }. When a page of the app is
// visible the in-app bell/toast already shows the alert, so the system notification is skipped.
self.addEventListener('push', (e) => {
  let msg = {};
  try { msg = e.data ? e.data.json() : {}; } catch { msg = { notification: { title: e.data?.text() } }; }
  const n = msg.notification || {};
  const data = msg.data || {};
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    if (list.some((c) => c.visibilityState === 'visible')) return undefined;
    return self.registration.showNotification(n.title || 'Stay+ Salon', {
      body: n.body || '', icon: n.icon || '/logo-192.png', badge: '/favicon.png', tag: data.type || undefined, data,
    });
  }));
});

// Clicking a notification focuses the app (or opens it) on the screen the alert points to.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const link = e.notification.data?.link || '/';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const c = list[0];
    if (c) { c.postMessage({ type: 'open', link }); return c.focus(); }
    return self.clients.openWindow(link);
  }));
});
