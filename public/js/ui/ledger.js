import { h, card, select, table, num, td, dialog, field, toast, guard } from './dom.js';
import { formatMoney, formatNumber } from '../core/money.js';
import { monthLabel } from '../core/dates.js';
import { budgetMonth, withBudgetMonth } from '../core/budget.js';
import { DEBT, NON_SPEND, RECURRING, recategorise, suggestPattern } from '../core/rules.js';
import { detectRecurring, installmentProgress, isPenalty } from '../core/recurring.js';
import { spentOn } from '../core/accounts.js';
import { normaliseDescription } from '../core/dedupe.js';
import { categoryOptions, filterOptions, inkOf, label, matches } from './categories.js';
import { bulkCategorise, bulkUndo, ensureCategory } from '../core/custom.js';
import { accountFilters, groupKey, groupName, inAccount, pickAccount, rankKey } from './accounts.js';
import * as store from '../store.js';

const PAGE = 200;
const rank = (t) => rankKey(groupKey(t));
const blank = { q: '', month: '', category: '', account: '', recurring: false, grouped: true, sort: 'new' };
const SORTS = { new: 'Newest first', old: 'Oldest first', high: 'Costliest first', low: 'Cheapest first' };

/** By money out. Money in is not an expense, so it always comes last. */
function compare(a, b) {
  const byDate = a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
  if (f.sort === 'new') return byDate;
  if (f.sort === 'old') return -byDate;
  if ((a.cents < 0) !== (b.cents < 0)) return a.cents < 0 ? -1 : 1;
  return (f.sort === 'high' ? 1 : -1) * (a.cents < 0 ? a.cents - b.cents : b.cents - a.cents) || byDate;
}
let f = { ...blank };
let selecting = false;
const picked = new Set();
let last = null; // the latest bulk change, for undo
export const setFilter = (x) => { f = { ...blank, ...x }; selecting = false; picked.clear(); last = null; };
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
      field('Category', select(categoryOptions(), rule?.category ?? category, null, { name: 'category' })),
      field('Or a new category', h('input', { name: 'fresh', maxlength: 24, placeholder: 'For example, Petrol' })), count,
      h('p', { class: 'muted' }, 'Applies to past and future transactions. Categories you set by hand are kept.')),
    onSubmit: (fd) => {
      const p = fd.get('pattern').trim();
      if (p.length < 2) throw new Error('Use at least 2 characters.');
      return store.update((d) => {
        const category = fd.get('fresh').trim() ? ensureCategory(d, fd.get('fresh'), label) : fd.get('category');
        const same = d.rules.find((r) => r !== rule && r.pattern.toUpperCase() === p.toUpperCase());
        const target = rule ?? same;
        if (target) Object.assign(target, { pattern: p, category });
        else d.rules.push({ id: crypto.randomUUID(), pattern: p, category });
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
  // Same months as the dashboard, so its totals can be traced here.
  const ledger = withBudgetMonth(data.transactions, data.accounts, data.settings.cardMonth);
  const cur = data.settings.currency;
  const recurring = new Map();
  for (const r of detectRecurring(data.transactions)) for (const id of r.ids) recurring.set(id, r);
  // One statement cannot prove a pattern, so known bills and plans count too.
  const isExpected = (t) => t.cents < 0 && (t.category === RECURRING || !!installmentProgress(t.description));
  const months = [...new Set(ledger.map(budgetMonth))].sort().reverse();
  let shown = PAGE;
  const body = h('div');
  const bar = h('div', { class: 'bulk' });
  let matching = [];

  const update = () => {
    const q = normaliseDescription(f.q);
    const rows = ledger.filter((t) => (!f.month || budgetMonth(t) === f.month)
      && (!f.category || matches(f.category, t.category)) && inAccount(f.account, t)
      && (!f.recurring || recurring.has(t.id) || isExpected(t))
      && (!q || normaliseDescription(t.description).includes(q) || formatNumber(Math.abs(t.cents)).includes(q)))
      .sort((a, b) => (f.grouped ? rank(a) - rank(b) : 0) || compare(a, b));
    const sum = (g) => rows.filter(g).reduce((a, t) => a + t.cents, 0);
    matching = rows.filter((t) => !t.payslip);
    const visible = [];
    let group;
    for (const t of rows.slice(0, shown)) {
      const k = groupKey(t);
      if (f.grouped && k !== group) {
        group = k;
        const mine = rows.filter((x) => groupKey(x) === k);
        visible.push(h('tr', { class: 'group' }, h('th', { colspan: 6, scope: 'colgroup' }, selecting && k !== 'payslip' && pickMany(mine, `Select all in ${groupName(data, k)}`), h('span', null, groupName(data, k)),
          h('small', null, `${mine.length} rows • spent ${formatMoney(spentOn(mine, NON_SPEND), cur)}`))));
      }
      visible.push(rowOf(t));
    }
    const legend = rows.some((t) => recurring.has(t.id) || isExpected(t));
    const loose = f.account.startsWith('none:') && rows.length;
    body.replaceChildren(
      loose ? h('p', { class: 'note info' }, 'These rows were imported before cards were tracked. Import the same PDF again to label them, or ',
        h('button', { class: 'link', onclick: () => assign(rows) }, `assign these ${rows.length} rows to a card`), '.') : '',
      h('p', { class: 'muted' }, `${rows.length} transactions. In ${formatMoney(sum((t) => t.cents > 0), cur)}, out ${formatMoney(-sum((t) => t.cents < 0), cur)}. Raw totals, including transfers.${f.month && rows.some((t) => t.month) ? ' Card rows are listed under the month their bill is due.' : ''}`),
      legend ? h('p', { class: 'dot-legend' }, h('span', null, h('i', { class: 'rec-dot' }), 'repeats regularly'), h('span', null, h('i', { class: 'rec-dot once' }), 'recurring bill, seen once so far')) : '',
      table(['Date', 'Description', 'Source', 'Category', { label: `Amount (${cur})`, num: 1 }, ''], visible, f.grouped ? 'ledger grouped' : 'ledger'),
      rows.length > shown ? h('button', { onclick: () => { shown += PAGE; update(); } }, `Show ${Math.min(PAGE, rows.length - shown)} more`) : '');
  };

  const pickMany = (list, name) => {
    const n = list.filter((t) => picked.has(t.id)).length;
    return h('input', { type: 'checkbox', class: 'pick', 'aria-label': name, checked: n > 0 && n === list.length, indeterminate: n > 0 && n < list.length,
      onchange: (e) => { for (const t of list) if (e.target.checked) picked.add(t.id); else picked.delete(t.id); update(); drawBar(); } });
  };
  const toggle = (t) => { if (picked.has(t.id)) picked.delete(t.id); else picked.add(t.id); update(); drawBar(); };
  const setSelecting = (on) => { selecting = on; picked.clear(); if (on) last = null; update(); drawBar(); };

  const drawBar = () => {
    if (!selecting) {
      bar.replaceChildren(h('div', { class: 'row' }, h('button', { onclick: () => setSelecting(true) }, 'Select rows'),
        last && h('span', { class: 'note good inline', role: 'status' }, last.text, ' ', h('button', { class: 'link', onclick: guard(async () => {
          await store.update((d) => bulkUndo(d, last.undo));
          last = null;
          toast('Change undone.');
          go('ledger');
        }) }, 'Undo'))));
      return;
    }
    const chosen = matching.filter((t) => picked.has(t.id));
    const patterns = new Set(chosen.map((t) => suggestPattern(t.description)));
    const pattern = patterns.size === 1 ? [...patterns][0] : null;
    const same = pattern ? data.transactions.filter((t) => normaliseDescription(t.description).includes(normaliseDescription(pattern))) : [];
    const outside = same.filter((t) => !picked.has(t.id)).length;
    const fresh = h('input', { 'aria-label': 'Name of the new category', maxlength: 24, placeholder: 'For example, E-wallet', hidden: true });
    const cat = select([['', 'Choose a category'], ...categoryOptions(), ['+', 'New category…']], '', (v) => { fresh.hidden = v !== '+'; if (v === '+') fresh.focus(); }, { 'aria-label': 'New category for selected rows' });
    // On by default only when it would touch nothing beyond the selection.
    const keep = h('input', { type: 'checkbox', checked: same.length > 0 && !outside });
    const apply = guard(async () => {
      if (!cat.value || (cat.value === '+' && !fresh.value.trim())) throw new Error('Choose a category first.');
      const r = await store.update((d) => {
        const category = cat.value === '+' ? ensureCategory(d, fresh.value, label) : cat.value;
        return { ...bulkCategorise(d, new Set(chosen.map((t) => t.id)), category, pattern && keep.checked ? pattern : null), category };
      });
      last = { undo: r.undo, text: `${r.count} row${r.count === 1 ? '' : 's'} changed to ${label(r.category)}${r.others ? `, and ${r.others} more by the new rule` : ''}.` };
      selecting = false;
      picked.clear();
      go('ledger');
    });
    bar.replaceChildren(...[
      h('div', { class: 'row' }, h('label', { class: 'check' }, pickMany(matching, 'Select all matching rows'), `Select all ${matching.length}`),
        h('strong', { role: 'status' }, `${chosen.length} selected, ${formatMoney(chosen.reduce((a, t) => a - t.cents, 0), cur)}`), h('button', { class: 'link', onclick: () => setSelecting(false) }, 'Cancel')),
      chosen.length > 0 && h('div', { class: 'row' }, cat, fresh, h('button', { class: 'primary', onclick: apply }, `Change ${chosen.length}`)),
      pattern && h('label', { class: 'check' }, keep, `Remember "${pattern}" for future imports${outside ? `. This also changes ${outside} matching rows not selected` : ''}`),
    ].filter(Boolean));
  };

  const assign = guard(async (rows) => {
    const kind = f.account.slice(5);
    const id = await pickAccount(data, kind);
    if (!id) return;
    const ids = new Set(rows.map((t) => t.id));
    await store.update((d) => { for (const t of d.transactions) if (ids.has(t.id)) t.accountId = id; });
    f.account = id;
    go('ledger');
  });

  const setCategory = async (t, category) => {
    last = null;
    await store.update((d) => { Object.assign(d.transactions.find((x) => x.id === t.id), { category, catSource: 'manual' }); });
    go('ledger');
  };
  const saveRule = guard(async (t) => { last = null; if (await ruleDialog({ pattern: suggestPattern(t.description), category: t.category, tx: t })) go('ledger'); });
  const remove = guard(async (t) => {
    last = null;
    const ok = await dialog({ title: 'Delete transaction?', submit: 'Delete', danger: true, body: h('p', null, `${t.date}, ${t.description}, ${formatMoney(t.cents, cur)}`) });
    if (!ok) return;
    await store.update((d) => { d.transactions = d.transactions.filter((x) => x.id !== t.id); });
    go('ledger');
  });
  /** Small screens: one sheet with every action for a transaction. */
  const edit = guard(async (t) => {
    const leaveFor = (fn) => (e) => { e.target.closest('dialog').close(); fn(t); };
    const category = await dialog({ title: 'Edit transaction', submit: 'Save category', onSubmit: (fd) => fd.get('category'),
      body: h('div', { class: 'stack' }, h('p', null, h('strong', null, t.description), h('small', { class: 'block' }, `${t.date}, ${ACCOUNTS[t.account]}, ${formatMoney(t.cents, cur)}`)),
        field('Category', select(categoryOptions(), t.category, null, { name: 'category' })),
        h('div', { class: 'row' }, h('button', { type: 'button', onclick: leaveFor(saveRule) }, 'Save as rule'),
          h('button', { type: 'button', class: 'danger', onclick: leaveFor(remove) }, 'Delete'))) });
    if (category && category !== t.category) await setCategory(t, category);
  });

  const rowOf = (t) => {
    const rec = recurring.get(t.id);
    const expected = isExpected(t);
    const repeats = rec ? `Repeats ${rec.cadence}` : expected ? 'Recurring bill or plan, seen once so far' : null;
    return h('tr', null, h('td', { class: 'nowrap' }, t.date),
      td(selecting && !t.payslip && h('input', { type: 'checkbox', class: 'pick', checked: picked.has(t.id), 'aria-label': `Select ${t.description} ${t.date}`, onchange: () => toggle(t) }),
        h('button', { class: 'link left tap', style: { color: inkOf(t.category) }, title: 'Edit, or create a category rule', onclick: () => (selecting ? !t.payslip && toggle(t) : matchMedia('(min-width: 1024px)').matches ? saveRule(t) : edit(t)) }, 
          repeats && h('span', { class: `rec-dot ${rec ? '' : 'once'}`, role: 'img', 'aria-label': `${repeats}.`, title: repeats }), t.description),
        t.category === DEBT && t.cents < 0 && h('span', { class: 'chip debt' }, isPenalty(t) ? 'Debt / Interest or late fee' : rec || expected ? 'Debt / Recurring outstanding' : 'Debt'),
        t.payslip && h('small', { class: 'block' }, `Gross ${formatNumber(t.payslip.gross)}, deductions ${formatNumber(t.payslip.deductions)}`)),
      td(groupName(data, groupKey(t)), h('span', { class: 'only-small' }, ` • ${label(t.category)}`)),
      td(select(categoryOptions(), t.category, guard((category) => setCategory(t, category)), { 'aria-label': `Category for ${t.description}` })),
      num(h('span', { class: t.cents > 0 ? 'pos' : '' }, `${t.cents > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(t.cents))}`)),
      h('td', { class: 'actions' }, h('button', { class: 'small', onclick: () => saveRule(t) }, 'Save as rule'),
        h('button', { class: 'icon', 'aria-label': `Delete ${t.description} ${t.date}`, onclick: () => remove(t) }, '×')));
  };

  const mark = (el, on) => { el.classList.toggle('on', !!on); return el; };
  const set = (k) => (v) => { f[k] = v; if (chips[k]) mark(chips[k], k === 'sort' ? v !== 'new' : v); shown = PAGE;
    // Never keep rows selected that the new filter hides.
    if (k !== 'sort' && k !== 'grouped') { picked.clear(); last = null; }
    update(); drawBar(); if (k === 'month' || k === 'account') drawTiles(); };
  const chips = {
    month: select([['', 'All months'], ...months.map((m) => [m, monthLabel(m, true)])], f.month, set('month'), { 'aria-label': 'Month' }),
    category: select([['', 'All categories'], ...filterOptions()], f.category, set('category'), { 'aria-label': 'Category' }),
    account: select([['', 'All sources'], ...accountFilters(data)], f.account, set('account'), { 'aria-label': 'Card or account' }),
    sort: select(Object.entries(SORTS), f.sort, set('sort'), { 'aria-label': 'Sort' }),
    grouped: h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.grouped, onchange: (e) => set('grouped')(e.target.checked) }), 'Group by card'),
    recurring: h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: f.recurring, onchange: (e) => set('recurring')(e.target.checked) }), 'Recurring'),
  };
  for (const [k, el] of Object.entries(chips)) mark(el, k === 'sort' ? f.sort !== 'new' : f[k]);
  // One tile per card or account: what was spent on it in the chosen month.
  const tiles = h('div', { class: 'accounts' });
  const drawTiles = () => {
    const inMonth = ledger.filter((t) => !f.month || budgetMonth(t) === f.month);
    const keys = [...new Set(data.transactions.map(groupKey))].filter((k) => k !== 'payslip').sort((a, b) => rankKey(a) - rankKey(b));
    tiles.replaceChildren(...keys.map((k) => {
      const mine = inMonth.filter((t) => groupKey(t) === k);
      return h('button', { class: `account ${f.account === k ? 'on' : ''}`, 'aria-pressed': String(f.account === k), onclick: () => { f.account = f.account === k ? '' : k; go('ledger'); } },
        h('span', null, groupName(data, k)), h('strong', null, formatMoney(spentOn(mine, NON_SPEND), cur)), h('small', null, `spent, ${mine.length} rows`));
    }));
  };
  update();
  drawTiles();
  drawBar();
  return h('div', { class: 'stack' }, h('h1', null, 'Ledger'), tiles, card(null,
    h('div', { class: 'filters' },
      h('input', { type: 'search', placeholder: 'Search description or amount', 'aria-label': 'Search', value: f.q, oninput: (e) => set('q')(e.target.value) }),
      Object.values(chips)),
    bar,
    body));
}
