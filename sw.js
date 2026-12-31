/* 앱 셸 캐시: 같은 출처 파일은 네트워크 우선(브라우저 HTTP 캐시도 재검증해 배포 즉시 반영), 끊기면 캐시. Google API·사진은 건드리지 않는다(사진은 페이지가 hk-photos 캐시에 직접 넣음). */
const V = 'hk-shell-v26';
const SHELL = ['./', './index.html', './g.js', './config.js', './manifest.webmanifest', './icon-192.png', './icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL))); self.skipWaiting() });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'hk-photos').map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/ph/')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const cp = r.clone(); caches.open(V).then(c => c.put(e.request, cp)); return r })
    .catch(() => caches.match(e.request).then(m => m || caches.match('./index.html'))));
});
