import { h, card, select, table, num, td } from './dom.js';
import { cashflowChart, categoryBars } from './charts.js';
import { formatMoney, formatNumber } from '../core/money.js';
import { monthLabel, monthOf } from '../core/dates.js';
import { analyse } from '../core/insights.js';
import { UNCATEGORIZED } from '../core/rules.js';

let month = null;
const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);

export function render({ data, go }) {
  if (!data.transactions.length) {
    return card('No data yet', h('p', null, 'Import a bank or card statement, or enter a payslip. To try the app first, use the fictional files in the repository’s sample_data folder.'),
      h('button', { class: 'primary', onclick: () => go('import') }, 'Go to Import'));
  }
  const months = [...new Set(data.transactions.map((t) => monthOf(t.date)))].sort().reverse();
  if (!months.includes(month)) month = months[0];
  const cur = data.settings.currency;
  const $ = (c) => formatMoney(c, cur);
  const a = analyse(data.transactions, month, data.settings);
  const s = a.summary;
  const label = monthLabel(month, true);
  const open = (filter) => go('ledger', { month, ...filter });

  const tile = (name, value, sub) => h('div', { class: 'tile' }, h('span', null, name), h('strong', null, value), sub && h('small', null, sub));
  const alert = (level, title, text, action) => h('li', { class: `alert ${level}` },
    h('span', { class: 'mark', 'aria-hidden': 'true' }, { critical: '!', warning: '▲', info: 'i' }[level]),
    h('div', null, h('strong', null, title), h('p', null, text), action));

  // Anything that makes the headline numbers wrong is reported before advice.
  const integrity = [];
  if (!s.income) integrity.push(alert('warning', 'No income recorded', `Savings rate and debt ratio cannot be calculated for ${label}. Add a payslip or a bank statement.`));
  if (s.cardPayments && !s.hasCard) integrity.push(alert('critical', 'Expenses are understated', `${$(s.cardPayments)} went to a credit card, but no card statement is imported for ${label}. Those purchases are missing.`));
  if (s.unclassifiedIn) integrity.push(alert('warning', 'Unclassified money in', `${$(s.unclassifiedIn)} is not counted as income until you categorise it.`, h('button', { class: 'link', onclick: () => open({ category: UNCATEGORIZED }) }, 'Review')));
  if (s.byCategory[UNCATEGORIZED] > 0) integrity.push(alert('info', 'Uncategorised spending', `${$(s.byCategory[UNCATEGORIZED])} is counted as spending but has no category.`, h('button', { class: 'link', onclick: () => open({ category: UNCATEGORIZED }) }, 'Review')));
  if (s.transfersOut) integrity.push(alert('info', 'Transfers and cash not counted as spending', `${$(s.transfersOut)} left the bank as transfers or ATM cash. If any of it was rent, family support or cash spending, recategorise it or savings are overstated.`, h('button', { class: 'link', onclick: () => open({ category: 'Transfers' }) }, 'Review')));

  const alerts = [];
  if (a.penalties.length) alerts.push(alert('critical', 'Interest or late fees charged', `${$(a.penalties.reduce((x, t) => x - t.cents, 0))} in ${label}. This is the first cost to eliminate.`));
  if (s.debtRatio != null && s.debtRatio > 0.36) alerts.push(alert(s.debtRatio > 0.5 ? 'critical' : 'warning', `Debt takes ${pct(s.debtRatio)} of net income`, 'Above 36%, a common lending rule of thumb.'));
  if (s.income && s.net < 0) alerts.push(alert('critical', 'Spending exceeds income', `Shortfall of ${$(-s.net)} in ${label}.`));
  for (const x of a.spikes.items) alerts.push(alert('warning', `${x.category} is up ${(x.pct * 100).toFixed(0)}%`, `${$(x.spend)} against a 3-month average of ${$(x.average)}: ${$(x.over)} over.`, h('button', { class: 'link', onclick: () => open({ category: x.category }) }, 'See transactions')));

  const active = a.recurring.filter((r) => r.active);
  const debts = active.filter((r) => r.isDebt);
  const recRow = (r) => h('tr', null, td(r.name, r.plan && h('small', { class: 'block' }, `Payment ${r.plan.paid} of ${r.plan.total}`)), td(r.category), td(r.cadence),
    num(formatNumber(r.typical)), num(formatNumber(r.annual)));

  return h('div', { class: 'stack' },
    h('div', { class: 'row between' }, h('h1', null, 'Dashboard'),
      select(months.map((m) => [m, monthLabel(m, true)]), month, (v) => { month = v; go('dashboard'); }, { 'aria-label': 'Month' })),
    h('div', { class: 'tiles' },
      tile('Net income', $(s.income)), tile('Expenses', $(s.expense)),
      tile('Net savings', $(s.net)), tile('Savings rate', pct(s.savingsRate), s.savingsRate == null ? 'Needs income' : 'of net income'),
      tile('Debt burden', pct(s.debtRatio), `${$(s.debt)} this month`)),
    integrity.length > 0 && card('Check the data first', h('ul', { class: 'alerts' }, integrity)),
    h('div', { class: 'grid2' },
      card('Income and expenses', cashflowChart(a.trend, cur)),
      card(`Spending by category (${cur})`, categoryBars(s.byCategory, cur, (category) => open({ category })))),
    card('Alerts', alerts.length ? h('ul', { class: 'alerts' }, alerts) : h('p', { class: 'muted' }, 'No alerts for this month.'),
      !a.spikes.ready && h('p', { class: 'muted' }, 'Spike alerts need data in each of the three previous months.')),
    card('Where to cut', a.cuts.items.length ? [
      h('p', { class: 'muted' }, `Based on ${a.cuts.months} month${a.cuts.months > 1 ? 's' : ''} up to ${label}. Choose which categories count as discretionary in Vault & Rules.`),
      table(['Category', { label: 'Average / month', num: 1 }, { label: '15% less / month', num: 1 }, { label: '15% less / year', num: 1 }, { label: '25% less / month', num: 1 }, { label: '25% less / year', num: 1 }],
        a.cuts.items.map((x) => h('tr', null, td(x.category), num(formatNumber(x.monthly)), num(formatNumber(x.cut15.monthly)), num(formatNumber(x.cut15.annual)), num(formatNumber(x.cut25.monthly)), num(h('strong', null, formatNumber(x.cut25.annual)))))),
    ] : h('p', { class: 'muted' }, 'No discretionary spending found.')),
    card('Recurring charges', active.length ? [
      h('p', null, h('strong', null, $(a.recurringAnnual)), ' over the next 12 months, ', h('strong', null, $(a.recurringMonthly)), ' a month now. Instalment plans count only the payments left.'),
      table(['Charge', 'Category', 'Cycle', { label: 'Typical', num: 1 }, { label: 'Next 12 months', num: 1 }], active.map(recRow)),
    ] : h('p', { class: 'muted' }, 'Nothing detected yet. A charge must repeat on a regular cycle in at least two months.')),
    debts.length > 0 && card('Debt and outstanding instalments',
      h('p', null, a.outstanding ? [h('strong', null, $(a.outstanding)), ' left on instalment plans with a printed counter. Loans without one are not included.'] : 'No instalment counters found, so the outstanding balance is unknown.'),
      table(['Debt', { label: 'Payment', num: 1 }, { label: 'Payments left', num: 1 }, { label: 'Outstanding', num: 1 }],
        debts.map((r) => h('tr', null, td(r.name), num(formatNumber(r.typical)), num(r.plan ? r.plan.left : 'unknown'), num(r.outstanding != null ? formatNumber(r.outstanding) : 'unknown'))))));
}
