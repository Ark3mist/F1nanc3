import { h, card, confirmDialog, dialog, field, guard, select, toast } from './dom.js';
import { icon } from './icons.js';
import { formatMoney, parseAmount, toInput } from '../core/money.js';
import { monthLabel, monthOf, today } from '../core/dates.js';
import { budgetMonth, withBudgetMonth } from '../core/budget.js';
import { TYPES, applyCommitments, dueDate, isActive, paymentsLeft } from '../core/commitments.js';
import { label } from './categories.js';
import { planHeader } from './plan.js';
import * as store from '../store.js';

const ICONS = { housing: 'home', rent: 'home', hire: 'car', personal: 'card', education: 'card', parent: 'people', spouse: 'people', family: 'people', insurance: 'shield', other: 'repeat' };

function form(c, firstMonth) {
  return dialog({
    title: c ? 'Edit commitment' : 'Add commitment', submit: 'Save',
    body: h('div', { class: 'form-grid' },
      field('Type', select(Object.entries(TYPES).map(([k, t]) => [k, t.label]), c?.type ?? 'housing', null, { name: 'type' })),
      field('Name', h('input', { name: 'name', value: c?.name ?? '', maxlength: 40, placeholder: 'Optional' })),
      field('Amount a month', h('input', { name: 'amount', inputmode: 'decimal', required: true, value: toInput(c?.cents) })),
      field('Due day', h('input', { name: 'day', type: 'number', min: 1, max: 31, required: true, value: c?.day ?? 1 })),
      field('First month', h('input', { name: 'start', type: 'month', required: true, value: c?.start ?? firstMonth })),
      field('Last month', h('input', { name: 'end', type: 'month', value: c?.end ?? '' }), 'Leave empty if open-ended'),
      h('div', { class: 'full' }, field('Text on your bank statement', h('input', { name: 'keyword', value: c?.keyword ?? '', maxlength: 60, placeholder: 'Optional, e.g. HOUSING LOAN' }),
        'Helps the app find the payment, so it is not counted twice.'))),
    onSubmit: (fd) => {
      const a = parseAmount(fd.get('amount'));
      if (!a || a.cents <= 0) throw new Error('Enter an amount above zero.');
      const [start, end] = [fd.get('start').trim(), fd.get('end').trim()];
      // Some browsers show a plain text box for month fields.
      for (const m of [start, end]) if (m && !/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw new Error('Write months as YYYY-MM, for example 2026-12.');
      if (end && end < start) throw new Error('The last month is before the first month.');
      const type = fd.get('type');
      const next = { id: c?.id ?? crypto.randomUUID(), type, name: fd.get('name').trim() || TYPES[type].label, cents: a.cents, day: Number(fd.get('day')), start, end, keyword: fd.get('keyword').trim() };
      return store.update((d) => {
        const at = d.commitments.findIndex((x) => x.id === next.id);
        if (at < 0) d.commitments.push(next); else d.commitments[at] = next;
        return true;
      });
    },
  });
}

export function render({ data, go }) {
  const cur = data.settings.currency;
  const $ = (c) => formatMoney(c, cur);
  const ledger = withBudgetMonth(data.transactions, data.accounts, data.settings.cardMonth);
  const months = ledger.map(budgetMonth).sort();
  const now = monthOf(today());
  const latest = months.filter((m) => m <= now).at(-1) ?? months.at(-1);
  const { status } = applyCommitments(ledger, data.commitments);
  const active = data.commitments.filter((c) => isActive(c, now));
  const total = active.reduce((a, c) => a + c.cents, 0);
  const open = guard(async (c) => { if (await form(c, months[0] ?? now)) { toast('Commitment saved.'); go('commitments'); } });

  const found = (c) => {
    if (!latest || !isActive(c, latest)) return null;
    const t = status.get(c.id)[latest];
    return t ? h('span', { class: 'chip good' }, `Paid ${t.date}: ${t.description}`)
      : h('span', { class: 'chip warn' }, `Not in ${monthLabel(latest)} statements, counted as expected`);
  };
  const row = (c) => {
    const left = paymentsLeft(c, now);
    const when = !isActive(c, now) ? (c.end && c.end < now ? `Ended ${monthLabel(c.end, true)}` : `Starts ${monthLabel(c.start, true)}`) : `Due ${dueDate(c, now)}`;
    return h('li', { class: 'commitment' }, h('span', { class: 'cat-icon' }, icon(ICONS[c.type])),
      h('div', null, h('strong', null, c.name), h('small', { class: 'block' }, `${TYPES[c.type].label} • ${when}${left == null ? '' : ` • ${left} payments left after this month`}`), found(c)),
      h('div', { class: 'commitment-end' }, h('strong', null, $(c.cents)), h('div', { class: 'row' },
        h('button', { class: 'small', 'aria-label': `Edit ${c.name}`, onclick: () => open(c) }, 'Edit'),
        h('button', { class: 'icon', 'aria-label': `Delete ${c.name}`, onclick: guard(async () => {
          if (!await confirmDialog('Delete commitment?', `${c.name}, ${$(c.cents)} a month. To keep past months correct for a loan that has finished, set its last month instead.`, 'Delete')) return;
          await store.update((d) => { d.commitments = d.commitments.filter((x) => x.id !== c.id); });
          go('commitments');
        }) }, '×'))));
  };

  const byCategory = Object.entries(Object.groupBy ? Object.groupBy(active, (c) => TYPES[c.type].category)
    : active.reduce((m, c) => { (m[TYPES[c.type].category] ??= []).push(c); return m; }, {}));
  return h('div', { class: 'stack' }, planHeader('commitments', go),
    card(null, h('div', { class: 'row between' }, h('div', null, h('h2', { class: 'eyebrow' }, 'Committed every month'), h('div', { class: 'row hero' }, h('strong', null, h('small', null, cur), ` ${$(total).replace(`${cur} `, '')}`))),
      h('button', { class: 'primary', onclick: () => open() }, 'Add commitment')),
    byCategory.length > 0 && h('div', { class: 'split' }, byCategory.map(([k, list]) => h('div', { class: 'tile' }, h('span', null, label(k)), h('strong', null, $(list.reduce((a, c) => a + c.cents, 0))))))),
    data.commitments.length ? card('Your commitments', h('ul', { class: 'commitments' }, [...data.commitments].sort((a, b) => a.day - b.day).map(row)))
      : h('section', { class: 'card empty' }, icon('commitments'), h('h2', null, 'No commitments yet'), h('p', { class: 'muted' }, 'Add fixed monthly payments such as a housing loan, hire purchase, personal loan, or money for your parents or spouse.')),
    card('How this is counted', h('p', { class: 'muted' }, 'If a payment appears in an imported statement, that row is used and nothing is added. If it does not, the amount is added to that month as expected. It is never counted twice.')));
}
