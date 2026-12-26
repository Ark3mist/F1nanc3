import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as csv from '../public/js/core/csv.js';
import { categorise, recategorise, suggestPattern, CATEGORIES, DEBT, INCOME, TRANSFERS, UNCATEGORIZED } from '../public/js/core/rules.js';
import { detectRecurring, installmentProgress, merchantKey } from '../public/js/core/recurring.js';
import { blank, looksLikeVault, normalise } from '../public/js/core/vault-data.js';
import { applyCommitments, dueDate, paymentsLeft } from '../public/js/core/commitments.js';
import { withBudgetMonth } from '../public/js/core/budget.js';
import { payAgainstYear, review, topUpFee } from '../public/js/core/review.js';
import { allCategories, bulkCategorise, bulkUndo, deleteCategory, ensureCategory, parseShortcut, remember, renameCategory } from '../public/js/core/custom.js';
import { potPlan, savingsHistory } from '../public/js/core/savings.js';
import { analyse, monthSummary, spikes, cutTargets } from '../public/js/core/insights.js';

let id = 0;
const tx = (date, description, cents, extra = {}) => {
  const t = { id: `t${id++}`, date, description, cents, account: 'bank', ...extra };
  return { ...t, ...(t.category ? {} : categorise(t)) };
};
function ledger() {
  const read = (name, account) => {
    const { rows } = csv.parseCsv(readFileSync(new URL(`../sample_data/${name}`, import.meta.url), 'utf8'));
    const h = csv.detectHeaderRow(rows);
    return csv.applyMapping(rows.slice(h + 1), csv.guessMapping(rows[h], account), account);
  };
  return [...read('dummy_bank.csv', 'bank'), ...read('dummy_cc_statement.csv', 'card')]
    .map((r) => tx(r.date, r.description, r.cents, { account: r.account }));
}
const settings = { discretionary: ['Dining & Food', 'Shopping', 'Transport & Fuel'] };

test('built-in rules', () => {
  const cases = [
    ['JAYA GROCER BANGSAR', -1, 'bank', 'Groceries'], ['GRAB PAYLATER INST', -1, 'bank', DEBT],
    ['GRABFOOD KL', -1, 'card', 'Dining & Food'], ['GRAB*RIDE 123', -1, 'card', 'Transport & Fuel'],
    ['1713-7-ELEVEN-KLANG MY', -1, 'card', '7-Eleven'], ['7-ELEVEN MALAYSIA SDN', -1, 'card', '7-Eleven'], ['7ELEVEN', -1, 'cash', '7-Eleven'],
    ['24MTH-EZBELI SAMPLE SHOP 06/24', -1, 'card', DEBT], ['FAMILYMART-PLUS KL', -1, 'card', 'Groceries'], ['CBTL-KL', -1, 'card', 'Dining & Food'],
    ['TNB BILL', -1, 'bank', 'Recurring / Subscriptions'], ['MALAIAN TRADING', -1, 'card', UNCATEGORIZED],
    ['PAYMENT RECEIVED - THANK YOU', 1, 'card', TRANSFERS], ['CREDIT CARD PAYMENT 55', -1, 'bank', TRANSFERS],
    ['HARVEY NORMAN INSTALMENT 03/12', -1, 'card', DEBT], ['DUITNOW TRANSFER RESTORAN ALI', -1, 'bank', 'Dining & Food'],
    ['DUITNOW TRANSFER ALI', -1, 'bank', TRANSFERS], ['LATE PAYMENT CHARGE', -1, 'card', DEBT], ['RETAIL INTEREST CHARGES', -1, 'card', DEBT],
    ['SALARY ACME', 1, 'bank', INCOME], ['INTEREST CREDIT', 1, 'bank', INCOME], ['H&M PAVILION', -1, 'card', 'Shopping'],
  ];
  for (const [d, sign, account, want] of cases) assert.equal(categorise({ description: d, cents: sign * 100, account }).category, want, d);
  assert.equal(CATEGORIES.length, 12);
});

