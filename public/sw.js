// Offline shell + egress guard. The two generated blocks below are written by
// `npm run stamp`. Do not edit them by hand.
const VERSION = '3e87b6dce7ae';
const ASSETS = {
  'css/app.css': 'sha256-vWGav+GxO45MYLiyPF+WugaOEqcxJBV0FIPrRMuksDk=',
  'icons/icon-192.png': 'sha256-RjSd/zkEL2QJ0oxJog7X5rinWkNrQfJZzHPPLpFg+KM=',
  'icons/icon-512.png': 'sha256-lNJlM0cO7lk6j9xYIb7fqErb9nEludCkpkOljJOZV38=',
  'index.html': 'sha256-cshDFqg0B7eUDkvDKj4W6n4EYUo53YRHt2C68rEShhU=',
  'js/app.js': 'sha256-xRtn7JQts3dvK6mRROU0KJxgxBFW1zVUWDWSpqntSi8=',
  'js/core/accounts.js': 'sha256-vuVH6/oP8XzFhnvKVrHsebsKp40xo3WT+VYDIntNsEU=',
  'js/core/budget.js': 'sha256-7xQqVg8VpQwLegegN60OzS+giHXyFevh5iOZDQL8hRk=',
  'js/core/commitments.js': 'sha256-NxeA5JeP1sSS0KZnxj+qRAIbvUqdXQ0xdFG9LQLEwCU=',
  'js/core/crypto.js': 'sha256-rInb8swV19jydcOi0n4I+MjBJDaabWY/Hq1waNxRAoY=',
  'js/core/csv.js': 'sha256-xPxgY+avZJuagRrvPW+B5SGwsU+7fIGiKr9TjvPhyMY=',
  'js/core/custom.js': 'sha256-DAsTXH+fGFAAp9ZTwRFy7odX4Hr4ZpbfruHq1m3yws0=',
  'js/core/dates.js': 'sha256-PDnALRXh58xq9IRCdrHmGSBcQRcrBBZRFnE9Zu7/+TI=',
  'js/core/dedupe.js': 'sha256-R0/3dr1BssKKjV9A+Q2LUFS4xdwtol6ydyZ7qqLnQuE=',
  'js/core/extract.js': 'sha256-0aJyF2wnL8omNxw+ti7XuwGi1ysRQrLfPpsXZMotIEU=',
  'js/core/insights.js': 'sha256-tx72a6knWfBhD5bowIBpleYrf4j2nBCWezKxAeY0MBQ=',
  'js/core/money.js': 'sha256-Dw9RjkIu3JyVr7Px8HSJz2AayEhRBqoJDL1kjFS862Q=',
  'js/core/pdf-text.js': 'sha256-874AXHzNtdvXbFDwUlDWgU2kopORMeY+Uq9dd1OEO6M=',
  'js/core/recurring.js': 'sha256-MuPC/7kIT17+Q+oygXUlkmadvCikPtrIrmKIeAcDXEk=',
  'js/core/review.js': 'sha256-OQMWnB7HpsgAhBRsqiLhoEx6vxc2hc/y7PV5dqbJY1Q=',
  'js/core/rules.js': 'sha256-/IKL+2KVxM42gvw8sOlFBvGCxnCPemF3QV4YZxh3pc4=',
  'js/core/savings.js': 'sha256-qSjzmeqNPH5Azda7OXdTnTPhZoqBdNKwYtPKDXZvm1o=',
  'js/core/vault-data.js': 'sha256-QDlnQPL8PR3JwnulK2wtFBjDufqcTCaoX72vpQAKK94=',
  'js/store.js': 'sha256-3vhk4T27hUsLoh42T1hE/Sy1pcJHq554xuvVsO+E7nY=',
  'js/ui/accounts.js': 'sha256-POERAbfBFqYjSnL0ocC9H+7j7K+LZwMqKf5A27HPBts=',
  'js/ui/categories.js': 'sha256-OQxwDVZ4jvP+gfPbGU5FRuYF5YJK9bOmEkNbJbh+Wuc=',
  'js/ui/charts.js': 'sha256-WGy1EHexz8BK6MirteXRbrHn/cyWwAbG9RO+u5hZ+rE=',
  'js/ui/commitments.js': 'sha256-NY1uXSLCjvPi3+I2JnCgmmf3kZaGXM5kq7YeBM4JtqY=',
  'js/ui/dashboard.js': 'sha256-8EalAd3Xu7Ufm4nWGCjutoZJA1nNnkAms4+X2E/dZec=',
  'js/ui/dom.js': 'sha256-K8tLF3ilcE6AEY6I+un7qqqqd2QkE+u0hgyWJvoAqs8=',
  'js/ui/icons.js': 'sha256-OgyYl+1+cTOdf8Yk4gWmTxV3J+oMFYgLnW0WZjQ5k5w=',
  'js/ui/import.js': 'sha256-9/xXSNcvhsBZsl93EKuY3fSB7gxMHP5fnN700ElTsCM=',
  'js/ui/ledger.js': 'sha256-Gipn1hHI98ewnstZcKz49yrPQ0poVIdwCRUSzjYhCjs=',
  'js/ui/plan.js': 'sha256-NVF5r+UXjAh78xfeOmNXMxdh88OrhuSpGnN7Rzuvijc=',
  'js/ui/review.js': 'sha256-JeFCo1uimP1UVli1jLIB/cNpCRvIVDNYEjAtpRaHeow=',
  'js/ui/savings.js': 'sha256-FPueNM8rQ0ZjugbfFAGHIqmWp6BGqhk7gg8CNUDoXOY=',
  'js/ui/settings.js': 'sha256-VIm0qzFCqOA3M1qPfdenz0p6deHQBaQ2QcCJVPOU7d0=',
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
