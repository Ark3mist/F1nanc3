import { h, card, confirmDialog, dialog, field, guard, num, table, td, toast } from './dom.js';
import { icon } from './icons.js';
import { planHeader } from './plan.js';
import { savingsChart } from './charts.js';
import { formatMoney, formatNumber, parseAmount, toInput } from '../core/money.js';
import { monthLabel, monthOf, today } from '../core/dates.js';
import { withBudgetMonth } from '../core/budget.js';
import { potPlan, savingsHistory } from '../core/savings.js';
import * as store from '../store.js';

const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);

const form = (p) => dialog({
  title: p ? 'Update savings pot' : 'Add savings pot', submit: 'Save',
  body: h('div', { class: 'form-grid' },
    h('div', { class: 'full' }, field('Name', h('input', { name: 'name', value: p?.name ?? '', required: true, maxlength: 40, placeholder: 'Emergency fund' }))),
    field('Saved so far', h('input', { name: 'balance', inputmode: 'decimal', required: true, value: p ? toInput(p.balance) : '' })),
    field('Target', h('input', { name: 'target', inputmode: 'decimal', value: p?.target ? toInput(p.target) : '' }), 'Optional'),
    h('div', { class: 'full' }, field('Target month', h('input', { name: 'by', type: 'month', value: p?.by ?? '' }), 'Optional. Shows what to save each month.'))),
  onSubmit: (fd) => {
    const read = (k) => { const v = fd.get(k).trim(); if (!v) return 0; const a = parseAmount(v); if (!a || a.cents < 0) throw new Error('Enter amounts of zero or more.'); return a.cents; };
    const by = fd.get('by').trim();
    if (by && !/^\d{4}-(0[1-9]|1[0-2])$/.test(by)) throw new Error('Write the month as YYYY-MM, for example 2027-06.');
    const next = { id: p?.id ?? crypto.randomUUID(), name: fd.get('name').trim(), balance: read('balance'), target: read('target'), by, updated: today() };
    return store.update((d) => { const at = d.pots.findIndex((x) => x.id === next.id); if (at < 0) d.pots.push(next); else d.pots[at] = next; return true; });
  },
});

export function render({ data, go }) {
  const cur = data.settings.currency;
  const $ = (c) => formatMoney(c, cur);
  const now = monthOf(today());
  const s = savingsHistory(withBudgetMonth(data.transactions, data.accounts, data.settings.cardMonth), data.commitments, now);
  const potTotal = data.pots.reduce((a, p) => a + p.balance, 0);
  const open = guard(async (p) => { if (await form(p)) { toast('Savings pot saved.'); go('savings'); } });
  const tile = (name, value, sub) => h('div', { class: 'account static' }, h('span', null, name), h('strong', null, value), h('small', null, sub));

  const pot = (p) => {
    const plan = potPlan(p, now);
    return h('li', { class: 'commitment' }, h('span', { class: 'cat-icon' }, icon('savings')),
      h('div', null, h('strong', null, p.name),
        h('small', { class: 'block' }, p.target ? `${$(p.balance)} of ${$(p.target)}` : `${$(p.balance)}`, ` • updated ${p.updated}`),
        plan.progress != null && h('div', { class: 'meter', role: 'img', 'aria-label': `${Math.round(plan.progress * 100)}% saved` }, h('span', { style: { width: `${plan.progress * 100}%` } })),
        p.target > 0 && h('small', { class: 'block' }, !plan.remaining ? 'Target reached.' : plan.late ? `Target month has passed. ${$(plan.remaining)} to go.`
          : plan.monthly ? `Save ${$(plan.monthly)} a month to reach it by ${monthLabel(p.by, true)}.` : `${$(plan.remaining)} to go.`)),
      h('div', { class: 'commitment-end' }, h('strong', null, plan.progress == null ? '' : `${Math.round(plan.progress * 100)}%`), h('div', { class: 'row' },
        h('button', { class: 'small', 'aria-label': `Update ${p.name}`, onclick: () => open(p) }, 'Update'),
        h('button', { class: 'icon', 'aria-label': `Delete ${p.name}`, onclick: guard(async () => {
          if (!await confirmDialog('Delete savings pot?', `${p.name}, ${$(p.balance)}. This only removes it from the app.`, 'Delete')) return;
          await store.update((d) => { d.pots = d.pots.filter((x) => x.id !== p.id); });
          go('savings');
        }) }, '×'))));
  };

  const gap = s.net - s.moved;
  return h('div', { class: 'stack' }, planHeader('savings', go),
    h('div', { class: 'accounts' },
      tile('Left over', $(s.net), s.count ? `${s.count} month${s.count === 1 ? '' : 's'} with income` : 'needs a month with income'),
      tile('Savings rate', pct(s.rate), 'of net income'),
      tile('Moved to savings', $(s.moved), 'seen in bank statements'),
      tile('In your pots', $(potTotal), s.averageExpense ? `covers ${(potTotal / s.averageExpense).toFixed(1)} months of spending` : `${data.pots.length} pots`)),
    s.count > 0 && gap > 0 && h('p', { class: 'note info' }, `"Left over" is income minus spending, not money in the bank. ${$(gap)} of it was not seen moving to savings, so it may still be in your account or was spent in a way the app cannot see.`),
    h('div', { class: 'cols settings' },
      h('div', { class: 'col' }, card('Left over each month', s.count ? [savingsChart(s.months.filter((m) => m.counted).slice(-12), cur),
        table(['Month', { label: 'Left over', num: 1 }, { label: 'Rate', num: 1 }, { label: 'Moved', num: 1 }], [...s.months].reverse().map((m) => h('tr', null, td(monthLabel(m.month, true)),
          m.counted ? num(formatNumber(m.net)) : num(h('small', null, 'no income')), num(m.counted ? pct(m.rate) : ''), num(m.moved ? formatNumber(m.moved) : '0.00')))),
        h('p', { class: 'muted' }, 'Months without income are not counted in the totals.')]
        : h('p', { class: 'muted' }, 'Import a payslip, or a bank statement that shows your salary, to see this.'))),
      h('div', { class: 'col' }, card('Savings pots', h('p', { class: 'muted' }, 'Balances you keep elsewhere, such as an emergency fund or ASB. Update them by hand.'),
        data.pots.length > 0 && h('ul', { class: 'commitments' }, data.pots.map(pot)), h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => open() }, 'Add savings pot'))))));
}