test('user rules win, apply retroactively, and respect manual edits', () => {
  const rules = [{ id: 'r', pattern: 'xqz', category: 'Shopping' }, { id: 's', pattern: 'NETFLIX', category: 'Dining & Food' }];
  const txs = [tx('2026-01-01', 'XQZ TRADING 1', -100), tx('2026-01-02', 'NETFLIX', -100),
    tx('2026-01-03', 'XQZ TRADING 2', -100, { category: 'Healthcare', catSource: 'manual' })];
  const { transactions, changed } = recategorise(txs, rules);
  assert.deepEqual(transactions.map((t) => t.category), ['Shopping', 'Dining & Food', 'Healthcare']);
  assert.equal(changed, 2);
  assert.equal(recategorise(transactions, []).transactions[0].category, UNCATEGORIZED);
  assert.equal(suggestPattern('JAYA GROCER BANGSAR 0231 KL'), 'JAYA GROCER BANGSAR');
});

test('recurring detector on the sample ledger: no misses, no false alarms', () => {
  const found = detectRecurring(ledger()).filter((r) => r.active);
  const names = found.map((r) => r.name).sort();
  assert.deepEqual(names, ['ANYTIME FITNESS TTDI', 'GREAT EASTERN TAKAFUL', 'HARVEY NORMAN INSTALMENT', 'HOUSING LOAN REPAYMENT',
    'NETFLIX.COM', 'SPOTIFY STOCKHOLM', 'TNB BILL PAYMENT', 'UNIFI HOME BILL']);
  assert.equal(found.find((r) => r.name === 'NETFLIX.COM').annual, 5490 * 12);
  const plan = found.find((r) => /HARVEY/.test(r.name));
  assert.deepEqual(plan.plan, { paid: 7, total: 12, left: 5 });
  assert.equal(plan.outstanding, 5 * 24900);
  assert.equal(plan.annual, 5 * 24900);
});

test('recurring detector edge cases', () => {
  const r = (...x) => detectRecurring(x.map(([d, n, c]) => tx(d, n, c)));
  assert.equal(r(['2026-01-05', 'GYMX', -5000]).length, 0);
  assert.equal(r(['2026-01-05', 'GYMX', -5000], ['2026-01-20', 'GYMX', -5000]).length, 0, 'same month');
  assert.equal(r(['2026-01-05', 'GYMX', -5000], ['2026-02-05', 'GYMX', -5000]).length, 1);
  assert.equal(r(['2026-01-05', 'GYMX', -5000], ['2026-02-05', 'GYMX', -19000]).length, 0, 'amount differs');
  assert.equal(r(...['03', '10', '17', '24', '31'].map((d) => [`2026-01-${d}`, 'JAYA GROCER', -12000]),
    ...['07', '14', '21'].map((d) => [`2026-02-${d}`, 'JAYA GROCER', -12100])).length, 0, 'weekly shop');
  const two = r(...[1, 2, 3].flatMap((m) => [[`2026-0${m}-04`, 'APPLE.COM/BILL', -390], [`2026-0${m}-19`, 'APPLE.COM/BILL', -4490]]));
  assert.deepEqual(two.map((x) => x.typical).sort((a, b) => a - b), [390, 4490], 'two plans, one merchant');
  const lapsed = detectRecurring([tx('2026-01-05', 'GYMX', -5000), tx('2026-02-05', 'GYMX', -5000), tx('2026-08-01', 'OTHER', -100)]);
  assert.equal(lapsed[0].active, false);
  assert.equal(installmentProgress('SHOP 03/12'), null);
  assert.equal(merchantKey('NETFLIX.COM 88231'), 'NETFLIX.COM');
});

