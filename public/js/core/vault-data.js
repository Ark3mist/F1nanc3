// Shape of the decrypted vault, and upgrades from older versions.
import { recategorise, SEVEN_ELEVEN } from './rules.js';

export const blank = () => ({
  v: 2, transactions: [], rules: [], presets: {}, batches: [], draft: [],
  settings: { currency: 'MYR', discretionary: ['Dining & Food', SEVEN_ELEVEN, 'Shopping', 'Recurring / Subscriptions'], lastExport: null },
});
export function normalise(d) {
  const out = { ...blank(), ...d, settings: { ...blank().settings, ...d.settings } };
  if ((d.v ?? 1) < 2) {
    // v2 added the 7-Eleven category. Hand-set categories are not touched.
    out.v = 2;
    out.settings.discretionary = [...new Set([...out.settings.discretionary, SEVEN_ELEVEN])];
    out.transactions = recategorise(out.transactions, out.rules).transactions;
  }
  return out;
}
