import { h, card, select, table, num, td } from './dom.js';
import { cashflowChart, spendingArc } from './charts.js';
import { icon } from './icons.js';
import { grouped, label } from './categories.js';
import { ACCOUNTS } from './ledger.js';
import { formatMoney, formatNumber } from '../core/money.js';
import { addMonths, daysBetween, iso, monthLabel, monthOf, today } from '../core/dates.js';
import { analyse } from '../core/insights.js';
import { review } from '../core/review.js';
import { budgetMonth, withBudgetMonth } from '../core/budget.js';
import { NON_SPEND, TRANSFERS, UNCATEGORIZED } from '../core/rules.js';

import * as store from '../store.js';

let month = null;
const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const signedPct = (x) => `${x < 0 ? '\u2212' : '+'}${(Math.abs(x) * 100).toFixed(1)}%`;
const list = (names) => names.join(' & ');

/** Next monthly date on or after today, from the last time it was charged. */
function nextDue(last) {
  const day = +last.slice(8);
  for (let m = monthOf(last), i = 0; i < 60; i++) {
    m = addMonths(m, 1);
    const [y, mo] = m.split('-').map(Number);
    const d = iso(y, mo, day) ?? iso(y, mo, 28);
    if (d >= today()) return d;
  }
  return null;
}

export const shownMonth = () => month;