test('no double counting: payslip vs salary credit, card bill vs purchases', () => {
  const txs = [
    tx('2026-11-25', 'Payslip', 850000, { payslip: { gross: 1080000, deductions: 230000, net: 850000 } }),
    tx('2026-11-27', 'SALARY ACME', 850000), tx('2026-11-28', 'CREDIT CARD PAYMENT', -30000),
    tx('2026-11-05', 'SHOPEE', -30000, { account: 'card' }), tx('2026-11-06', 'SHOPEE REFUND', 5000, { account: 'card' }),
    tx('2026-11-07', 'MYSTERY CREDIT', 9900),
  ];
  const s = monthSummary(txs, '2026-11');
  assert.deepEqual([s.income, s.expense, s.net, s.unclassifiedIn], [850000, 25000, 825000, 9900]);
  assert.equal(s.savingsRate, 825000 / 850000);
  assert.equal(monthSummary(txs.slice(1), '2026-11').income, 850000);
});

test('spikes need three real months and more than 20%', () => {
  const m = (month, c) => tx(`2026-${month}-10`, 'KFC', -c);
  const base = [m('01', 10000), m('02', 10000), m('03', 10000)];
  assert.equal(spikes([...base, m('04', 12000)], '2026-04').items.length, 0);
  assert.equal(spikes([...base, m('04', 12001)], '2026-04').items.length, 1);
  assert.equal(spikes(base, '2026-03').ready, false);
  assert.equal(spikes([base[0], base[2], m('04', 90000)], '2026-04').ready, false);
});

test('cut targets: exact arithmetic', () => {
  const txs = [tx('2026-01-10', 'KFC', -10000), tx('2026-02-10', 'KFC', -20000), tx('2026-02-11', 'SHOPEE', -4000)];
  const { months, items } = cutTargets(txs, '2026-02', settings.discretionary);
  assert.equal(months, 2);
  assert.deepEqual(items[0], { category: 'Dining & Food', total: 30000, monthly: 15000,
    cut15: { monthly: 2250, annual: 27000 }, cut25: { monthly: 3750, annual: 45000 } });
});

test('full analysis of November sample data', () => {
  const a = analyse(ledger(), '2026-11', settings);
  assert.equal(a.summary.income, 850000);
  assert.deepEqual(a.spikes.items.map((s) => s.category), ['Dining & Food', 'Shopping', 'Healthcare']);
  assert.equal(a.summary.debt, 165000 + 24900);
  assert.equal(a.outstanding, 5 * 24900);
  assert.equal(analyse(ledger(), '2026-10', settings).penalties.length, 2);
});

test('older vaults gain the 7-Eleven category without touching manual choices', () => {
  const old = { v: 1, rules: [], settings: { currency: 'MYR', discretionary: ['Shopping'] }, transactions: [
    { id: 'a', date: '2026-01-01', description: '7-ELEVEN KL', cents: -500, account: 'card', category: UNCATEGORIZED, catSource: 'none' },
    { id: 'b', date: '2026-01-01', description: '7-ELEVEN KL', cents: -500, account: 'card', category: 'Groceries', catSource: 'manual' }] };
  const v2 = normalise(old);
  assert.deepEqual(v2.transactions.map((t) => t.category), ['7-Eleven', 'Groceries']);
  assert.deepEqual(v2.settings.discretionary, ['Shopping', '7-Eleven']);
  v2.settings.discretionary = [];
  assert.deepEqual(normalise(v2).settings.discretionary, [], 'migrates once only');
});

test('an instalment counter is enough from one statement; card rebates reduce spending', () => {
  const txs = [tx('2026-01-09', '24MTH-EZBELI SAMPLE SHOP 06/24', -10000, { account: 'card' }),
    tx('2026-01-10', 'CASH REBATE OTHERS', 200, { account: 'card' })];
  const [plan] = detectRecurring(txs);
  assert.deepEqual([plan.active, plan.isDebt, plan.outstanding, plan.annual], [true, true, 180000, 120000]);
  const s = monthSummary(txs, '2026-01');
  assert.deepEqual([s.expense, s.unclassifiedIn], [9800, 0]);
});

