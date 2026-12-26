// Encrypted persistence. Plaintext exists only in this module's `data`.
import { mergeVaults, snapshot, track } from './core/merge.js';
import { blank, looksLikeVault, normalise } from './core/vault-data.js';
import { createDeviceSession, createSession, isDeviceKdf, open, openWithDeviceKey, seal, validateEnvelope, VaultError } from './core/crypto.js';

const DB = 'f1nanc3';
const STORE = 'vault';
const KEY = 'main';
const DEVICE = 'device'; // the key itself, only while there is no passphrase
const PLAIN = 'safevault-plain';

let data = null;
let session = null;
let token = null; // IV of the envelope we last read or wrote
let queue = Promise.resolve();
let failure = null;
let seen = new Map(); // what the vault looked like after the last change
let beforeMerge = null;
const listeners = new Set();
const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel('f1nanc3') : null;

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

async function readEnvelope(what = KEY) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).get(what);
      r.onsuccess = () => resolve(r.result ?? null);
      r.onerror = () => reject(r.error);
    });
  } finally { db.close(); }
}

/** Compare-and-swap in one transaction, so a second tab cannot overwrite us. */
async function writeEnvelope(envelope, expected, using = session) {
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
        } else {
          store.put(envelope, KEY);
          // Same transaction, so vault and key can never disagree.
          if (isDeviceKdf(envelope.kdf)) store.put(using.key, DEVICE); else store.delete(DEVICE);
        }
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
  seen = snapshot(data);
  session = opened.session;
  token = envelope.cipher.iv;
  failure = null;
}

export const state = () => data;
export const exists = async () => (await readEnvelope()) !== null;
export const onError = (fn) => listeners.add(fn);

export const hasPassphrase = () => !!session && !isDeviceKdf(session.kdf);
const persist = () => navigator.storage?.persist?.().catch(() => {});

/** Opens the app when no passphrase is set. False when one is needed. */
export async function openDirectly() {
  let env = await readEnvelope();
  if (!env) {
    const s = await createDeviceSession();
    env = await seal(blank(), s, 1);
    try { await writeEnvelope(env, null, s); } catch (e) {
      if (e.code !== 'conflict') throw e;
      env = await readEnvelope(); // another tab was first
    }
  }
  if (!isDeviceKdf(env.kdf)) return false;
  adopt(await openWithDeviceKey(env, await readEnvelope(DEVICE)), env);
  persist();
  return true;
}

export async function unlock(passphrase) {
  const env = await readEnvelope();
  if (!env) throw new VaultError('missing', 'No vault on this device.');
  adopt(await open(env, passphrase), env);
  persist();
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
  seen = track(seen, data);
  await save();
  if (failure) throw failure;
  return result;
}

export const flush = () => queue;

async function useSession(next) {
  const old = session;
  session = next;
  await save();
  if (failure) { session = old; throw failure; }
}

/** Pass null as `next` to remove the passphrase, or null as `current` when there is none. */
export async function setPassphrase(current, next) {
  await queue;
  if (hasPassphrase()) await open(await readEnvelope(), current); // proves the person knows it
  await useSession(next === null ? await createDeviceSession() : await createSession(next));
}

/** Right after unlocking, the passphrase has just been proved. */
export async function dropPassphrase() {
  await queue;
  await useSession(await createDeviceSession());
}

/**
 * With a vault passphrase the file is the vault itself. Without one, the file
 * is protected by `passphrase` if given, else it is readable by anyone.
 */
export async function exportVault(passphrase = '') {
  const protect = !hasPassphrase() && passphrase ? await createSession(passphrase) : null;
  await update((d) => { d.settings.lastExport = new Date().toISOString(); });
  if (hasPassphrase()) return readEnvelope();
  if (protect) return seal(data, protect, 1);
  return { format: PLAIN, version: 1, savedAt: new Date().toISOString(), data };
}

/** Reads a backup without touching the stored vault. */
export async function inspectBackup(text, passphrase) {
  const bad = () => new VaultError('format', 'This is not a valid SafeVault backup.');
  let env;
  try { env = JSON.parse(text); } catch { throw bad(); }
  let opened;
  if (env?.format === PLAIN) {
    if (env.version !== 1) throw bad();
    opened = { data: env.data };
  } else {
    validateEnvelope(env);
    if (!passphrase) throw new VaultError('auth', 'This backup is protected. Enter its passphrase.');
    opened = await open(env, passphrase);
  }
  if (!looksLikeVault(opened.data)) throw bad();
  return { env, opened, count: opened.data.transactions.length };
}

/**
 * Replaces the vault with an inspected backup. The device keeps its own
 * setting: with a passphrase it stays, without one none appears. From the
 * lock screen there is no session, so the backup's passphrase is used.
 */
export async function restore({ env, opened }) {
  await queue;
  const next = session ?? opened.session ?? await createDeviceSession();
  const content = normalise(opened.data);
  if (isDeviceKdf(next.kdf)) delete content.settings.askPassphrase;
  const sealed = await seal(content, next, (env.rev ?? 0) + 1);
  await writeEnvelope(sealed, undefined, next);
  adopt({ data: content, session: next }, sealed);
  channel?.postMessage('lock');
}

/** What combining would do. Nothing is changed. */
export const previewMerge = ({ opened }) => mergeVaults(structuredClone(data), normalise(structuredClone(opened.data)));

async function replaceData(next) {
  await queue;
  data = next;
  seen = snapshot(data);
  await save();
  if (failure) throw failure;
}

export async function applyMerge({ data: merged }) {
  const old = structuredClone(data);
  await replaceData(merged);
  beforeMerge = old;
}
export const canUndoMerge = () => beforeMerge !== null;
/** Until the app is closed. Changes made since the merge are lost too. */
export async function undoMerge() {
  const old = beforeMerge;
  beforeMerge = null;
  await replaceData(old);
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
