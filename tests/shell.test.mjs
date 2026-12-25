import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { stamped } from '../scripts/stamp-sw.mjs';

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
    const code = read(`js/${f}`).replace(/^\s*(\/\/|\/?\*).*$/gm, '');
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
