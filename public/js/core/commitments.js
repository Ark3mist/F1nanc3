// Fixed monthly commitments entered by hand: loans, family support, rent.
//
// The risk is counting one payment twice, because a loan entered here usually
// also appears on the bank statement. So each month a commitment is first
// matched to a real row. Only when none exists is an expected amount added.
import { budgetMonth } from './budget.js';
import { addMonths, daysBetween, iso } from './dates.js';
import { normaliseDescription } from './dedupe.js';
import { DEBT, FAMILY, NON_SPEND, RECURRING, TRANSFERS, UNCATEGORIZED } from './rules.js';

export const TYPES = {
  housing: { label: 'Housing Loan', category: DEBT }, hire: { label: 'Hire Purchase', category: DEBT },
  personal: { label: 'Personal Loan', category: DEBT }, education: { label: 'Education Loan', category: DEBT },
  parent: { label: 'Parents', category: FAMILY }, spouse: { label: 'Spouse', category: FAMILY }, family: { label: 'Other family', category: FAMILY },
  rent: { label: 'Rent', category: RECURRING }, insurance: { label: 'Insurance / Takaful', category: RECURRING }, other: { label: 'Other', category: RECURRING },
};
export const categoryOf = (c) => TYPES[c.type].category;

/** Due date in a month. Day 31 becomes the last day of a shorter month. */
export function dueDate(c, month) {
  const [y, m] = month.split('-').map(Number);
  for (let d = c.day; d > 27; d--) { const x = iso(y, m, d); if (x) return x; }
  return iso(y, m, c.day);
}

export const isActive = (c, month) => (!c.start || c.start <= month) && (!c.end || month <= c.end);

/** Payments due after `month`, or null when no end month was given. */
export function paymentsLeft(c, month) {
  if (!c.end) return null;
  const from = c.start && c.start > month ? addMonths(c.start, -1) : month;
  const [[y1, m1], [y2, m2]] = [from, c.end].map((x) => x.split('-').map(Number));
  return Math.max(0, (y2 - y1) * 12 + m2 - m1);
}

function findPayment(c, month, transactions, used) {
  const due = dueDate(c, month);
  const keyword = normaliseDescription(c.keyword);
  const fits = (t) => {
    if (t.cents >= 0 || used.has(t.id) || Math.abs(daysBetween(due, t.date)) > 10) return false;
    const off = Math.abs(-t.cents - c.cents);
    // With a keyword the amount may drift (rate changes). Without one it must agree.
    if (keyword) return normaliseDescription(t.description).includes(keyword) && off <= c.cents * 0.25;
    return off <= Math.max(100, c.cents * 0.01) && [TRANSFERS, UNCATEGORIZED, categoryOf(c)].includes(t.category);
  };
  return transactions.filter(fits).sort((a, b) => Math.abs(daysBetween(due, a.date)) - Math.abs(daysBetween(due, b.date)))[0] ?? null;
}

/**
 * Returns the ledger as the dashboard should see it, plus where each
 * commitment was found. The stored ledger is never changed.
 * Expected amounts are only added in months that have real data.
 */
export function applyCommitments(transactions, commitments = []) {
  const status = new Map(commitments.map((c) => [c.id, {}]));
  if (!commitments.length) return { transactions, status };
  const linked = new Map();
  const expected = [];
  const months = [...new Set(transactions.map(budgetMonth))].sort();
  // Keyword matches are more certain, so they choose their rows first.
  const order = [...commitments].sort((a, b) => !!b.keyword - !!a.keyword);
  for (const month of months) {
    for (const c of order) {
      if (!isActive(c, month)) continue;
      const hit = findPayment(c, month, transactions, linked);
      status.get(c.id)[month] = hit;
      if (hit) linked.set(hit.id, c);
      else expected.push({ id: `expected:${c.id}:${month}`, date: dueDate(c, month), description: c.name, cents: -c.cents,
        account: 'commitment', category: categoryOf(c), catSource: 'commitment', commitment: c.id });
    }
  }
  const out = transactions.map((t) => {
    const c = linked.get(t.id);
    if (!c) return t;
    // A transfer to a parent or lender is spending once it is a commitment.
    const hidden = NON_SPEND.has(t.category) || t.category === UNCATEGORIZED;
    return { ...t, commitment: c.id, category: hidden ? categoryOf(c) : t.category };
  });
  return { transactions: [...out, ...expected], status };
}

/** Commitments in the shape the recurring audit uses. */
export function asRecurring(commitments, month) {
  return commitments.filter((c) => isActive(c, month) || (c.start && c.start > month)).map((c) => {
    const left = paymentsLeft(c, month);
    return { key: `commitment:${c.id}`, name: c.name, category: categoryOf(c), cadence: 'monthly', count: 0, typical: c.cents, monthly: c.cents,
      annual: c.cents * Math.min(12, left ?? 12), plan: null, left, outstanding: left == null ? null : left * c.cents,
      last: dueDate(c, month), active: left !== 0, isDebt: categoryOf(c) === DEBT, ids: [], commitment: c.id };
  });
}
