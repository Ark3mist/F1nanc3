import { daysBetween, monthOf } from './dates.js';
import { DEBT, FAMILY, NON_SPEND, RECURRING, UNCATEGORIZED } from './rules.js';

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i] : Math.round((s[i - 1] + s[i]) / 2);
};

/** Merchant identity: drop reference numbers, dates and instalment counters. */
export function merchantKey(description) {
  const words = description.toUpperCase().replace(/[*#_:]/g, ' ').split(/\s+/).filter(Boolean);
  const kept = words.filter((w) => !/\d/.test(w)).join(' ').replace(/\s*[-/.,]+$/, '').trim();
  return kept.length >= 3 ? kept : words.join(' ');
}

const CADENCES = [
  { name: 'monthly', min: 25, max: 36, perYear: 12, need: 2, stale: 50 },
  { name: 'quarterly', min: 82, max: 100, perYear: 4, need: 3, stale: 125 },
  { name: 'annual', min: 350, max: 380, perYear: 1, need: 2, stale: 410 },
];

function cadenceOf(dates) {
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  if (!gaps.length) return null;
  return CADENCES.find((c) => {
    if (dates.length < c.need) return false;
    const on = gaps.filter((g) => g >= c.min && g <= c.max).length;
    // One skipped cycle is tolerated (a missing statement, a failed charge).
    const skipped = gaps.filter((g) => g >= c.min * 2 && g <= c.max * 2).length;
    return on >= 1 && on + skipped === gaps.length;
  }) ?? null;
}

// Places people simply visit often. A fixed fee there repeats to the cent, so
// a varying amount is a habit, not a commitment.
// Categories the user adds are treated the same way.
const COMMITTED = new Set([DEBT, RECURRING, FAMILY, UNCATEGORIZED]);

const COUNTER = /\b(\d{1,2})\s*(?:\/|OF)\s*(\d{1,2})\b/i;
const PLAN = /INSTAL|EPP|EZYPAY|EZBELI|EASI-?PAY|\d+\s?MTHS?\b|FLEXIPAY|PAYMENT PLAN|PAYLATER|ATOME/i;

/** "INSTALMENT 03/12" -> { paid: 3, total: 12, left: 9 } */
export function installmentProgress(description) {
  if (!PLAN.test(description)) return null;
  const m = description.match(COUNTER);
  if (!m) return null;
  const [paid, total] = [+m[1], +m[2]];
  return paid >= 1 && total >= 2 && paid <= total ? { paid, total, left: total - paid } : null;
}

export const isPenalty = (t) => t.cents < 0
  && /\b(FINANCE CHARGES?|INTEREST CHARGE[SD]?|RETAIL INTEREST|LATE (CHARGES?|FEE|PAYMENT)|OVERLIMIT)\b/i.test(t.description);

/**
 * Find charges that repeat on a regular cycle in at least two months.
 * Regular spacing is required, not just repetition, so weekly grocery runs
 * with similar totals are not reported as subscriptions.
 */
export function detectRecurring(transactions, { tolerance = 0.25 } = {}) {
  const spend = transactions.filter((t) => t.cents < 0 && !NON_SPEND.has(t.category));
  const asOf = transactions.reduce((m, t) => (t.date > m ? t.date : m), '');
  const groups = new Map();
  for (const t of spend) {
    const k = merchantKey(t.description);
    (groups.get(k) ?? groups.set(k, []).get(k)).push(t);
  }
  const found = [];
  const add = (key, items, cadence) => {
    const last = items.at(-1);
    const typical = median(items.map((t) => -t.cents));
    const plan = installmentProgress(last.description);
    const active = daysBetween(last.date, asOf) <= cadence.stale && plan?.left !== 0;
    const cycles = plan ? Math.min(plan.left, cadence.perYear) : cadence.perYear;
    found.push({
      key, name: key, category: last.category, cadence: cadence.name, count: items.length,
      typical, monthly: Math.round((typical * cadence.perYear) / 12),
      // A plan with 3 payments left does not cost 12 more.
      annual: typical * cycles, plan, outstanding: plan ? plan.left * typical : null,
      last: last.date, active, isDebt: last.category === DEBT, ids: items.map((t) => t.id),
    });
  };
  for (const [key, all] of groups) {
    all.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    let rest = all;
    // Pass 1: identical amounts. Separates two plans billed by one merchant.
    const byAmount = Map.groupBy ? Map.groupBy(all, (t) => t.cents) : group(all, (t) => t.cents);
    for (const items of byAmount.values()) {
      const c = cadenceOf(items.map((t) => t.date));
      if (c && (items.length >= 3 || items.length / all.length >= 0.6)) {
        // Leave it to pass 2 when the merchant as a whole is one varying bill.
        if (items.length < all.length && cadenceOf(all.map((t) => t.date))) continue;
        add(key, items, c);
        rest = rest.filter((t) => !items.includes(t));
      }
    }
    // A printed counter proves the commitment, even from a single statement.
    const plans = group(rest.filter((t) => installmentProgress(t.description)), (t) => `${t.cents}/${installmentProgress(t.description).total}`);
    for (const items of plans.values()) {
      add(key, items, CADENCES[0]);
      rest = rest.filter((t) => !items.includes(t));
    }
    // Pass 2: similar amounts, e.g. electricity. Not for habits.
    if (rest.length < 2 || !COMMITTED.has(rest.at(-1).category)) continue;
    const mid = median(rest.map((t) => -t.cents));
    const near = rest.filter((t) => Math.abs(-t.cents - mid) <= mid * tolerance);
    if (near.length / rest.length < 0.6 || new Set(near.map((t) => monthOf(t.date))).size < 2) continue;
    const c = cadenceOf(near.map((t) => t.date));
    if (c) add(key, near, c);
  }
  return found.sort((a, b) => b.active - a.active || b.annual - a.annual);
}

function group(xs, f) {
  const m = new Map();
  for (const x of xs) (m.get(f(x)) ?? m.set(f(x), []).get(f(x))).push(x);
  return m;
}
