// One-step cash entry. It goes straight to the ledger: the user typed it, so
// there is nothing to review.
import { h, dialog, field, select, toast } from './dom.js';
import { formatMoney, parseAmount } from '../core/money.js';
import { today } from '../core/dates.js';
import { categorise, UNCATEGORIZED } from '../core/rules.js';
import { normaliseDescription } from '../core/dedupe.js';
import { categoryOptions, label } from './categories.js';
import * as store from '../store.js';

export async function addCash() {
  const { transactions, settings } = store.state();
  const cash = transactions.filter((t) => t.account === 'cash').sort((a, b) => (a.date < b.date ? 1 : -1));
  const names = [...new Set(cash.map((t) => t.description))].slice(0, 30);
  /** The same thing bought before keeps its category. */
  const guess = (description) => {
    const before = cash.find((t) => normaliseDescription(t.description) === normaliseDescription(description));
    return before ? { category: before.category, catSource: before.catSource } : categorise({ description, cents: -1, account: 'cash' }, store.state().rules);
  };
  const cat = select(categoryOptions(), UNCATEGORIZED, () => { touched = true; }, { name: 'category' });
  let touched = false;
  const what = h('input', { name: 'description', list: 'cash-names', maxlength: 100, autocomplete: 'off', placeholder: 'Nasi lemak, parking, barber', oninput: () => { if (!touched) cat.value = what.value.trim() ? guess(what.value).category : UNCATEGORIZED; } });
  const saved = await dialog({
    title: 'Add cash payment', submit: 'Save',
    body: h('div', { class: 'stack' },
      field(`Amount (${settings.currency})`, h('input', { name: 'amount', inputmode: 'decimal', required: true, autocomplete: 'off', class: 'big' })),
      field('What for', what), h('datalist', { id: 'cash-names' }, names.map((n) => h('option', { value: n }))),
      h('div', { class: 'form-grid' }, field('Category', cat), field('Date', h('input', { type: 'date', name: 'date', value: today(), max: today(), required: true }))),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'in' }), 'This is cash I received'),
      h('p', { class: 'muted' }, 'Only for notes and coins. Cards, transfers and e-wallet top-ups already arrive with your statements.')),
    onSubmit: async (fd) => {
      const a = parseAmount(fd.get('amount'));
      if (!a?.cents) throw new Error('Enter an amount.');
      const got = fd.get('in') === 'on';
      const cents = Math.abs(a.cents) * (got ? 1 : -1);
      const category = fd.get('category');
      const description = fd.get('description').trim() || (got ? 'Cash received' : category === UNCATEGORIZED ? 'Cash' : `Cash, ${label(category)}`);
      const auto = guess(description);
      const t = { id: crypto.randomUUID(), date: fd.get('date'), description, cents, account: 'cash', category, catSource: !touched && auto.category === category ? auto.catSource : 'manual' };
      await store.update((d) => { d.transactions.push(t); });
      return t;
    },
  });
  if (saved) toast(`${formatMoney(Math.abs(saved.cents), settings.currency)} cash saved under ${label(saved.category)}.`);
  return saved;
}
