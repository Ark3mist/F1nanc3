// How categories look and read. Presentation only: the stored names in
// core/rules.js do not change, so existing vaults, rules and backups still work.
import { CATEGORIES, DEBT, FAMILY, RECURRING, SEVEN_ELEVEN, UNCATEGORIZED } from '../core/rules.js';

const LABELS = { [DEBT]: 'Debt & Outstanding', [RECURRING]: 'Recurrent / Subs', 'Transport & Fuel': 'Transport' };
export const label = (c) => LABELS[c] ?? c;
export const categoryOptions = () => CATEGORIES.map((c) => [c, label(c)]);

/** Dashboard groups, in fixed order. A colour always means the same group. */
export const GROUPS = [
  { name: 'Groceries', short: 'Groceries', color: '#10B981', icon: 'cart', cats: ['Groceries'] },
  { name: label(DEBT), short: 'Debt', color: '#64748B', icon: 'card', cats: [DEBT] },
  { name: label(RECURRING), short: 'Recurring', color: '#F59E0B', icon: 'repeat', cats: [RECURRING] },
  { name: 'Transport', short: 'Transport', color: '#38BDF8', icon: 'car', cats: ['Transport & Fuel'] },
  { name: 'Dining & Shopping', short: 'Dining', color: '#8B5CF6', icon: 'fork', cats: ['Dining & Food', 'Shopping'] },
  { name: SEVEN_ELEVEN, short: '7-Eleven', color: '#FB7185', icon: 'store', cats: [SEVEN_ELEVEN] },
  { name: 'Healthcare', short: 'Health', color: '#A3E635', icon: 'health', cats: ['Healthcare'] },
  { name: FAMILY, short: 'Family', color: '#E879F9', icon: 'people', cats: [FAMILY] },
  { name: UNCATEGORIZED, short: 'Untagged', color: '#CBD5E1', icon: 'question', cats: [UNCATEGORIZED] },
];

/** Groups with money in them. Net refunds (negative) cannot be drawn as a share. */
export const grouped = (byCategory) => GROUPS
  .map((g) => ({ ...g, value: g.cats.reduce((a, c) => a + (byCategory[c] ?? 0), 0) }))
  .filter((g) => g.value > 0);

/** A ledger filter value is either one category or a combined group. */
export const matches = (filter, category) => (GROUPS.find((g) => g.name === filter)?.cats ?? [filter]).includes(category);
export const filterOptions = () => [...categoryOptions(), ['Dining & Shopping', 'Dining & Shopping (both)']];
