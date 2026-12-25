import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { buildHash, readReleases, stamped } from '../scripts/stamp-sw.mjs';
import { nextVersion } from '../scripts/release.mjs';

const pub = new URL('../public/', import.meta.url);
const read = (p) => readFileSync(new URL(p, pub), 'utf8');

test('sw.js lists every asset with its current hash (else run: npm run stamp)', () => {
  const { src, next } = stamped();
  assert.ok(src === next, 'public/sw.js is stale. Run: npm run stamp');
});

test('CSP keeps the required directives', () => {
  const csp = read('index.html').match(/Content-Security-Policy" content="([^"]+)"/)[1];
  for (const d of ["default-src 'self'", "connect-src 'none'", "img-src 'self' data:", "style-src 'self' 'unsafe-inline'",
    "base-uri 'none'", "form-action 'none'"]) assert.ok(csp.includes(d), d);
  assert.doesNotMatch(csp, /https?:|\*|unsafe-eval/);
});

test('app code has no network, HTML-injection or plaintext-storage calls', () => {
  const files = readdirSync(new URL('js/', pub), { recursive: true }).filter((f) => f.endsWith('.js'));
  assert.ok(files.length >= 15);
  for (const f of files) {
    // theme.js may keep one non-financial setting for the lock screen.
    const code = read(`js/${f}`).replace(f === 'theme.js' ? /localStorage\.(get|set)Item\(KEY/g : /$^/, '').replace(/^\s*(\/\/|\/?\*).*$/gm, '');
    assert.doesNotMatch(code, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|localStorage|sessionStorage/, f);
    assert.doesNotMatch(code.replace('http://www.w3.org/2000/svg', ''), /https?:\/\//, f);
  }
});

test('service worker refuses every off-origin or unknown request', async () => {
  const on = {};
  const fetched = [];
  const self = { location: new URL('https://me.github.io/F1nanc3/sw.js'), addEventListener: (t, f) => { on[t] = f; } };
  const caches = { open: async () => ({ match: async (k) => (k.endsWith('/index.html') ? 'cached' : undefined) }) };
  vm.runInNewContext(read('sw.js'), { self, caches, URL, Response: { error: () => 'refused' }, fetch: async (u) => { fetched.push(u); return 'network'; } });
  const ask = (url, method = 'GET', mode = 'cors') => { let r; on.fetch({ request: { url, method, mode }, respondWith: (p) => { r = p; } }); return r; };
  assert.equal(await ask('https://evil.example/x'), 'refused');
  assert.equal(await ask('https://me.github.io/F1nanc3/js/app.js', 'POST'), 'refused');
  assert.equal(await ask('https://me.github.io/F1nanc3/unknown'), 'refused');
  assert.equal(await ask('https://me.github.io/F1nanc3/?a=1', 'GET', 'navigate'), 'cached');
  assert.equal(await ask('https://me.github.io/F1nanc3/js/app.js'), 'network');
  assert.deepEqual(fetched, ['https://me.github.io/F1nanc3/js/app.js']);
});

test('every change ships under a new version (else run: npm run release -- "What changed")', () => {
  const [latest] = readReleases();
  assert.match(latest.version, /^\d\d\.\d\d\.\d\d-v[1-9]\d*$/);
  assert.ok(latest.notes.length);
  assert.equal(latest.build, buildHash());
  assert.ok(read('sw.js').includes(`"version":"${latest.version}"`));
});

test('version counts the updates of a day, in Malaysian time', () => {
  const at = (s) => new Date(s);
  assert.equal(nextVersion('26.12.25-v3', at('2026-12-25T10:00:00Z')), '26.12.25-v4');
  assert.equal(nextVersion('26.12.25-v9', at('2026-12-25T15:59:00Z')), '26.12.25-v10');
  assert.equal(nextVersion('26.12.25-v9', at('2026-12-25T16:01:00Z')), '26.12.26-v1');
  assert.equal(nextVersion(undefined, at('2027-01-05T00:00:00Z')), '27.01.05-v1');
});
