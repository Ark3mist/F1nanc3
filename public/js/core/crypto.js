// Vault envelope: PBKDF2-SHA-256 -> AES-256-GCM, via native Web Crypto only.
// The same envelope is stored in IndexedDB and written to backup files.

export const FORMAT = 'f1nanc3-vault';
export const ITERATIONS = 600_000;
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 5_000_000; // a hostile backup must not hang the device
export const MIN_PASSPHRASE = 12;

const te = new TextEncoder();
const td = new TextDecoder();

export class VaultError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const random = (n) => crypto.getRandomValues(new Uint8Array(n));

/** Everything readable in the header is authenticated, so edits are detected. */
function headerBytes(e) {
  return te.encode(JSON.stringify([e.format, e.version, e.kdf.name, e.kdf.hash,
    e.kdf.iterations, e.kdf.salt, e.cipher.name, e.rev, e.savedAt]));
}

export async function deriveKey(passphrase, kdf) {
  const base = await crypto.subtle.importKey('raw', te.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(kdf.salt), iterations: kdf.iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}

/** Fresh salt + non-extractable key. */
export async function createSession(passphrase, iterations = ITERATIONS) {
  if ((passphrase ?? '').length < MIN_PASSPHRASE) {
    throw new VaultError('weak', `Use at least ${MIN_PASSPHRASE} characters.`);
  }
  const kdf = { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toBase64(random(16)) };
  return { key: await deriveKey(passphrase, kdf), kdf };
}

/**
 * No passphrase: a random key that the browser keeps and never reveals. It
 * keeps the storage format and damage detection the same, but anyone who can
 * open the app on this device can read the ledger.
 */
export const isDeviceKdf = (kdf) => kdf?.name === 'DEVICE';
export async function createDeviceSession(key) {
  return { key: key ?? await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
    kdf: { name: 'DEVICE', hash: 'none', iterations: 0, salt: '' } };
}

/** Encrypt with a new random 96-bit IV on every call. */
export async function seal(data, session, rev) {
  const iv = random(12);
  const envelope = {
    format: FORMAT, version: 1, rev, savedAt: new Date().toISOString(),
    kdf: { ...session.kdf }, cipher: { name: 'AES-256-GCM', iv: toBase64(iv) },
  };
  const ct = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: headerBytes(envelope), tagLength: 128 },
    session.key, te.encode(JSON.stringify(data)),
  );
  envelope.ciphertext = toBase64(new Uint8Array(ct));
  return envelope;
}

export function validateEnvelope(e) {
  const ok = e && typeof e === 'object' && e.format === FORMAT && e.version === 1
    && Number.isInteger(e.rev) && typeof e.savedAt === 'string'
    && e.kdf?.name === 'PBKDF2' && e.kdf.hash === 'SHA-256' && typeof e.kdf.salt === 'string'
    && Number.isInteger(e.kdf.iterations) && e.cipher?.name === 'AES-256-GCM'
    && typeof e.cipher.iv === 'string' && typeof e.ciphertext === 'string';
  if (!ok) throw new VaultError('format', 'This is not a valid F1nanc3 vault file.');
  if (e.kdf.iterations < MIN_ITERATIONS || e.kdf.iterations > MAX_ITERATIONS) {
    throw new VaultError('format', 'The vault file has unsafe key-derivation settings.');
  }
  return e;
}

export async function open(envelope, passphrase) {
  validateEnvelope(envelope);
  return decrypt(envelope, () => deriveKey(passphrase, envelope.kdf), 'Wrong passphrase, or the vault data is damaged.');
}

/** Opens a vault that has no passphrase. Never used for backup files. */
export async function openWithDeviceKey(envelope, key) {
  if (!isDeviceKdf(envelope?.kdf) || !key) throw new VaultError('format', 'The key for this vault is missing. Restore a backup.');
  return decrypt(envelope, () => key, 'The vault data is damaged. Restore a backup.');
}

async function decrypt(envelope, getKey, message) {
  try {
    const key = await getKey();
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: fromBase64(envelope.cipher.iv), additionalData: headerBytes(envelope), tagLength: 128 },
      key, fromBase64(envelope.ciphertext),
    );
    return { data: JSON.parse(td.decode(plain)), session: { key, kdf: { ...envelope.kdf } } };
  } catch {
    // GCM cannot tell a wrong key from tampered data. Neither can we.
    throw new VaultError('auth', message);
  }
}
