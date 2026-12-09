/* سرویس‌ورکر اپ آفلاین «ساعت کار»:
   - تمام فایل‌های اپ در install پیش‌کش می‌شوند تا بعد از نصب ۱۰۰٪ بدون اینترنت اجرا شود
   - استراتژی Cache-First با به‌روزرسانی پس‌زمینه (Stale-While-Revalidate) برای بازشدن آنی
   - هیچ درخواست خارجی‌ای ارسال نمی‌شود */
const CACHE = 'saatkar-offline-v2';
const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './js/jalali.js',
  './js/db.js',
  './js/xlsx.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-48.png',
  './icons/favicon-16.png',
  './icons/favicon-32.png',
  './fonts/Vazirmatn-Regular.woff2',
  './fonts/Vazirmatn-SemiBold.woff2',
  './fonts/Vazirmatn-Bold.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // استراتژی Cache-First + تازه‌سازی پس‌زمینه: اپ فوراً حتی در حالت آفلاین یا اینترنت ضعیف باز می‌شود
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        event.waitUntil(networkFetch);
        return cached;
      }
      return networkFetch.then((res) => res || caches.match('./index.html'));
    }),
  );
});
