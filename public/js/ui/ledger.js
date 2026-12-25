import { h, card, select, table, num, td, dialog, field, toast, guard } from './dom.js';
import { formatMoney, formatNumber } from '../core/money.js';
import { monthLabel, monthOf } from '../core/dates.js';
import { DEBT, recategorise, suggestPattern } from '../core/rules.js';
import { detectRecurring, isPenalty } from '../core/recurring.js';
import { normaliseDescription } from '../core/dedupe.js';
import { categoryOptions, filterOptions, matches } from './categories.js';
import * as store from '../store.js';

const PAGE = 200;
const blank = { q: '', month: '', category: '', account: '', recurring: false };
let f = { ...blank };
export const setFilter = (x) => { f = { ...blank, ...x }; };
export const ACCOUNTS = { bank: 'Bank', card: 'Card', cash: 'Cash', payslip: 'Payslip' };

export async function ruleDialog({ pattern = '', category = 'Groceries', rule, tx } = {}) {
  const { transactions } = store.state();
  const count = h('p', { class: 'muted' });
  const input = h('input', { name: 'pattern', value: rule?.pattern ?? pattern, required: true, maxlength: 100, oninput: () => refresh() });
  const refresh = () => {
    const p = normaliseDescription(input.value);
    const n = p ? transactions.filter((t) => normaliseDescription(t.description).includes(p)).length : 0;
    count.textContent = `Matches ${n} of ${transactions.length} transactions.`;
  };
  refresh();
  const changed = await dialog({
    title: rule ? 'Edit rule' : 'New rule', submit: 'Save and apply',
    body: h('div', { class: 'stack' }, field('Description contains', input),
      field('Category', select(categoryOptions(), rule?.category ?? category, null, { name: 'category' })), count,
      h('p', { class: 'muted' }, 'Applies to past and future transactions. Categories you set by hand are kept.')),
    onSubmit: (fd) => {
      const p = fd.get('pattern').trim();
      if (p.length < 2) throw new Error('Use at least 2 characters.');
      return store.update((d) => {
        const same = d.rules.find((r) => r !== rule && r.pattern.toUpperCase() === p.toUpperCase());
        const target = rule ?? same;
        if (target) Object.assign(target, { pattern: p, category: fd.get('category') });
        else d.rules.push({ id: crypto.randomUUID(), pattern: p, category: fd.get('category') });
        if (rule && same) d.rules = d.rules.filter((r) => r !== same);
        if (tx) tx.catSource = 'none'; // the row this rule was made from follows it
        const r = recategorise(d.transactions, d.rules);
        d.transactions = r.transactions;
        return { n: r.changed };
      });
    },
  });
  if (changed) toast(`Rule saved. ${changed.n} transaction${changed.n === 1 ? '' : 's'} recategorised.`);
  return changed;
}

export function render({ data, go }) {
  const cur = data.settings.currency;
  const recurring = new Map();
  for (const r of detectRecurring(data.transactions)) for (const id of r.ids) recurring.set(id, r);
  const months = [...new Set(data.transactions.map((t) => monthOf(t.date)))].sort().reverse();
  let shown = PAGE;
  const body = h('div');

  const update = () => {
    const q = normaliseDescription(f.q);
    const rows = data.transactions.filter((t) => (!f.month || monthOf(t.date) === f.month)
      && (!f.category || matches(f.category, t.category)) && (!f.account || t.account === f.account)
      && (!f.recurring || recurring.has(t.id))
      && (!q || normaliseDescription(t.description).includes(q) || formatNumber(Math.abs(t.cents)).includes(q)))
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const sum = (g) => rows.filter(g).reduce((a, t) => a + t.cents, 0);
    body.replaceChildren(
      h('p', { class: 'muted' }, `${rows.length} transactions. In ${formatMoney(sum((t) => t.cents > 0), cur)}, out ${formatMoney(-sum((t) => t.cents < 0), cur)}. Raw totals, including transfers.`),
      table(['Date', 'Description', 'Source', 'Category', { label: `Amount (${cur})`, num: 1 }, ''], rows.slice(0, shown).map(rowOf), 'ledger'),
      rows.length > shown ? h('button', { onclick: () => { shown += PAGE; update(); } }, `Show ${Math.min(PAGE, rows.length - shown)} more`) : '');
  };

  const rowOf = (t) => {
    const rec = recurring.get(t.id);
    return h('tr', null, h('td', { class: 'nowrap' }, t.date),
      td(h('button', { class: 'link left', title: 'Create a category rule from this merchant',
        onclick: guard(async () => { if (await ruleDialog({ pattern: suggestPattern(t.description), category: t.category, tx: t })) go('ledger'); }) }, t.description),
      t.category === DEBT && t.cents < 0 ? h('span', { class: 'chip debt' }, isPenalty(t) ? 'Debt / Interest or late fee' : rec ? 'Debt / Recurring outstanding' : 'Debt')
        : rec && h('span', { class: 'chip' }, `Recurring ${rec.cadence}`),
      t.payslip && h('small', { class: 'block' }, `Gross ${formatNumber(t.payslip.gross)}, deductions ${formatNumber(t.payslip.deductions)}`)),
      td(ACCOUNTS[t.account]),
      td(select(categoryOptions(), t.category, guard(async (category) => {
        await store.update((d) => { Object.assign(d.transactions.find((x) => x.id === t.id), { category, catSource: 'manual' }); });
        go('ledger');
      }), { 'aria-label': `Category for ${t.description}` })),
      num(h('span', { class: t.cents > 0 ? 'pos' : '' }, `${t.cents > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(t.cents))}`)),
      td(h('button', { class: 'icon', 'aria-label': `Delete ${t.description} ${t.date}`, onclick: guard(async () => {
        const ok = await dialog({ title: 'Delete transaction?', submit: 'Delete', danger: true, body: h('p', null, `${t.date}, ${t.description}, ${formatMoney(t.cents, cur)}`) });
        if (!ok) return;
        await store.update((d) => { d.transactions = d.transactions.filter((x) => x.id !== t.id); });
        go('ledger');
      }) }, '×')));
  };

  const set = (k) => (v) => { f[k] = v; shown = PAGE; update(); };
  update();
  return h('div', { class: 'stack' }, h('h1', null, 'Ledger'), card(null,
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: 'Search description or amount', 'aria-label': 'Search', value: f.q, oninput: (e) => set('q')(e.target.value) }),
      select([['', 'All months'], ...months.map((m) => [m, monthLabel(m, true)])], f.month, set('month'), { 'aria-label': 'Month' }),
      select([['', 'All categories'], ...filterOptions()], f.category, set('category'), { 'aria-label': 'Category' }),
      select([['', 'All sources'], ...Object.entries(ACCOUNTS)], f.account, set('account'), { 'aria-label': 'Source' }),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.recurring, onchange: (e) => set('recurring')(e.target.checked) }), 'Recurring only')),
    body));
}
