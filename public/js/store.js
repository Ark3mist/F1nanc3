// Encrypted persistence. Plaintext exists only in this module's `data`.
import { createSession, seal, open, validateEnvelope, VaultError } from './core/crypto.js';

const DB = 'f1nanc3';
const STORE = 'vault';
const KEY = 'main';

let data = null;
let session = null;
let token = null; // IV of the envelope we last read or wrote
let queue = Promise.resolve();
let failure = null;
const listeners = new Set();
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('f1nanc3') : null;

const blank = () => ({
  v: 1, transactions: [], rules: [], presets: {}, batches: [], draft: [],
  settings: { currency: 'MYR', discretionary: ['Dining & Food', 'Shopping', 'Recurring / Subscriptions'], lastExport: null },
});
const normalise = (d) => ({ ...blank(), ...d, settings: { ...blank().settings, ...d.settings } });

function openDb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => {
      r.result.onversionchange = () => r.result.close();
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  });
}

async function readEnvelope() {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).get(KEY);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => reject(r.error);
    });
  } finally { db.close(); }
}

/** Compare-and-swap in one transaction, so a second tab cannot overwrite us. */
async function writeEnvelope(envelope, expected) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite', { durability: 'strict' });
      const store = tx.objectStore(STORE);
      let conflict = false;
      const get = store.get(KEY);
      get.onsuccess = () => {
        if (expected !== undefined && (get.result?.cipher.iv ?? null) !== expected) {
          conflict = true;
          tx.abort();
        } else store.put(envelope, KEY);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(conflict
        ? new VaultError('conflict', 'The vault was changed in another tab. Lock and unlock to load the latest version.')
        : tx.error ?? new Error('Storage write failed'));
    });
  } finally { db.close(); }
}

function adopt(opened, envelope) {
  data = normalise(opened.data);
  session = opened.session;
  token = envelope.cipher.iv;
  failure = null;
}

export const state = () => data;
export const exists = async () => (await readEnvelope()) !== null;
export const onError = (fn) => listeners.add(fn);

export async function create(passphrase) {
  const s = await createSession(passphrase);
  const env = await seal(blank(), s, 1);
  await writeEnvelope(env, null);
  adopt({ data: blank(), session: s }, env);
  navigator.storage?.persist?.().catch(() => {});
}

export async function unlock(passphrase) {
  const env = await readEnvelope();
  if (!env) throw new VaultError('missing', 'No vault on this device.');
  adopt(await open(env, passphrase), env);
  navigator.storage?.persist?.().catch(() => {});
}

function save() {
  // One bad write stops the queue: retrying over a conflict would lose data.
  queue = queue.then(async () => {
    if (failure) throw failure;
    const current = await readEnvelope();
    const env = await seal(data, session, (current?.rev ?? 0) + 1);
    await writeEnvelope(env, token);
    token = env.cipher.iv;
  }).catch((e) => {
    failure = e;
    listeners.forEach((f) => f(e));
  });
  return queue;
}

/** Change the vault and persist it. Rejects if the encrypted write failed. */
export async function update(fn) {
  const result = fn(data);
  await save();
  if (failure) throw failure;
  return result;
}

export const flush = () => queue;

export async function changePassphrase(current, next) {
  await queue;
  await open(await readEnvelope(), current); // proves the person knows the old one
  const old = session;
  session = await createSession(next);
  await save();
  if (failure) { session = old; throw failure; }
}

export async function exportVault() {
  await update((d) => { d.settings.lastExport = new Date().toISOString(); });
  return readEnvelope();
}

/** Decrypt a backup without touching the stored vault. */
export async function inspectBackup(text, passphrase) {
  let env;
  try { env = JSON.parse(text); } catch { throw new VaultError('format', 'This is not a valid F1nanc3 vault file.'); }
  validateEnvelope(env);
  const opened = await open(env, passphrase);
  return { env, opened, count: opened.data.transactions?.length ?? 0 };
}

/** Only called with a backup that has already been decrypted successfully. */
export async function restore({ env, opened }) {
  await queue;
  await writeEnvelope(env);
  adopt(opened, env);
  channel?.postMessage('lock');
}

export async function wipe() {
  const db = await openDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  channel?.postMessage('lock');
  await new Promise((resolve) => {
    const r = indexedDB.deleteDatabase(DB);
    r.onsuccess = r.onerror = r.onblocked = resolve;
  });
}

/** Reloading discards the whole JS heap: key, ledger and rendered rows. */
export async function lock({ broadcast = true } = {}) {
  if (broadcast) channel?.postMessage('lock');
  document.body.replaceChildren();
  await queue;
  location.reload();
}

channel?.addEventListener('message', (e) => {
  if (e.data === 'lock' && data) lock({ broadcast: false });
});
