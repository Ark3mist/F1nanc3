// Savings over time. Two different things are kept apart: what was left over
// (income minus spending) and what was actually moved to a savings account.
import { applyCommitments } from './commitments.js';
import { budgetMonth } from './budget.js';
import { monthSummary, reconcilePayslips } from './insights.js';
import { TRANSFERS } from './rules.js';

const TO_SAVINGS = /\b(SAVINGS?|SIMPANAN|ASNB|ASB|TABUNG|FIXED DEPOSIT|FD PLACEMENT|UNIT TRUST|INVEST\w*|EPF|KWSP|SSPN|STASHAWAY|VERSA|WAHED)\b/i;

/**
 * @param rows ledger rows with budget months  @param now current month
 * Months without income are listed but not totalled: their "saving" would only
 * be a missing payslip.
 */
export function savingsHistory(rows, commitments, now) {
  const { transactions } = applyCommitments(rows, commitments);
  const matched = reconcilePayslips(transactions);
  const months = [...new Set(rows.map(budgetMonth))].filter((m) => m <= now).sort().map((month) => {
    const s = monthSummary(transactions, month, matched);
    const moved = transactions.filter((t) => budgetMonth(t) === month && t.account === 'bank' && t.cents < 0 && t.category === TRANSFERS && TO_SAVINGS.test(t.description))
      .reduce((a, t) => a - t.cents, 0);
    return { month, income: s.income, expense: s.expense, net: s.net, rate: s.savingsRate, moved, counted: s.income > 0 };
  });
  const counted = months.filter((m) => m.counted);
  const sum = (k) => counted.reduce((a, m) => a + m[k], 0);
  const income = sum('income');
  return { months, count: counted.length, net: sum('net'), moved: sum('moved'), income,
    rate: income > 0 ? sum('net') / income : null, averageExpense: counted.length ? Math.round(sum('expense') / counted.length) : 0 };
}

/** What a pot still needs, and the monthly amount that reaches it on time. */
export function potPlan(pot, now) {
  const remaining = Math.max(0, (pot.target || 0) - pot.balance);
  const progress = pot.target > 0 ? Math.min(1, pot.balance / pot.target) : null;
  if (!pot.by || !remaining) return { remaining, progress, months: null, monthly: null, late: false };
  const [[y1, m1], [y2, m2]] = [now, pot.by].map((x) => x.split('-').map(Number));
  const months = (y2 - y1) * 12 + m2 - m1 + 1; // the target month still counts
  return { remaining, progress, months: Math.max(0, months), monthly: months > 0 ? Math.ceil(remaining / months) : remaining, late: months <= 0 };
}
