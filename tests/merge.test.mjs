import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeVaults, snapshot, track } from '../public/js/core/merge.js';
import { blank, looksLikeVault, normalise } from '../public/js/core/vault-data.js';
import { bulkCategorise, ensureCategory, remember, renameCategory } from '../public/js/core/custom.js';

const row = (id, date, description, cents, x = {}) => ({ id, date, description, cents, account: 'card', category: 'Uncategorized', catSource: 'none', batch: 'b0', ...x });
/** A device: change() behaves like store.update, with its own clock. */
function device(data) {
  const me = { d: structuredClone(data), clock: 1000 };
  me.seen = snapshot(me.d);
  me.change = (fn, at = me.clock += 10) => { fn(me.d); me.seen = track(me.seen, me.d, at); return me; };
  me.merge = (other) => { const r = mergeVaults(structuredClone(me.d), structuredClone(other.d)); me.d = r.data; me.seen = snapshot(me.d); return r.report; };
  return me;
}
const base = (rows = []) => ({ ...blank(), transactions: rows });
const ids = (x) => x.d.transactions.map((t) => t.id).sort();
const shared = (x) => { const { draft, ...rest } = x.d; return { ...rest, settings: { ...rest.settings, lastExport: null } }; };
const get = (x, id) => x.d.transactions.find((t) => t.id === id);

test('separate additions are all kept, and both devices end up the same', () => {
  const start = base([row('a', '2026-12-01', 'KFC', -100)]);
  const [phone, laptop] = [device(start), device(start)];
  phone.change((d) => d.transactions.push(row('p', '2026-12-02', 'CASH LUNCH', -900, { account: 'cash' })));
  laptop.change((d) => d.commitments.push({ id: 'c', type: 'housing', name: 'Home', cents: 5, day: 1 }));
  assert.deepEqual(laptop.merge(phone), { added: 1, updated: 0, removed: 0, duplicates: 0, other: 0 });
  phone.merge(laptop);
  assert.deepEqual(ids(phone), ['a', 'p']);
  assert.deepEqual(shared(phone), shared(laptop));
  assert.deepEqual(laptop.merge(phone), { added: 0, updated: 0, removed: 0, duplicates: 0, other: 0 }, 'again changes nothing');
});

test('the later edit wins, whichever way round it is merged', () => {
  const start = base([row('a', '2026-12-01', 'KFC', -100)]);
  for (const flip of [false, true]) {
    const [x, y] = [device(start), device(start)];
    x.change((d) => Object.assign(d.transactions[0], { category: 'Groceries', catSource: 'manual' }), 2000);
    y.change((d) => Object.assign(d.transactions[0], { category: 'Shopping', catSource: 'manual' }), 3000);
    const [to, from] = flip ? [x, y] : [y, x];
    to.merge(from);
    assert.equal(get(to, 'a').category, 'Shopping');
  }
});

test('deleted stays deleted, unless it was edited later on the other device', () => {
  const start = base([row('a', '2026-12-01', 'KFC', -100), row('b', '2026-12-02', 'KFC', -200)]);
  const [x, y] = [device(start), device(start)];
  x.change((d) => { d.transactions = []; }, 2000);
  y.change((d) => Object.assign(d.transactions[1], { category: 'Shopping', catSource: 'manual' }), 3000);
  assert.equal(y.merge(x).removed, 1);
  x.merge(y);
  assert.deepEqual([ids(x), ids(y)], [['b'], ['b']]);
});

test('the same statement imported on both devices counts once, with real repeats kept', () => {
  const file = (n) => ['ZUS', 'ZUS', 'SHELL'].map((s, i) => row(`${n}${i}`, '2026-11-11', s, -1290, { batch: `b${n}`, accountId: 'card-x-1' }));
  const load = (n) => (d) => { d.transactions.push(...file(n)); d.batches.push({ id: `b${n}`, name: 'nov.pdf', at: '2026-12-01', count: 3 }); };
  const [x, y] = [device(base()).change(load('x')), device(base()).change(load('y'))];
  y.change((d) => Object.assign(d.transactions[2], { category: 'Shopping', catSource: 'manual' }), 9000);
  const report = x.merge(y);
  assert.deepEqual([report.duplicates, report.added, x.d.transactions.length, x.d.batches.length], [3, 0, 3, 1]);
  assert.equal(new Set(x.d.transactions.map((t) => t.batch)).size, 1, 'one import stays one import');
  assert.equal(x.d.transactions.find((t) => t.description === 'SHELL').category, 'Shopping', 'the edit survives');
  y.merge(x);
  assert.deepEqual(shared(x), shared(y));
});

