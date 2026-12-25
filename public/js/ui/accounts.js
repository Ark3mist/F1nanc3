// Cards and accounts: names, filters and the pickers that use them.
import { h, dialog, field, select } from './dom.js';
import * as store from '../store.js';

const KINDS = { card: 'Card', bank: 'Bank', cash: 'Cash', payslip: 'Payslip' };
const ORDER = Object.keys(KINDS);

/** A known account id, or "none:card" for rows whose card is not known. */
export const groupKey = (t) => t.accountId ?? (t.account === 'card' || t.account === 'bank' ? `none:${t.account}` : t.account);

export function groupName(data, key) {
  if (key.startsWith('none:')) return `${KINDS[key.slice(5)]}, not specified`;
  return data.accounts[key]?.label ?? KINDS[key] ?? 'Unknown card';
}

/** Cards first, then bank, cash and payslips. Unspecified rows end their kind. */
export function rankKey(key) {
  const known = Object.values(store.state().accounts).sort((a, b) => a.label.localeCompare(b.label));
  const kind = key.startsWith('none:') ? key.slice(5) : known.find((a) => a.id === key)?.kind ?? key;
  const at = known.findIndex((a) => a.id === key);
  return ORDER.indexOf(kind) * 1000 + (at < 0 ? 999 : at);
}

/** Filter value: '' for all, a kind such as "card", or one group key. */
export const inAccount = (filter, t) => !filter || t.account === filter || groupKey(t) === filter;

export const accountFilters = (data) => [['card', 'All cards'], ['bank', 'All bank accounts'], ['cash', 'Cash'], ['payslip', 'Payslips'],
  ...Object.values(data.accounts).map((a) => [a.id, a.label]),
  ...['card', 'bank'].filter((k) => data.transactions.some((t) => t.account === k && !t.accountId)).map((k) => [`none:${k}`, groupName(data, `none:${k}`)])];

const ofKind = (data, kind) => Object.values(data.accounts).filter((a) => a.kind === kind);

async function newAccount(kind) {
  return dialog({
    title: kind === 'card' ? 'Add a card' : 'Add a bank account', submit: 'Add',
    body: h('div', { class: 'stack' }, field('Name', h('input', { name: 'name', required: true, maxlength: 40, placeholder: kind === 'card' ? 'Maybank Visa' : 'Maybank Savings' })),
      field('Last four digits', h('input', { name: 'last4', inputmode: 'numeric', maxlength: 4, pattern: '[0-9]{4}' }), 'Optional. Never enter the full number.')),
    onSubmit: (fd) => {
      const last4 = fd.get('last4').trim();
      const a = { id: `${kind}-${crypto.randomUUID()}`, kind, last4, label: `${fd.get('name').trim()}${last4 ? ` •${last4}` : ''}` };
      return store.update((d) => { d.accounts[a.id] = a; return a.id; });
    },
  });
}

/** Dropdown of known accounts with a way to add one. */
export function accountSelect(data, kind, value, onchange, go) {
  const el = select([['', 'Not specified'], ...ofKind(data, kind).map((a) => [a.id, a.label]), ['+', kind === 'card' ? 'Add a card…' : 'Add an account…']], value ?? '', async (v) => {
    const id = v === '+' ? await newAccount(kind) : v;
    if (id === null) go('import'); else onchange(id);
  });
  return el;
}

export async function pickAccount(data, kind) {
  if (!ofKind(data, kind).length) return newAccount(kind);
  const v = await dialog({ title: 'Which card or account?', submit: 'Assign', onSubmit: (fd) => fd.get('id'),
    body: field('Assign to', select([...ofKind(data, kind).map((a) => [a.id, a.label]), ['+', 'Add a new one…']], ofKind(data, kind)[0].id, null, { name: 'id' })) });
  return v === '+' ? newAccount(kind) : v;
}

export const renameAccount = (a) => dialog({ title: 'Edit card or account', submit: 'Save',
  body: h('div', { class: 'stack' }, field('Name', h('input', { name: 'label', value: a.label, required: true, maxlength: 50 })),
    a.kind === 'card' && field('Statement day', h('input', { name: 'day', type: 'number', min: 1, max: 31, value: a.cycle?.day ?? '' }), 'Used for CSV rows, which have no due date. Bills are taken as due about 20 days later unless a PDF said otherwise.')),
  onSubmit: (fd) => store.update((d) => { const x = d.accounts[a.id]; const day = Number(fd.get('day'));
    x.label = fd.get('label').trim() || a.label;
    if (day) x.cycle = { gap: 20, ...x.cycle, day }; else delete x.cycle;
    return true; }) });