export function render({ data, go, stale, wide }) {
  if (!data.transactions.length) {
    return h('div', { class: 'stack' }, h('h1', { class: 'desktop-title' }, 'Dashboard'),
      h('section', { class: 'card empty' }, icon('import'), h('h2', null, 'No data yet'),
        h('p', { class: 'muted' }, 'Import a bank or card statement, or enter a payslip. To try the app first, use the fictional files in the repository’s sample_data folder.'),
        h('button', { class: 'primary', onclick: () => go('import') }, 'Go to Import')));
  }
  const ledger = withBudgetMonth(data.transactions, data.accounts, data.settings.cardMonth);
  const months = [...new Set(ledger.map(budgetMonth))].sort().reverse();
  // A bill due next month should not hide the current one.
  if (!months.includes(month)) month = months.find((m) => m <= monthOf(today())) ?? months[0];
  const cur = data.settings.currency;
  const $ = (c) => formatMoney(c, cur);
  const a = analyse(ledger, month, data.settings, data.commitments);
  const s = a.summary;
  const name = monthLabel(month, true);
  const open = (category) => go('ledger', { month, category });
  const link = (text, fn) => h('button', { class: 'link', onclick: fn }, text);

  /* ---------- 1. net savings ---------- */
  const inMonth = ledger.filter((t) => budgetMonth(t) === month);
  const carried = inMonth.filter((t) => t.month && monthOf(t.date) < month && !NON_SPEND.has(t.category)).reduce((x, t) => x - t.cents, 0);
  const incomeFrom = [inMonth.some((t) => t.payslip) && 'Payslip',
    s.income && inMonth.some((t) => !t.payslip && t.category.startsWith('Income') && !a.matched.has(t.id)) && 'Bank credits'].filter(Boolean);
  const expenseFrom = ['bank', 'card', 'cash'].filter((k) => inMonth.some((t) => t.account === k && t.cents < 0)).map((k) => (k === 'card' ? (data.settings.cardMonth === 'due' ? 'CC bills' : 'CC') : ACCOUNTS[k]));
  if (a.expected) expenseFrom.push('Commitments');
  const good = s.savingsRate != null && s.savingsRate >= 0;
  const summary = h('section', { class: 'card area-summary' },
    h('div', { class: 'row between' }, h('h2', { class: 'eyebrow' }, month === monthOf(today()) ? 'Net savings this month' : 'Net savings'),
      select(months.map((m) => [m, monthLabel(m, true)]), month, (v) => { month = v; go('dashboard'); }, { 'aria-label': 'Month', class: 'compact' })),
    h('div', { class: 'row hero' }, h('strong', { 'aria-label': $(s.net) }, h('small', null, `${s.net < 0 ? '\u2212' : ''}${cur}`), ` ${formatNumber(Math.abs(s.net))}`),
      h('span', { class: `badge ${good ? 'good' : 'bad'}` }, s.savingsRate == null ? 'No income recorded' : `${signedPct(s.savingsRate)} Savings Rate`)),
    h('div', { class: 'split' },
      h('div', { class: 'tile' }, h('span', null, 'Income: ', h('strong', null, $(s.income))), h('small', null, incomeFrom.length ? `from ${list(incomeFrom)}` : 'none recorded')),
      h('div', { class: 'tile' }, h('span', null, 'Expenses: ', h('strong', null, $(s.expense))), h('small', null, expenseFrom.length ? `from ${list(expenseFrom)}` : 'none recorded'))),
    h('details', null, h('summary', null, 'Six-month cashflow'), cashflowChart(a.trend, cur)),
    h('button', { class: 'to-savings', onclick: () => go('savings') }, icon('savings'), 'See savings over time'));

  /* ---------- 2. spending breakdown ---------- */
  const groups = grouped(s.byCategory);
  const total = groups.reduce((x, g) => x + g.value, 0);
  const ranked = [...groups].sort((x, y) => y.value - x.value);
  const share = (g) => `${((g.value / total) * 100).toFixed(0)}%`;
  const badge = (g) => h('span', { class: 'cat-icon', style: { color: g.color, background: `color-mix(in srgb, ${g.color} 18%, transparent)` } }, icon(g.icon));
  const breakdown = card('Spending Breakdown', groups.length ? [
    spendingArc(groups, cur, open),
    h('div', { class: 'metrics' }, ranked.slice(0, 4).map((g) => h('button', { class: 'metric', onclick: () => open(g.name) }, badge(g),
      h('span', { class: 'metric-text' }, h('span', null, g.name), h('strong', null, $(g.value))), h('span', { class: 'share' }, share(g))))),
    ranked.length > 4 && h('details', null, h('summary', null, `All ${ranked.length} categories`),
      table(['Category', { label: `Amount (${cur})`, num: 1 }, { label: 'Share', num: 1 }], ranked.map((g) => h('tr', null,
        td(h('i', { class: 'swatch', style: { background: g.color } }), link(g.name, () => open(g.name))), num(formatNumber(g.value)), num(share(g)))))),
  ] : h('p', { class: 'muted' }, 'No spending recorded for this month.'));

  /* ---------- 3. insights ---------- */
  const rows = [];
  const RANK = { bad: 0, warn: 1, info: 2, good: 3 };
  const say = (kind, title, text, action) => rows.push({ rank: RANK[kind[1]], row: h('li', { class: `tip-row ${kind[1]}` }, icon(kind[0]),
    h('div', null, h('strong', null, title), text && h('p', null, text, action && [' ', action]))) });
  const [BAD, WARN, INFO, IDEA, LOOP, OK] = [['warning', 'bad'], ['warning', 'warn'], ['info', 'info'], ['bulb', 'warn'], ['repeat', 'info'], ['check', 'good']];

  // Anything that makes the headline numbers wrong comes before advice.
  if (!s.income) say(WARN, 'No income recorded', `Savings rate and debt ratio cannot be calculated for ${name}. Add a payslip or a bank statement.`);
  if (s.cardPayments && !s.hasCard) say(BAD, 'Expenses are understated', `${$(s.cardPayments)} went to a credit card, but no card statement is imported for ${name}. Those purchases are missing.`);
  if (carried > 0) say(INFO, 'Card bills count in the month they are due', `${$(carried)} of this was bought before ${name} but is paid from this month’s income. You can change this in Vault & Rules.`);
  if (s.unclassifiedIn) say(WARN, 'Unclassified money in', `${$(s.unclassifiedIn)} is not counted as income until you categorise it.`, link('Review', () => open(UNCATEGORIZED)));
  if (a.penalties.length) say(BAD, 'Interest or late fees charged', `${$(a.penalties.reduce((x, t) => x - t.cents, 0))} in ${name}. This is the first cost to eliminate.`);
  if (s.income && s.net < 0) say(BAD, 'Spending exceeds income', `Shortfall of ${$(-s.net)} in ${name}.`);
  if (s.debtRatio != null) {
    const high = s.debtRatio > 0.36;
    if (s.debt > 0) say(high ? (s.debtRatio > 0.5 ? BAD : WARN) : OK, `Debt takes ${pct(s.debtRatio)} of net income`, high ? 'Above 36%, a common lending rule of thumb.' : `${$(s.debt)} this month. Below 36%, a common lending rule of thumb.`);
  }
  for (const x of a.spikes.items) say(WARN, `${label(x.category)} is up ${(x.pct * 100).toFixed(0)}%`, `${$(x.spend)} against a 3-month average of ${$(x.average)}: ${$(x.over)} over.`, link('See transactions', () => open(x.category)));

  const active = a.recurring.filter((r) => r.active);
  const debts = active.filter((r) => r.isDebt);
  const subs = active.filter((r) => !r.isDebt && !r.commitment);
  const top = a.cuts.items[0];
  if (top) say(IDEA, `Cut ${label(top.category)} by 15% to save ${$(top.cut15.monthly)} a month`, `That is ${$(top.cut15.annual)} a year, or ${$(top.cut25.annual)} at 25%.`);
  if (subs.length) say(LOOP, `${subs.length} recurring charge${subs.length > 1 ? 's' : ''} detected`, `${$(subs.reduce((x, r) => x + r.monthly, 0))} a month, ${$(subs.reduce((x, r) => x + r.annual, 0))} over the next 12 months.`);
  if (a.expected) say(INFO, 'Commitments added to expenses', `${$(a.expected)} from your commitments list was not found in the statements for ${name}, so it is counted as expected.`, link('Review', () => go('commitments')));
  const upcoming = active.filter((x) => x.cadence === 'monthly' && (x.isDebt || x.commitment)).sort((x, y) => (nextDue(x.last) < nextDue(y.last) ? -1 : 1));
  for (const r of upcoming.slice(0, 3)) {
    const due = nextDue(r.last);
    const days = due && daysBetween(today(), due);
    say(['card', 'warn'], `${r.commitment ? `${r.name}: ${$(r.typical)} due` : `Debt: ${$(r.typical)} expected`} ${days === 0 ? 'today' : `in ${r.commitment ? '' : 'about '}${days} day${days === 1 ? '' : 's'}`}`, r.commitment ? `On ${due}, from your commitments list.${r.left != null ? ` ${r.left} payments left.` : ''}` : `${r.name}, around ${due}, estimated from the last charge.${r.plan ? ` ${r.plan.left} payments left.` : ''}`);
  }
  const groceries = s.byCategory.Groceries;
  if (a.spikes.ready && groceries > 0 && !a.spikes.items.some((x) => x.category === 'Groceries')) say(OK, 'Grocery spend is within its normal range', 'No more than 20% above the 3-month average.');
  if (s.byCategory[UNCATEGORIZED] > 0) say(INFO, 'Uncategorised spending', `${$(s.byCategory[UNCATEGORIZED])} is counted as spending but has no category.`, link('Review', () => open(UNCATEGORIZED)));
  const drawn = ledger.filter((t) => budgetMonth(t) === month && t.account === 'bank' && t.cents < 0 && t.category === TRANSFERS && /\b(ATM|CASH WITHDRAWAL|PENGELUARAN)\b/i.test(t.description)).reduce((x, t) => x - t.cents, 0);
  const cashSpent = inMonth.filter((t) => t.account === 'cash' && t.cents < 0).reduce((x, t) => x - t.cents, 0);
  if (drawn > cashSpent) say(INFO, 'Cash not accounted for', `${$(drawn)} was withdrawn and ${$(cashSpent)} is recorded as spent. ${$(drawn - cashSpent)} is unrecorded. Use the Cash button to add it.`);
  if (s.transfersOut) say(INFO, 'Transfers and cash not counted as spending', `${$(s.transfersOut)} left the bank as transfers or ATM cash. If any of it was rent, family support or cash spending, recategorise it or savings are overstated.`, link('Review', () => open(TRANSFERS)));
  if (!a.spikes.ready) say(INFO, 'Spike alerts are not active yet', 'They need data in each of the three previous months.');
  if (stale) say(WARN, 'No backup in the last 30 days', 'If this browser clears its storage, the ledger is lost.', link('Back up now', () => go('settings')));

  const money = (x) => num(formatNumber(x));
  // Wide screens have room to show these tables at once, beside the advice.
  const section = (title, ...kids) => h('details', { open: wide }, h('summary', null, title), ...kids);
  const r = review({ a, rows: a.transactions, month, commitments: data.commitments, $ });
  const verdict = h('section', { class: `card verdict ${r.verdict.level}` }, icon('review'), h('div', null, h('h2', null, r.verdict.title), h('p', null, r.verdict.text),
    h('button', { class: 'link', onclick: () => go('review') }, 'Open the full review')));
  const audit = [
    section('Where to cut', a.cuts.items.length ? [
      h('p', { class: 'muted' }, `Based on ${a.cuts.months} month${a.cuts.months > 1 ? 's' : ''} up to ${name}, in ${cur}. Choose which categories count as discretionary in Vault & Rules.`),
      a.cuts.items.map((x) => h('div', { class: 'cut' }, h('strong', null, label(x.category)), h('small', null, `average ${formatNumber(x.monthly)} a month`),
        table(['Reduce by', { label: 'Saves / month', num: 1 }, { label: 'Saves / year', num: 1 }], [
          h('tr', null, td('15%'), money(x.cut15.monthly), money(x.cut15.annual)), h('tr', null, td('25%'), money(x.cut25.monthly), money(x.cut25.annual))]))),
    ] : h('p', { class: 'muted' }, 'No discretionary spending found.')),
    section('Recurring charges', active.length ? [
      h('p', { class: 'muted' }, `${$(a.recurringAnnual)} over the next 12 months, ${$(a.recurringMonthly)} a month now, debt included. Instalment plans count only the payments left.`),
      table(['Charge', { label: 'Typical', num: 1 }, { label: 'Next 12 months', num: 1 }], active.map((r) => h('tr', null,
        td(r.name, h('small', { class: 'block' }, `${label(r.category)}, ${r.cadence}${r.commitment ? ', commitment' : ''}${r.plan ? `, payment ${r.plan.paid} of ${r.plan.total}` : ''}`)), money(r.typical), money(r.annual)))),
    ] : h('p', { class: 'muted' }, 'Nothing detected yet. A charge must repeat on a regular cycle in at least two months.')),
    debts.length > 0 && section('Debt and outstanding instalments',
      h('p', { class: 'muted' }, a.outstanding ? `${$(a.outstanding)} left on instalment plans with a printed counter and commitments with an end month. This is payments left, not the loan balance.` : 'No instalment counters found, so the outstanding balance is unknown.'),
      table(['Debt', { label: 'Payment', num: 1 }, { label: 'Left', num: 1 }, { label: 'Outstanding', num: 1 }],
        debts.map((r) => h('tr', null, td(r.name), money(r.typical), num(r.plan?.left ?? r.left ?? 'unknown'), num(r.outstanding != null ? formatNumber(r.outstanding) : 'unknown'))))),
  ];
  const insights = card('Offline Insights & Savings Advice', h('ul', { class: 'tips' }, rows.sort((x, y) => x.rank - y.rank).map((x) => x.row)), !wide && audit);
  insights.classList.add('area-insights');
  breakdown.classList.add('area-breakdown');

  /* ---------- 4. ingestion status ---------- */
  const latest = {};
  for (const b of data.batches) {
    const mine = data.transactions.filter((t) => t.batch === b.id);
    for (const k of new Set(mine.map((t) => t.account))) latest[k] = mine.filter((t) => t.account === k);
  }
  const items = (n) => `${n} item${n === 1 ? '' : 's'}`;
  const parts = [latest.bank && `Bank (${items(latest.bank.length)})`, latest.card && `CC Statement (${items(latest.card.length)})`,
    latest.payslip && `${monthLabel(monthOf(latest.payslip.at(-1).date)).split(' ')[0]} Payslip`, latest.cash && `Cash (${items(latest.cash.length)})`].filter(Boolean);
  const status = h('section', { class: 'card status area-status' }, icon('doc'), h('div', null, h('h2', null, 'Document Ingestion Status'),
    h('p', null, `Last ingested: ${parts.join(' • ') || 'none'} • ${store.hasPassphrase() ? 'Encrypted locally on IndexedDB' : 'Stored only on this device'}`)));

  return [h('h1', { class: 'desktop-title' }, 'Dashboard'),
    // Two independent columns when wide, so card heights never leave gaps.
    wide ? h('div', { class: 'bento' }, h('div', { class: 'col' }, summary, verdict, insights, status),
      h('div', { class: 'col' }, breakdown, card('Savings audit', audit)))
      : h('div', { class: 'bento' }, summary, breakdown, verdict, insights, status)];
}
