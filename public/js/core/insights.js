// Deterministic savings maths. Every figure can be re-derived from the ledger.
import { addMonths, daysBetween } from './dates.js';
import { budgetMonth } from './budget.js';
import { DEBT, INCOME, NON_SPEND, TRANSFERS, UNCATEGORIZED } from './rules.js';
import { detectRecurring, isPenalty } from './recurring.js';
import { applyCommitments, asRecurring } from './commitments.js';

/**
 * A payslip and the bank credit that pays it are the same money. Match each
 * payslip to one bank income credit (same amount within 1.00, within 10 days)
 * and count it once.
 */
export function reconcilePayslips(transactions) {
  const matched = new Set();
  const credits = transactions.filter((t) => !t.payslip && t.cents > 0
    && (t.category === INCOME || (t.category === UNCATEGORIZED && t.account === 'bank')));
  for (const p of transactions.filter((t) => t.payslip)) {
    const hit = credits
      .filter((c) => !matched.has(c.id) && Math.abs(c.cents - p.cents) <= 100 && Math.abs(daysBetween(c.date, p.date)) <= 10)
      .sort((a, b) => Math.abs(daysBetween(a.date, p.date)) - Math.abs(daysBetween(b.date, p.date)))[0];
    if (hit) matched.add(hit.id);
  }
  return matched;
}

export function monthSummary(transactions, month, matched = reconcilePayslips(transactions)) {
  const s = { month, income: 0, expense: 0, byCategory: {}, unclassifiedIn: 0, cardPayments: 0, transfersOut: 0, hasCard: false, count: 0 };
  for (const t of transactions) {
    if (budgetMonth(t) !== month) continue;
    s.count++;
    if (t.account === 'card') s.hasCard = true;
    if (matched.has(t.id)) continue;
    if (t.category === INCOME) s.income += t.cents;
    else if (t.category === TRANSFERS) {
      if (t.account !== 'bank' || t.cents > 0) continue;
      if (/CARD|\bCC\b|VISA/i.test(t.description)) s.cardPayments -= t.cents;
      else s.transfersOut -= t.cents;
    } else if (t.category === UNCATEGORIZED && t.cents > 0 && t.account !== 'card') s.unclassifiedIn += t.cents;
    // Refunds and card rebates reduce the category they came from.
    else s.byCategory[t.category] = (s.byCategory[t.category] ?? 0) - t.cents;
  }
  s.expense = Object.values(s.byCategory).reduce((a, b) => a + b, 0);
  s.net = s.income - s.expense;
  s.savingsRate = s.income > 0 ? s.net / s.income : null;
  s.debt = s.byCategory[DEBT] ?? 0;
  s.debtRatio = s.income > 0 ? s.debt / s.income : null;
  return s;
}

/** Category spend above its average over the three previous months by > threshold. */
export function spikes(transactions, month, threshold = 0.2, matched) {
  const first = transactions.reduce((m, t) => (budgetMonth(t) < m ? budgetMonth(t) : m), '9999-12');
  const prior = [3, 2, 1].map((n) => addMonths(month, -n));
  if (first > prior[0]) return { ready: false, items: [] };
  const past = prior.map((m) => monthSummary(transactions, m, matched));
  // A month with no data at all would drag the average down and invent spikes.
  if (past.some((p) => p.count === 0)) return { ready: false, items: [] };
  const now = monthSummary(transactions, month, matched);
  const items = [];
  for (const [category, spend] of Object.entries(now.byCategory)) {
    const average = past.reduce((a, p) => a + (p.byCategory[category] ?? 0), 0) / 3;
    if (average > 0 && spend > average * (1 + threshold)) {
      items.push({ category, spend, average: Math.round(average), over: Math.round(spend - average), pct: spend / average - 1 });
    }
  }
  return { ready: true, items: items.sort((a, b) => b.over - a.over) };
}

/** Top discretionary categories over the last (up to) three months with data. */
export function cutTargets(transactions, month, discretionary, matched) {
  const months = [0, 1, 2].map((n) => addMonths(month, -n))
    .map((m) => monthSummary(transactions, m, matched)).filter((s) => s.count);
  if (!months.length) return { months: 0, items: [] };
  const items = discretionary.filter((c) => !NON_SPEND.has(c)).map((category) => {
    const total = months.reduce((a, s) => a + (s.byCategory[category] ?? 0), 0);
    const cut = (pct) => {
      const monthly = Math.round((total * pct) / 100 / months.length);
      return { monthly, annual: Math.round((total * pct * 12) / 100 / months.length) };
    };
    return { category, total, monthly: Math.round(total / months.length), cut15: cut(15), cut25: cut(25) };
  }).filter((x) => x.total > 0).sort((a, b) => b.total - a.total).slice(0, 3);
  return { months: months.length, items };
}

export function analyse(ledger, month, settings, commitments = []) {
  const { transactions, status } = applyCommitments(ledger, commitments);
  const matched = reconcilePayslips(transactions);
  const summary = monthSummary(transactions, month, matched);
  // Linked rows are left out here: the commitment itself is listed instead.
  const recurring = [...asRecurring(commitments, month), ...detectRecurring(transactions.filter((t) => !t.commitment))];
  const expected = transactions.filter((t) => t.account === 'commitment' && budgetMonth(t) === month);
  const active = recurring.filter((r) => r.active);
  return {
    transactions, summary, recurring, matched, status, expected: expected.reduce((a, t) => a - t.cents, 0),
    trend: [5, 4, 3, 2, 1, 0].map((n) => monthSummary(transactions, addMonths(month, -n), matched)),
    recurringAnnual: active.reduce((a, r) => a + r.annual, 0),
    recurringMonthly: active.reduce((a, r) => a + r.monthly, 0),
    outstanding: active.reduce((a, r) => a + (r.outstanding ?? 0), 0),
    penalties: transactions.filter((t) => budgetMonth(t) === month && isPenalty(t)),
    spikes: spikes(transactions, month, 0.2, matched),
    // Advice to trim rent or a loan by 15% is useless, so commitments are excluded.
    cuts: cutTargets(transactions.filter((t) => !t.commitment), month, settings.discretionary, matched),
  };
}