const commit = (x) => ({ id: 'c1', type: 'housing', name: 'Home', cents: 165000, day: 1, start: '2026-01', end: '', keyword: '', ...x });

test('commitment already on the statement is counted once', () => {
  const real = [tx('2026-03-02', 'HOUSING LOAN REPAYMENT', -165000), tx('2026-03-25', 'SALARY', 800000)];
  const a = analyse(real, '2026-03', settings, [commit()]);
  assert.deepEqual([a.summary.expense, a.summary.debt, a.expected], [165000, 165000, 0]);
  assert.equal(a.recurring.filter((r) => r.active).length, 1);
});

test('commitment missing from statements is added once a month, and only where data exists', () => {
  const real = [tx('2026-01-10', 'KFC', -1000), tx('2026-03-10', 'KFC', -1000)];
  const { transactions } = applyCommitments(real, [commit({ start: '2026-02' })]);
  assert.deepEqual(transactions.filter((t) => t.commitment).map((t) => t.date), ['2026-03-01']);
  assert.equal(analyse(real, '2026-03', settings, [commit()]).summary.expense, 166000);
  assert.equal(real.length, 2);
});

test('transfer to a parent becomes family support; another transfer does not', () => {
  const real = [tx('2026-03-05', 'DUITNOW TRANSFER SAMPLE', -50000), tx('2026-03-06', 'DUITNOW TRANSFER OTHER', -30000)];
  const s = analyse(real, '2026-03', settings, [commit({ type: 'parent', name: 'Mum', cents: 50000, day: 5 })]).summary;
  assert.deepEqual([s.byCategory['Family Support'], s.expense, s.transfersOut], [50000, 50000, 30000]);
});

test('two equal commitments never claim the same row; keyword tolerates a rate change', () => {
  const real = [tx('2026-03-05', 'DUITNOW TRANSFER SAMPLE', -50000), tx('2026-03-01', 'HLB HP 1234', -92000)];
  const list = [commit({ id: 'a', type: 'parent', cents: 50000, day: 5 }), commit({ id: 'b', type: 'spouse', cents: 50000, day: 5 }),
    commit({ id: 'h', type: 'hire', cents: 90000, keyword: 'hlb hp' })];
  const a = analyse(real, '2026-03', settings, list);
  assert.deepEqual([a.summary.expense, a.expected], [50000 + 50000 + 92000, 50000]);
});

test('commitment dates, end month and outstanding', () => {
  assert.equal(dueDate({ day: 31 }, '2026-02'), '2026-02-28');
  assert.equal(paymentsLeft(commit({ end: '2027-03' }), '2026-12'), 3);
  assert.equal(paymentsLeft(commit(), '2026-12'), null);
  const a = analyse([tx('2026-12-10', 'KFC', -1000)], '2026-12', settings, [commit({ end: '2027-03' })]);
  assert.deepEqual([a.outstanding, a.recurringAnnual], [3 * 165000, 3 * 165000]);
  assert.equal(analyse([tx('2027-05-10', 'KFC', -1000)], '2027-05', settings, [commit({ end: '2027-03' })]).summary.expense, 1000);
  assert.ok(!a.cuts.items.some((c) => c.category === DEBT));
});

test('stored rows with a glued finance-charge footer are repaired', () => {
  const d = normalise({ v: 2, rules: [], settings: {}, transactions: [
    { id: 'm', date: '2026-12-09', description: 'McDonalds KL MY CURRENT MONTH FINANCE CHARGES RATE 17.00%', cents: -1000, account: 'card', category: DEBT, catSource: 'builtin' },
    { id: 'f', date: '2026-12-09', description: 'CURRENT MONTH FINANCE CHARGES RATE 17.00%', cents: -700, account: 'card', category: DEBT, catSource: 'builtin' }] });
  assert.deepEqual(d.transactions.map((t) => [t.description, t.category]), [['McDonalds KL MY', 'Dining & Food'], ['CURRENT MONTH FINANCE CHARGES RATE 17.00%', DEBT]]);
});

