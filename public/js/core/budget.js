// Which month's income pays for a row. A card purchase in November on a bill
// due in December is paid from December's salary, so it belongs to December.
import { addMonths, daysBetween, iso, monthOf } from './dates.js';

const DEFAULT_GAP = 20; // days from statement to due date, typical for Malaysian cards

export function addDays(date, n) {
  return new Date(Date.parse(date) + n * 86400000).toISOString().slice(0, 10);
}

/** { day: statement day of month, gap: days until the bill is due } */
export const cycleOf = (statement, due) => ({ day: Number(statement.slice(8)), gap: due ? daysBetween(statement, due) : DEFAULT_GAP });

function dueMonth(date, cycle) {
  const on = (month) => {
    const [y, m] = month.split('-').map(Number);
    for (let d = cycle.day; d > 27; d--) { const x = iso(y, m, d); if (x) return x; }
    return iso(y, m, cycle.day);
  };
  let statement = on(monthOf(date));
  if (statement < date) statement = on(addMonths(monthOf(date), 1));
  return monthOf(addDays(statement, cycle.gap ?? DEFAULT_GAP));
}

/**
 * Adds `month` to card rows. Best source first: the due date on the statement
 * itself, then the card's known cycle, else the purchase date.
 */
export function withBudgetMonth(transactions, accounts = {}, basis = 'due') {
  if (basis !== 'due') return transactions;
  return transactions.map((t) => {
    if (t.account !== 'card') return t;
    const cycle = accounts[t.accountId]?.cycle;
    const month = t.payMonth ?? (cycle?.day ? dueMonth(t.date, cycle) : null);
    return month ? { ...t, month } : t;
  });
}

export const budgetMonth = (t) => t.month ?? monthOf(t.date);

/**
 * For rows saved before due dates were kept: one import of one card covering
 * at most 45 days is one statement, issued about when its last row was posted.
 */
export function inferPayMonths(transactions) {
  const groups = new Map();
  for (const t of transactions) {
    if (t.account !== 'card' || t.payMonth || !t.batch) continue;
    const k = `${t.batch}|${t.accountId ?? ''}`;
    (groups.get(k) ?? groups.set(k, []).get(k)).push(t);
  }
  const month = new Map();
  for (const rows of groups.values()) {
    const dates = rows.map((t) => t.date).sort();
    if (daysBetween(dates[0], dates.at(-1)) > 45) continue;
    for (const t of rows) month.set(t.id, monthOf(addDays(dates.at(-1), DEFAULT_GAP)));
  }
  return transactions.map((t) => (month.has(t.id) ? { ...t, payMonth: month.get(t.id) } : t));
}
