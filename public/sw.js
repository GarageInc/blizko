// Offline fallback only. Never cache API responses, private messages or account pages.
const CACHE = 'blizko-offline-v1';
self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline.html', '/icons/icon-192.png'])));
});
self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('blizko-offline-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || event.request.method !== 'GET' || event.request.mode !== 'navigate' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});
