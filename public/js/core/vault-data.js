// Shape of the decrypted vault, and upgrades from older versions.
import { inferPayMonths } from './budget.js';
import { recategorise, SEVEN_ELEVEN } from './rules.js';

const VERSION = 4;

export const blank = () => ({
  v: VERSION, transactions: [], rules: [], presets: {}, batches: [], draft: [], commitments: [], accounts: {}, pots: [],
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
  out.v = VERSION;
  return out;
}