test('card bills are paid from the income of the month they fall due', () => {
  const rows = [tx('2026-11-20', 'KFC', -40000, { account: 'card', payMonth: '2026-12' }), tx('2026-12-03', 'KFC', -10000, { account: 'card', payMonth: '2026-12' }),
    tx('2026-12-31', 'Payslip', 500000, { payslip: { net: 500000 } }), tx('2026-11-20', 'KFC', -700)];
  const due = analyse(withBudgetMonth(rows), '2026-12', settings).summary;
  assert.deepEqual([due.income, due.expense, due.net], [500000, 50000, 450000]);
  assert.equal(analyse(withBudgetMonth(rows), '2026-11', settings).summary.expense, 700, 'bank rows keep their own date');
  assert.equal(analyse(withBudgetMonth(rows, {}, 'purchase'), '2026-12', settings).summary.expense, 10000);
});

test('card cycle places rows without a due date; month ends are safe', () => {
  const at = (date, cycle) => withBudgetMonth([tx(date, 'KFC', -1, { account: 'card', accountId: 'a' })], { a: { cycle } })[0].month;
  assert.equal(at('2026-11-09', { day: 9, gap: 20 }), '2026-11');
  assert.equal(at('2026-11-10', { day: 9, gap: 20 }), '2026-12');
  assert.equal(at('2026-11-21', { day: 20, gap: 21 }), '2027-01');
  assert.equal(at('2026-02-10', { day: 31, gap: 20 }), '2026-03');
  assert.equal(at('2026-02-10', undefined), undefined);
});

test('rows saved before due dates were kept are placed by their statement', () => {
  const row = (id, date, batch) => ({ id, date, batch, description: 'KFC', cents: -1, account: 'card', category: 'Dining & Food', catSource: 'builtin' });
  const d = normalise({ v: 3, rules: [], settings: {}, transactions: [row('a', '2026-11-04', 'x'), row('b', '2026-12-08', 'x'), row('c', '2026-07-01', 'y'), row('d', '2026-11-30', 'y')] });
  assert.deepEqual(d.transactions.map((t) => t.payMonth), ['2026-12', '2026-12', undefined, undefined]);
  assert.equal(d.settings.cardMonth, 'due');
});

const run = (rows, commitments = [], month = '2026-12') => {
  const a = analyse(rows, month, settings, commitments);
  return review({ a, rows: a.transactions, month, commitments, $: (c) => (c / 100).toFixed(2) });
};
const pay = (cents, extra = {}) => tx('2026-12-31', 'Payslip', cents, { account: 'payslip', payslip: { net: cents, ...extra } });

test('review: no income means no opinion', () => {
  const r = run([tx('2026-12-02', 'KFC', -1000)]);
  assert.deepEqual([r.opinion, r.verdict.level], ['none', 'none']);
});

test('review: verdict follows the figures and gaps qualify the opinion', () => {
  const good = run([pay(1000000), tx('2026-12-02', 'KFC', -200000)]);
  assert.deepEqual([good.verdict.level, good.verdict.title, good.opinion], ['warn', 'In surplus on paper, not yet proven', 'qualified']);
  assert.equal(good.advice[0].title, 'List your fixed commitments');
  assert.ok(good.advice.some((x) => x.title === 'Move 4000.00 to savings on payday' && x.yearly === 0));
  assert.equal(run([pay(100000), tx('2026-12-02', 'KFC', -200000)]).verdict.level, 'bad');
  const thin = run([pay(1000000), tx('2026-12-02', 'KFC', -750000)]);
  assert.deepEqual([thin.verdict.level, thin.tests.find((t) => t.id === 'stress').status], ['warn', 'fail']);
  assert.equal(run([pay(1000000), tx('2026-12-02', 'LATE PAYMENT CHARGE', -1000, { account: 'card' })]).advice[0].title, 'Stop paying interest and late fees');
});

