// Categories the user adds, and the "SETEL = Petrol" shortcut.
import { CATEGORIES, recategorise } from './rules.js';

export const MAX_CUSTOM = 20;
const key = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

export const allCategories = (d) => {
  const custom = d.settings.categories;
  // Custom ones sit before Transfers and Uncategorized, which end every list.
  return [...CATEGORIES.slice(0, -2), ...custom, ...CATEGORIES.slice(-2)];
};

/** Finds an existing category by its stored or displayed name, in any case. */
export const findCategory = (d, name, label = (c) => c) => allCategories(d).find((c) => key(c) === key(name) || key(label(c)) === key(name)) ?? null;

/** Returns the category for a name, creating it when it is new. */
export function ensureCategory(d, name, label) {
  const found = findCategory(d, name, label);
  if (found) return found;
  const clean = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 24) throw new Error('A category name needs 1 to 24 characters.');
  if (key(clean) === 'dining & shopping') throw new Error('That name is already used on the dashboard.');
  if (d.settings.categories.length >= MAX_CUSTOM) throw new Error(`You can add up to ${MAX_CUSTOM} categories.`);
  d.settings.categories.push(clean);
  return clean;
}

/** "SETEL = Petrol" -> { pattern, category } */
export function parseShortcut(text) {
  const m = String(text ?? '').match(/^([^=]+)=([^=]+)$/);
  const [pattern, category] = m ? [m[1].trim(), m[2].trim()] : [];
  if (!pattern || !category) throw new Error('Write it as: merchant = category. For example, SETEL = Petrol.');
  if (pattern.length < 2) throw new Error('Use at least 2 characters for the merchant.');
  return { pattern, category };
}

/** Adds or replaces the rule for a merchant and applies it to the whole ledger. */
export function remember(d, pattern, category) {
  const same = d.rules.find((r) => key(r.pattern) === key(pattern));
  if (same) Object.assign(same, { pattern, category });
  else d.rules.push({ id: crypto.randomUUID(), pattern, category });
  const r = recategorise(d.transactions, d.rules);
  d.transactions = r.transactions;
  return r.changed;
}

const every = (d, from, fn) => { for (const list of [d.transactions, d.draft, d.rules]) for (const x of list) if (x.category === from) fn(x); };

export function renameCategory(d, from, to, label) {
  const clean = String(to ?? '').trim().replace(/\s+/g, ' ');
  const clash = findCategory(d, clean, label);
  if (clash && clash !== from) throw new Error(`"${clean}" already exists.`);
  if (!clean || clean.length > 24) throw new Error('A category name needs 1 to 24 characters.');
  const swap = (xs) => xs.map((c) => (c === from ? clean : c));
  d.settings.categories = swap(d.settings.categories);
  d.settings.discretionary = swap(d.settings.discretionary);
  every(d, from, (x) => { x.category = clean; });
}

/** Removes a category with its rules. Its rows go back to the other rules. */
export function deleteCategory(d, name) {
  d.settings.categories = d.settings.categories.filter((c) => c !== name);
  d.settings.discretionary = d.settings.discretionary.filter((c) => c !== name);
  d.rules = d.rules.filter((r) => r.category !== name);
  for (const list of ['transactions', 'draft']) {
    d[list] = recategorise(d[list].map((t) => (t.category === name ? { ...t, catSource: 'none' } : t)), d.rules).transactions;
  }
}

/**
 * Sets one category on many rows. With a pattern the merchant is remembered
 * too, which can also change matching rows that were not selected.
 * Returns the row count and what bulkUndo needs to put everything back.
 */
export function bulkCategorise(d, ids, category, pattern = null) {
  const before = new Map(d.transactions.map((t) => [t.id, { category: t.category, catSource: t.catSource }]));
  const undo = { rules: structuredClone(d.rules), rows: [] };
  // With a rule the rows follow it. Without one they are fixed by hand.
  for (const t of d.transactions) if (ids.has(t.id)) Object.assign(t, { category, catSource: pattern ? 'none' : 'manual' });
  if (pattern) {
    remember(d, pattern, category);
    // A longer rule may claim a selected row. The user's choice still stands.
    for (const t of d.transactions) if (ids.has(t.id) && t.category !== category) Object.assign(t, { category, catSource: 'manual' });
  }
  let others = 0;
  for (const t of d.transactions) {
    const old = before.get(t.id);
    if (old.category === t.category && old.catSource === t.catSource) continue;
    undo.rows.push([t.id, old]);
    if (!ids.has(t.id) && old.category !== t.category) others++;
  }
  return { count: ids.size, others, undo };
}

export function bulkUndo(d, undo) {
  const old = new Map(undo.rows);
  d.rules = undo.rules;
  for (const t of d.transactions) if (old.has(t.id)) Object.assign(t, old.get(t.id));
}
