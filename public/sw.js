// Offline fallback only. Never cache API responses, private messages or account pages.
const CACHE = 'blizko-offline-v4';
self.addEventListener('install', event => {
    event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(['/offline.html', '/icons/icon-192.png'])).then(() => typeof self.skipWaiting === 'function' ? self.skipWaiting() : undefined));
});
self.addEventListener('activate', event => {
    event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('blizko-offline-') && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || event.request.method !== 'GET' || event.request.mode !== 'navigate' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/')) return;
    event.respondWith(fetch(event.request).catch(() => caches.match('/offline.html')));
});

self.addEventListener('push', event => {
    let data = {}; try { data = event.data ? event.data.json() : {}; } catch {}
    const url = typeof data.url === 'string' && /^\/\?(?:tab=mine&task=[\w-]+|tab=chats)$/.test(data.url) ? data.url : '/?tab=chats';
    event.waitUntil(self.registration.showNotification(typeof data.title === 'string' ? data.title.slice(0,80) : 'Blizko', {
        body: typeof data.body === 'string' ? data.body.slice(0,200) : 'There is an update in Blizko.',
        icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: typeof data.tag === 'string' ? data.tag.slice(0,200) : 'blizko-update', data: {url}
    }));
});
self.addEventListener('notificationclick', event => {
    event.notification.close();
    const path = event.notification.data?.url || '/?tab=chats';
    const url = new URL(path, self.location.origin);
    if (url.origin !== self.location.origin) return;
    event.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(async windows => {
        const app=windows.filter(client=>{const current=new URL(client.url);return current.origin===self.location.origin&&current.pathname==='/';}).sort((a,b)=>Number(b.visibilityState==='visible')-Number(a.visibilityState==='visible'))[0];
        if(app){
            const handled=await new Promise(resolve=>{
                const channel=new MessageChannel();let timer;
                const finish=value=>{clearTimeout(timer);channel.port1.close();channel.port2.close();resolve(value);};
                timer=setTimeout(()=>finish(false),1000);
                channel.port1.onmessage=event=>finish(event.data?.handled===true);
                try{app.postMessage({type:'BLIZKO_OPEN_TASK',path:url.pathname+url.search},[channel.port2]);}catch{finish(false);}
            });
            if(handled)return app.focus();
        }
        return clients.openWindow(url.href);
    }));
});
