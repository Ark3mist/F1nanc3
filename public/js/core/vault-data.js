// Shape of the decrypted vault, and upgrades from older versions.
import { inferPayMonths } from './budget.js';
import { recategorise, SEVEN_ELEVEN } from './rules.js';

const VERSION = 5;

export const blank = () => ({
  v: VERSION, transactions: [], rules: [], presets: {}, batches: [], draft: [], commitments: [], accounts: {}, pots: [], sync: { stamps: {}, deleted: {} },
  settings: { currency: 'MYR', categories: [], discretionary: ['Dining & Food', SEVEN_ELEVEN, 'Shopping', 'Recurring / Subscriptions'], cardMonth: 'due', lastExport: null },
});

// The first release joined this footer line to the row above it, which turned
// the last purchase on a card statement into a "finance charge".
const GLUED = /(\S)\s+CURRENT MONTH FINANCE CHARGES RATE\s*[\d.]*%?.*$/i;
const unglue = (t) => (GLUED.test(t.description) ? { ...t, description: t.description.replace(GLUED, '$1') } : t);

export function normalise(d) {
  const out = { ...blank(), ...d, settings: { ...blank().settings, ...d.settings } };
  const from = d.v ?? 1;
  if (from >= VERSION) return out;
  // Hand-set categories are not touched by any upgrade.
  if (from < 2) out.settings.discretionary = [...new Set([...out.settings.discretionary, SEVEN_ELEVEN])];
  out.transactions = recategorise(out.transactions.map(unglue), out.rules).transactions;
  out.draft = recategorise(out.draft.map(unglue), out.rules).transactions;
  out.transactions = inferPayMonths(out.transactions);
  // v5 made the passphrase optional. Asked once, never changed silently.
  out.settings.askPassphrase = true;
  out.v = VERSION;
  return out;
}

/** A plain backup is not authenticated, so check its shape before using it. */
export function looksLikeVault(d) {
  const list = (x) => x === undefined || Array.isArray(x);
  return !!d && typeof d === 'object' && Array.isArray(d.transactions) && !!d.settings && typeof d.settings === 'object'
    && (d.sync === undefined || ['stamps', 'deleted'].every((k) => d.sync?.[k] && Object.values(d.sync[k]).every(Number.isSafeInteger)))
    && ['rules', 'batches', 'draft', 'commitments', 'pots'].every((k) => list(d[k]))
    && d.transactions.every((t) => t && typeof t.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date) && Number.isSafeInteger(t.cents)
      && typeof t.description === 'string' && typeof t.category === 'string' && typeof t.account === 'string');
}