test('equal cash payments entered on two devices are both kept; one payslip is not doubled', () => {
  const cash = (id) => row(id, '2026-12-05', 'Parking', -300, { account: 'cash' });
  const slip = (id, date) => row(id, date, 'Payslip 2026-12', 500000, { account: 'payslip', payslip: { net: 500000 }, category: 'Income (Payslip)' });
  const x = device(base()).change((d) => d.transactions.push(cash('1'), slip('s1', '2026-12-25')));
  const y = device(base()).change((d) => d.transactions.push(cash('2'), slip('s2', '2026-12-31')));
  x.merge(y);
  assert.deepEqual([x.d.transactions.filter((t) => t.account === 'cash').length, x.d.transactions.filter((t) => t.payslip).length], [2, 1]);
});

test('a rule made on one device does not overwrite a manual choice made on the other', () => {
  const start = base([row('a', '2026-12-01', 'SETEL KL', -100), row('b', '2026-12-02', 'SETEL PJ', -200)]);
  const [x, y] = [device(start), device(start)];
  y.change((d) => Object.assign(d.transactions[0], { category: 'Shopping', catSource: 'manual' }), 2000);
  x.change((d) => remember(d, 'SETEL', ensureCategory(d, 'Petrol')), 3000);
  y.merge(x);
  assert.deepEqual([get(y, 'a').category, get(y, 'b').category], ['Shopping', 'Petrol']);
  x.merge(y);
  assert.deepEqual(shared(x), shared(y));
});

test('the same rule, commitment and pot typed on both devices are not doubled', () => {
  const add = (n, cat) => (d) => {
    remember(d, 'SETEL', ensureCategory(d, cat));
    d.commitments.push({ id: `c${n}`, type: 'housing', name: 'Home', cents: 165000, day: 1 });
    d.pots.push({ id: `p${n}`, name: 'Emergency', balance: n * 100, target: 0, by: '' });
    d.accounts[`card-${n}`] = { id: `card-${n}`, kind: 'card', label: 'My Visa', last4: '' };
    d.transactions.push(row(`t${n}`, `2026-12-0${n}`, 'X', -n, { accountId: `card-${n}` }));
  };
  const [x, y] = [device(base()).change(add(1, 'Petrol'), 2000), device(base()).change(add(2, 'Fuel'), 3000)];
  x.merge(y);
  y.merge(x);
  assert.deepEqual([x.d.rules.length, x.d.rules[0].category, x.d.commitments.length, x.d.pots.map((p) => p.balance)], [1, 'Fuel', 1, [200]]);
  assert.equal(new Set(x.d.transactions.map((t) => t.accountId)).size, 1);
  assert.ok(x.d.accounts[x.d.transactions[0].accountId]);
  assert.deepEqual(shared(x), shared(y));
});

test('a category in use is never lost to a rename on the other device', () => {
  const x = device(base([row('a', '2026-12-01', 'SETEL', -100)])).change((d) => ensureCategory(d, 'Petrol'));
  const y = device(x.d);
  x.change((d) => renameCategory(d, 'Petrol', 'Fuel'), 5000);
  y.change((d) => bulkCategorise(d, new Set(['a']), 'Petrol'), 6000);
  x.merge(y);
  assert.equal(get(x, 'a').category, 'Petrol');
  assert.ok(x.d.settings.categories.includes('Petrol') && x.d.settings.categories.includes('Fuel'));
});

test('a slow clock cannot lose a newer edit after a merge', () => {
  const start = base([row('a', '2026-12-01', 'KFC', -100)]);
  const [fast, slow] = [device(start), device(start)];
  fast.change((d) => Object.assign(d.transactions[0], { category: 'Groceries', catSource: 'manual' }), 9_000_000);
  slow.merge(fast);
  slow.change((d) => Object.assign(d.transactions[0], { category: 'Healthcare', catSource: 'manual' }), 5000);
  fast.merge(slow);
  assert.equal(get(fast, 'a').category, 'Healthcare');
});