test('review: the statement adds up, and complete books earn a clean opinion', () => {
  const months = ['10', '11', '12'].flatMap((m) => [tx(`2026-${m}-25`, 'SALARY', 900000), tx(`2026-${m}-02`, 'KFC', -200000), tx(`2026-${m}-01`, 'HOUSING LOAN', -165000)]);
  const r = run(months, [commit()]);
  const { income, fixed, variable, unexplained, net } = r.statement;
  assert.equal(income - fixed - variable - unexplained, net);
  assert.deepEqual([r.opinion, r.reasons, fixed, r.verdict.level], ['clean', [], 165000, 'good']);
  assert.ok(r.advice.some((x) => x.yearly > 0));
});

test('review: pay against the year, from EPF', () => {
  assert.equal(payAgainstYear({ ytd: { now: 1000, total: 12000 } }, '2026-12-31'), 1);
  assert.equal(payAgainstYear({ ytd: { now: 700, total: 12000 } }, '2026-12-31'), 0.7);
  assert.equal(payAgainstYear({}, '2026-12-31'), null);
  assert.equal(payAgainstYear({ ytd: { now: 1096, total: 1848 } }, '2026-12-31'), null, 'implausible');
  assert.ok(run([pay(1000000, { ytd: { now: 700, total: 12000 } })]).advice.some((x) => x.title === 'Make this month your spending ceiling'));
  assert.ok(run([pay(1000000, { ytd: { now: 1500, total: 12000 } })]).advice.some((x) => x.title === 'Do not budget from this month'));
});

test('review: a 1% top-up fee is recognised, ordinary amounts are not', () => {
  const fee = (cents, d = 'TNG-EWALLET KL') => topUpFee({ cents, description: d });
  assert.deepEqual([fee(-10100), fee(-5050), fee(-10000), fee(-4286), fee(-10100, 'KFC')], [100, 50, 0, 0, 0]);
});

test('SETEL = Petrol creates the category, applies to the past and is remembered', () => {
  const d = normalise({ v: 4, rules: [], settings: {}, transactions: [tx('2026-01-01', 'ECS* SETEL VENTURES', -9000), tx('2026-01-02', 'SHELL', -5000)] });
  const { pattern, category } = parseShortcut(' SETEL = Petrol ');
  assert.equal(remember(d, pattern, ensureCategory(d, category)), 1);
  assert.deepEqual(d.transactions.map((t) => t.category), ['Petrol', 'Transport & Fuel']);
  assert.equal(categorise({ description: 'SETEL KLCC', cents: -1, account: 'card' }, d.rules).category, 'Petrol', 'future rows');
  assert.equal(ensureCategory(d, 'petrol'), 'Petrol');
  remember(d, 'setel', 'Shopping');
  assert.equal(d.rules.length, 1, 'same merchant replaces its rule');
  for (const bad of ['SETEL', '= Petrol', 'SETEL =', 'a=b=c', 'S = Petrol']) assert.throws(() => parseShortcut(bad), bad);
});

test('custom categories: display names resolve, rename and delete keep data consistent', () => {
  const d = normalise({ v: 4, rules: [], settings: {}, transactions: [tx('2026-01-01', 'SETEL', -9000)] });
  const label = (c) => (c === 'Transport & Fuel' ? 'Transport' : c);
  assert.equal(ensureCategory(d, 'transport', label), 'Transport & Fuel');
  remember(d, 'SETEL', ensureCategory(d, 'Petrol', label));
  d.settings.discretionary.push('Petrol');
  renameCategory(d, 'Petrol', 'Fuel', label);
  assert.deepEqual([d.transactions[0].category, d.rules[0].category, d.settings.categories, d.settings.discretionary.includes('Fuel')], ['Fuel', 'Fuel', ['Fuel'], true]);
  assert.throws(() => renameCategory(d, 'Fuel', 'groceries', label));
  assert.equal(allCategories(d).at(-1), UNCATEGORIZED);
  deleteCategory(d, 'Fuel');
  assert.deepEqual([d.transactions[0].category, d.rules, d.settings.categories], ['Transport & Fuel', [], []]);
  assert.throws(() => ensureCategory(d, 'x'.repeat(25)));
});

