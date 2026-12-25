// Offline shell + egress guard. The two generated blocks below are written by
// `npm run stamp`. Do not edit them by hand.
const VERSION = '2de736f49714';
const ASSETS = {
  'css/app.css': 'sha256-XimPgPPldL42NUQd6/hCY2COSf0JoRWyEXo6U+xazjU=',
  'icons/icon-192.png': 'sha256-RjSd/zkEL2QJ0oxJog7X5rinWkNrQfJZzHPPLpFg+KM=',
  'icons/icon-512.png': 'sha256-lNJlM0cO7lk6j9xYIb7fqErb9nEludCkpkOljJOZV38=',
  'index.html': 'sha256-cshDFqg0B7eUDkvDKj4W6n4EYUo53YRHt2C68rEShhU=',
  'js/app.js': 'sha256-xFkK9DtDjK/Cp7Q93x3U7YopInrzCkLPLC8X2QQVINM=',
  'js/core/accounts.js': 'sha256-vuVH6/oP8XzFhnvKVrHsebsKp40xo3WT+VYDIntNsEU=',
  'js/core/budget.js': 'sha256-7xQqVg8VpQwLegegN60OzS+giHXyFevh5iOZDQL8hRk=',
  'js/core/commitments.js': 'sha256-NxeA5JeP1sSS0KZnxj+qRAIbvUqdXQ0xdFG9LQLEwCU=',
  'js/core/crypto.js': 'sha256-rInb8swV19jydcOi0n4I+MjBJDaabWY/Hq1waNxRAoY=',
  'js/core/csv.js': 'sha256-xPxgY+avZJuagRrvPW+B5SGwsU+7fIGiKr9TjvPhyMY=',
  'js/core/dates.js': 'sha256-PDnALRXh58xq9IRCdrHmGSBcQRcrBBZRFnE9Zu7/+TI=',
  'js/core/dedupe.js': 'sha256-R0/3dr1BssKKjV9A+Q2LUFS4xdwtol6ydyZ7qqLnQuE=',
  'js/core/extract.js': 'sha256-0aJyF2wnL8omNxw+ti7XuwGi1ysRQrLfPpsXZMotIEU=',
  'js/core/insights.js': 'sha256-tx72a6knWfBhD5bowIBpleYrf4j2nBCWezKxAeY0MBQ=',
  'js/core/money.js': 'sha256-Dw9RjkIu3JyVr7Px8HSJz2AayEhRBqoJDL1kjFS862Q=',
  'js/core/pdf-text.js': 'sha256-874AXHzNtdvXbFDwUlDWgU2kopORMeY+Uq9dd1OEO6M=',
  'js/core/recurring.js': 'sha256-8COBC0yoUlj8j7b37Bh6wqb89GRlM+fT8B9+OlO/1d8=',
  'js/core/review.js': 'sha256-2//bt7KQDcymklhCQEaJu3vOXporz7RUsUrEpRS6vEw=',
  'js/core/rules.js': 'sha256-/IKL+2KVxM42gvw8sOlFBvGCxnCPemF3QV4YZxh3pc4=',
  'js/core/vault-data.js': 'sha256-mCFUCg5o8UGU3geOya6e+rHgD4PBE2Eth/+r0fNzVj8=',
  'js/store.js': 'sha256-3vhk4T27hUsLoh42T1hE/Sy1pcJHq554xuvVsO+E7nY=',
  'js/ui/accounts.js': 'sha256-POERAbfBFqYjSnL0ocC9H+7j7K+LZwMqKf5A27HPBts=',
  'js/ui/categories.js': 'sha256-2/KVe1rKi5vLP0ND2mE3Mi75uDE6mp7FP1zwvWiYKXg=',
  'js/ui/charts.js': 'sha256-TZYoOXjwdswKVB3FPyejGnBLy0aZIj3qoq8Nd3GPo+E=',
  'js/ui/commitments.js': 'sha256-X/EtBhaWY7KVAaK52VmyTj4d5l15OP246/bofj821FA=',
  'js/ui/dashboard.js': 'sha256-8SCdy9vwqGX+naCO53sZz3mJZmbeNUaDagVnAu7LOIk=',
  'js/ui/dom.js': 'sha256-K8tLF3ilcE6AEY6I+un7qqqqd2QkE+u0hgyWJvoAqs8=',
  'js/ui/icons.js': 'sha256-8Q6H4CUCgduP/thXchIFNiWUYtuuzNsttOhe24oB3pI=',
  'js/ui/import.js': 'sha256-9/xXSNcvhsBZsl93EKuY3fSB7gxMHP5fnN700ElTsCM=',
  'js/ui/ledger.js': 'sha256-FBKcYxPjSbV1tL6z9yaVWrrcpDT6V/wElNfMR9T3BUY=',
  'js/ui/review.js': 'sha256-JeFCo1uimP1UVli1jLIB/cNpCRvIVDNYEjAtpRaHeow=',
  'js/ui/settings.js': 'sha256-ZKqFTG9tBbaYnOsJsULUg2/Bj5HL9yUXA11lUKQJ+K4=',
  'manifest.json': 'sha256-REvEnmMxOAJ147vO68fsk+BXFnvwu0reAxZZOpYI7IM=',
  'vendor/pdfjs/pdf.min.mjs': 'sha256-UirSyDvIoAEOfwzGDQiSt3yNK/LJcC3BIogxHZQnD0I=',
  'vendor/pdfjs/pdf.worker.min.mjs': 'sha256-tMg1Pe0NiNLiAJV0op604MP/fpQuzfUe9fcVZqlmfzE=',
};

const CACHE = `f1nanc3-${VERSION}`;
const SCOPE = new URL('./', self.location).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // Each file must match its SHA-256, so a half-updated CDN or a corrupted
    // download fails the install and the old version stays in place.
    await Promise.all(Object.entries(ASSETS).map(async ([path, integrity]) => {
      const url = new URL(path, SCOPE).href;
      const res = await fetch(url, { integrity, cache: 'no-cache', credentials: 'omit' });
      if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
      await cache.put(url, res);
    }));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('f1nanc3-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// A new version waits until the user accepts it (or every tab is closed).
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  event.respondWith((async () => {
    if (request.method !== 'GET' || url.origin !== self.location.origin) return Response.error();
    const key = request.mode === 'navigate' ? new URL('index.html', SCOPE).href : url.origin + url.pathname;
    const hit = await (await caches.open(CACHE)).match(key);
    if (hit) return hit;
    // Cache evicted: fetch only files we know, still checked against their hash.
    const integrity = ASSETS[key.slice(SCOPE.length)];
    return integrity ? fetch(key, { integrity, credentials: 'omit' }) : Response.error();
  })());
});
