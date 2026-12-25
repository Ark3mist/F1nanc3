import { h, card, table, num, td } from './dom.js';
import { icon } from './icons.js';
import { shownMonth } from './dashboard.js';
import { label } from './categories.js';
import { analyse } from '../core/insights.js';
import { review } from '../core/review.js';
import { budgetMonth, withBudgetMonth } from '../core/budget.js';
import { monthLabel, monthOf, today } from '../core/dates.js';
import { formatMoney, formatNumber } from '../core/money.js';

const OPINION = { clean: 'Clean opinion', qualified: 'Qualified opinion', none: 'No opinion' };
const STATUS = { pass: ['check', 'good', 'Pass'], watch: ['warning', 'warn', 'Watch'], fail: ['warning', 'bad', 'Fail'] };

export function render({ data, go }) {
  const ledger = withBudgetMonth(data.transactions, data.accounts, data.settings.cardMonth);
  const month = shownMonth() ?? monthOf(today());
  const cur = data.settings.currency;
  const $ = (c) => formatMoney(c, cur);
  const a = analyse(ledger, month, data.settings, data.commitments);
  const r = review({ a, rows: a.transactions, month, commitments: data.commitments, $ });
  const name = monthLabel(month, true);
  const line = (text, cents, cls) => h('tr', { class: cls }, td(text), num(cents < 0 ? `(${formatNumber(-cents)})` : formatNumber(cents)));
  const s = r.statement;

  return h('div', { class: 'stack' },
    h('div', { class: 'row between' }, h('h1', null, `Financial review, ${name}`), h('button', { onclick: () => go('dashboard') }, 'Back to dashboard')),
    h('section', { class: `card verdict ${r.verdict.level}` }, icon('review'), h('div', null, h('span', { class: 'eyebrow' }, 'Verdict'), h('h2', null, r.verdict.title), h('p', null, r.verdict.text))),
    h('div', { class: 'cols settings' },
      h('div', { class: 'col' },
        card('Advice, in order', r.advice.length ? h('ol', { class: 'advice' }, r.advice.map((x) => h('li', null, h('strong', null, x.title.replace(/^Trim (.*) by/, (_, c) => `Trim ${label(c)} by`)), h('p', null, x.why, ' ', x.act),
          x.yearly > 0 && h('span', { class: 'chip good' }, `${$(x.yearly)} a year`)))) : h('p', { class: 'muted' }, 'Nothing needs action this month.')),
        r.largest.length > 0 && card('Largest purchases', table(['Purchase', { label: 'Amount', num: 1 }, { label: 'Share', num: 1 }], r.largest.map((t) => h('tr', null,
          td(t.description, h('small', { class: 'block' }, `${t.date}, ${label(t.category)}`)), num(formatNumber(t.cents)), num(`${Math.round(t.share * 100)}%`)))))),
      h('div', { class: 'col' },
        card(`Income statement (${cur})`, table(['', { label: name, num: 1 }], [line('Net income', s.income), line('Fixed costs', -s.fixed), line('Variable spending', -s.variable), line('Unexplained', -s.unexplained), line(s.net < 0 ? 'Shortfall' : 'Surplus', s.net, 'total')]),
          h('p', { class: 'muted' }, 'Fixed costs are debt, bills, subscriptions and family support.')),
        card('Tests', h('ul', { class: 'tips' }, r.tests.map((t) => h('li', { class: `tip-row ${STATUS[t.status][1]}` }, icon(STATUS[t.status][0]), h('div', null, h('strong', null, `${t.name}: ${t.value}`), h('p', null, `${STATUS[t.status][2]}. Target: ${t.target}. ${t.note}`)))))),
        card(OPINION[r.opinion], r.reasons.length ? [h('p', { class: 'muted' }, 'The verdict is only as good as the records. These gaps limit it:'), h('ul', { class: 'gaps' }, r.reasons.map((x) => h('li', null, x)))]
          : h('p', { class: 'muted' }, 'No gaps were found in this month’s records.')))),
    h('p', { class: 'muted' }, 'Produced by fixed rules on this device. The targets are common rules of thumb. This is not professional, tax or investment advice.'));
}