test('savings history: left over and moved are separate; months without income are not totalled', () => {
  const rows = [tx('2026-01-25', 'SALARY', 500000), tx('2026-01-05', 'KFC', -100000), tx('2026-01-26', 'TRANSFER TO SAVINGS 1', -150000), tx('2026-01-27', 'DUITNOW TRANSFER ALI', -5000),
    tx('2026-02-05', 'KFC', -70000), tx('2026-04-05', 'KFC', -1)];
  const s = savingsHistory(rows, [], '2026-03');
  assert.deepEqual([s.count, s.net, s.moved, s.rate, s.averageExpense, s.months.length], [1, 400000, 150000, 0.8, 100000, 2]);
});

test('savings pot plan', () => {
  assert.deepEqual(potPlan({ balance: 100000, target: 400000, by: '2027-02' }, '2026-12'), { remaining: 300000, progress: 0.25, months: 3, monthly: 100000, late: false });
  assert.equal(potPlan({ balance: 5, target: 10, by: '2026-11' }, '2026-12').late, true);
  assert.deepEqual([potPlan({ balance: 5, target: 0 }, '2026-12').progress, potPlan({ balance: 20, target: 10, by: '2027-01' }, '2026-12').remaining], [null, 0]);
});

test('bulk change: by hand, or remembered, and fully undone', () => {
  const d = normalise({ v: 4, settings: {}, rules: [{ id: 'r', pattern: 'TNG RFID', category: 'Shopping' }], transactions: [
    { ...tx('2026-01-01', 'TNG-EWALLET KL', -10100), id: 'a' }, { ...tx('2026-01-02', 'TNG-EWALLET KL', -5050), id: 'b' }, { ...tx('2026-01-03', 'SHELL', -5000), id: 'c' }] });
  const start = structuredClone(d);
  const hand = bulkCategorise(d, new Set(['a']), 'Groceries');
  assert.deepEqual(d.transactions.map((t) => [t.category, t.catSource]).slice(0, 2), [['Groceries', 'manual'], ['Transport & Fuel', 'builtin']]);
  assert.deepEqual([hand.count, hand.others], [1, 0]);
  bulkUndo(d, hand.undo);
  assert.deepEqual(d, start);
  const rule = bulkCategorise(d, new Set(['a']), 'Shopping', 'TNG-EWALLET');
  assert.deepEqual([rule.others, d.transactions.map((t) => t.category), d.rules.length], [1, ['Shopping', 'Shopping', 'Transport & Fuel'], 2]);
  bulkUndo(d, rule.undo);
  assert.deepEqual(d, start);
});

test('older vaults are asked about the passphrase once; new ones are not', () => {
  const old = normalise({ v: 4, rules: [], settings: {}, transactions: [] });
  assert.equal(old.settings.askPassphrase, true);
  delete old.settings.askPassphrase;
  assert.equal(normalise(old).settings.askPassphrase, undefined);
  assert.equal(blank().settings.askPassphrase, undefined);
});

test('plain backups are checked before use', () => {
  const good = { ...blank(), transactions: [{ ...tx('2026-01-01', 'KFC', -100), account: 'cash' }] };
  assert.equal(looksLikeVault(good), true);
  for (const bad of [null, {}, { ...good, rules: 'x' }, { ...good, transactions: [{ ...good.transactions[0], cents: 1.5 }] }, { ...good, transactions: [{ ...good.transactions[0], date: 'soon' }] }]) assert.equal(looksLikeVault(bad), false);
});