test('older backups without stamps combine, and device settings stay local', () => {
  const old = normalise({ v: 4, rules: [], settings: { lastExport: 'x' }, transactions: [row('a', '2026-12-01', 'KFC', -100, { category: 'Shopping', catSource: 'manual' })] });
  const now = device(base([row('a', '2026-12-01', 'KFC', -100, { accountId: 'card-1' })]));
  now.merge({ d: old });
  assert.deepEqual([get(now, 'a').category, get(now, 'a').accountId, now.d.settings.lastExport, now.d.settings.askPassphrase], ['Shopping', 'card-1', null, undefined]);
  assert.equal(looksLikeVault({ ...base(), sync: { stamps: { a: 'x' }, deleted: {} } }), false);
});

test('random edits on three devices always converge without losing additions', () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let round = 0; round < 60; round++) {
    const all = [0, 1, 2].map(() => device(base([0, 1, 2, 3].map((i) => row(`s${i}`, `2026-12-0${i + 1}`, `SHOP ${i}`, -100 - i)))));
    const added = new Set();
    let clock = 10_000;
    for (let step = 0; step < 25; step++) {
      const [x, y] = [all[rnd(3)], all[rnd(3)]];
      clock += rnd(50);
      const what = rnd(5);
      if (what === 0 && x !== y) x.merge(y);
      else if (what === 1) { const id = `n${round}-${step}`; added.add(id); x.change((d) => d.transactions.push(row(id, '2026-12-20', id, -step - 1, { account: 'cash', batch: undefined })), clock); }
      else if (what === 2 && x.d.transactions.length) { const id = x.d.transactions[rnd(x.d.transactions.length)].id; if (!added.has(id)) x.change((d) => { d.transactions = d.transactions.filter((t) => t.id !== id); }, clock); }
      else if (x.d.transactions.length) { const i = rnd(x.d.transactions.length); x.change((d) => Object.assign(d.transactions[i], { category: ['Groceries', 'Shopping'][rnd(2)], catSource: 'manual' }), clock); }
    }
    for (const [i, j] of [[0, 1], [1, 2], [2, 0], [0, 1], [1, 2]]) all[i].merge(all[j]);
    assert.deepEqual(shared(all[0]), shared(all[1]), `round ${round}`);
    assert.deepEqual(shared(all[1]), shared(all[2]), `round ${round}`);
    for (const id of added) assert.ok(get(all[0], id), `round ${round} lost ${id}`);
  }
});

test('the same statement imported on up to three devices, merged in any order, settles to one copy', () => {
  let seed = 11;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const lines = [['2026-11-01', 'ZUS', -1290], ['2026-11-01', 'ZUS', -1290], ['2026-11-03', 'SHELL', -5000], ['2026-11-09', 'TNG', -10100], ['2026-11-10', 'TNG', -10100]];
  for (let round = 0; round < 150; round++) {
    let clock = 10_000;
    const all = [0, 1, 2].map(() => device(base()));
    all.forEach((x, n) => {
      const b = `b${rnd(1000)}-${n}`;
      x.change((d) => { d.batches.push({ id: b, name: 'nov.pdf', at: '2026-12-01', count: 5 }); d.transactions.push(...lines.map(([date, s, c], i) => row(`${rnd(1e6)}-${n}-${i}`, date, s, c, { batch: b, accountId: 'card-x-1' }))); }, clock += rnd(20));
    });
    for (let step = 0; step < 8; step++) {
      const [x, y] = [all[rnd(3)], all[rnd(3)]];
      if (x !== y && rnd(2)) x.merge(y);
      else { const i = rnd(x.d.transactions.length); x.change((d) => Object.assign(d.transactions[i], { category: ['Groceries', 'Shopping'][rnd(2)], catSource: 'manual' }), clock += rnd(20)); }
    }
    for (let i = 0; i < 3; i++) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) all[a].merge(all[b]);
    for (const x of all) assert.deepEqual(x.d.transactions.map((t) => t.description).sort(), ['SHELL', 'TNG', 'TNG', 'ZUS', 'ZUS'], `round ${round}`);
    assert.deepEqual(shared(all[0]), shared(all[1]), `round ${round}`);
    assert.deepEqual(shared(all[1]), shared(all[2]), `round ${round}`);
  }
});
