import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDeviceSession, openWithDeviceKey, createSession, seal, open, validateEnvelope, ITERATIONS } from '../public/js/core/crypto.js';

const PASS = 'correct horse battery';
const data = { note: 'RM 1,234.56 — ünïcode 💳', list: Array.from({ length: 5000 }, (_, i) => ({ i })) };
const code = (c) => (e) => e.code === c;

test('round trip through JSON at production strength', async () => {
  assert.ok(ITERATIONS >= 600_000);
  const s = await createSession(PASS);
  const env = JSON.parse(JSON.stringify(await seal(data, s, 1)));
  assert.deepEqual((await open(env, PASS)).data, data);
  assert.ok(!JSON.stringify(env).includes('1,234.56'));
});

test('IV and ciphertext change on every write; key is not extractable', async () => {
  const s = await createSession(PASS, 100_000);
  const [a, b] = [await seal(data, s, 1), await seal(data, s, 1)];
  assert.notEqual(a.cipher.iv, b.cipher.iv);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.equal(s.key.extractable, false);
  assert.notEqual((await createSession(PASS, 100_000)).kdf.salt, s.kdf.salt);
});

test('wrong passphrase, altered ciphertext and altered header are all rejected', async () => {
  const s = await createSession(PASS, 100_000);
  const env = await seal(data, s, 7);
  await assert.rejects(open(env, 'wrong passphrase!'), code('auth'));
  const c = env.ciphertext;
  await assert.rejects(open({ ...env, ciphertext: (c[0] === 'A' ? 'B' : 'A') + c.slice(1) }, PASS), code('auth'));
  await assert.rejects(open({ ...env, rev: 8 }, PASS), code('auth'));
  await assert.rejects(open({ ...env, savedAt: '2099-01-01' }, PASS), code('auth'));
});

test('short passphrases and malformed or hostile files are refused', async () => {
  await assert.rejects(createSession('short'), code('weak'));
  const env = await seal(data, await createSession(PASS, 100_000), 1);
  for (const bad of [null, {}, { ...env, format: 'x' }, { ...env, kdf: { ...env.kdf, iterations: 1 } },
    { ...env, kdf: { ...env.kdf, iterations: 1e10 } }]) {
    assert.throws(() => validateEnvelope(bad), code('format'));
  }
});

test('device key: opens without a passphrase, is never extractable, and is not a backup format', async () => {
  const s = await createDeviceSession();
  assert.equal(s.key.extractable, false);
  const env = await seal(data, s, 1);
  assert.deepEqual((await openWithDeviceKey(env, s.key)).data, data);
  await assert.rejects(openWithDeviceKey(env, undefined), code('format'));
  await assert.rejects(openWithDeviceKey({ ...env, rev: 2 }, s.key), code('auth'));
  await assert.rejects(openWithDeviceKey(env, (await createDeviceSession()).key), code('auth'));
  assert.throws(() => validateEnvelope(env), code('format'));
  const locked = await seal(data, await createSession(PASS, 100_000), 1);
  await assert.rejects(openWithDeviceKey(locked, s.key), code('format'));
});
