// Offline shell + egress guard. The two generated blocks below are written by
// `npm run stamp`. Do not edit them by hand.
const VERSION = 'b223d7cc9fe8';
const ASSETS = {
  'css/app.css': 'sha256-Dp1LDsEpIg52lM8KBiyQqzTEQiZKGEaMolVzrPrbZ1s=',
  'icons/icon-192.png': 'sha256-nmzAfsbrB4cbYSn3yXJXjeGkmgIwM6bSivGTGQqD9YQ=',
  'icons/icon-512.png': 'sha256-OQv9xpG89DQUzYoAZNz1Gl35f+Rp9DUT9gpezp7F7mo=',
  'index.html': 'sha256-UVmobHM0sA05LoIi8JdC4J3fau5yV86Sa7uaVTat5q4=',
  'js/app.js': 'sha256-xXqcGrSfzoWD+eE9xMNY43TsHSfuQjS+sZD1O4wWimg=',
  'js/core/crypto.js': 'sha256-rInb8swV19jydcOi0n4I+MjBJDaabWY/Hq1waNxRAoY=',
  'js/core/csv.js': 'sha256-xPxgY+avZJuagRrvPW+B5SGwsU+7fIGiKr9TjvPhyMY=',
  'js/core/dates.js': 'sha256-PDnALRXh58xq9IRCdrHmGSBcQRcrBBZRFnE9Zu7/+TI=',
  'js/core/dedupe.js': 'sha256-AzlHPIZOiBPb1qCh2bpDxldX5oImQibut5vikZcApbA=',
  'js/core/extract.js': 'sha256-H69fefFA/JRM+rwX4ZN7fpejAyErZehemewW6n1naHA=',
  'js/core/insights.js': 'sha256-YuwwTHiWupO3IQFvKHbNcTPCHoDy1lc7hZTtzhIMKFI=',
  'js/core/money.js': 'sha256-Dw9RjkIu3JyVr7Px8HSJz2AayEhRBqoJDL1kjFS862Q=',
  'js/core/pdf-text.js': 'sha256-874AXHzNtdvXbFDwUlDWgU2kopORMeY+Uq9dd1OEO6M=',
  'js/core/recurring.js': 'sha256-ANXM7r1Q//fb9lqhPB0oYzXp7jen1KXCT7PlXe29jt4=',
  'js/core/rules.js': 'sha256-P3/+jIhIkW746fXjH1zNDT5uvkzLi/3VUTaiEvHLomk=',
  'js/core/vault-data.js': 'sha256-lrLDnnpIi/Hlw3DwnIXaF/aLa82WrGgUWKQzgbIzjL8=',
  'js/store.js': 'sha256-3vhk4T27hUsLoh42T1hE/Sy1pcJHq554xuvVsO+E7nY=',
  'js/ui/charts.js': 'sha256-c/AQ7qFXCIslTkn1XVVp9oqXblGOh5Xhtps7ajaZ854=',
  'js/ui/dashboard.js': 'sha256-MjxhTjn2M2MWKtSaofT47ol7dVeI1bPEHlGE+qewaB4=',
  'js/ui/dom.js': 'sha256-K8tLF3ilcE6AEY6I+un7qqqqd2QkE+u0hgyWJvoAqs8=',
  'js/ui/import.js': 'sha256-FDkg0wtEGlBZfl7/Y1y1OTWeViBiIsFYVggv77kgSVk=',
  'js/ui/ledger.js': 'sha256-IEljKDrAevY9aMbrKP+7KIn4sZ2cgSvxoWqk0wh6Vg8=',
  'js/ui/settings.js': 'sha256-y04vRUcnsDuVsouTEguJDRf4OFvCZ6c4CP/XxUvZnfM=',
  'manifest.json': 'sha256-y1DuwNkgM9GdiKFB1z7hkocUIALf+o1GKFHNxX/nwnI=',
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
