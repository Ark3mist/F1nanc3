import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAmount } from '../public/js/core/money.js';
import { parseDate, detectDateOrder, addMonths } from '../public/js/core/dates.js';
import * as csv from '../public/js/core/csv.js';
import { readNumber } from '../public/js/core/accounts.js';
import { markDuplicates } from '../public/js/core/dedupe.js';
import { extractTransactions, extractPayslip, looksLikeCard } from '../public/js/core/extract.js';
import { pdfToLines, PdfCancelled } from '../public/js/core/pdf-text.js';

const sample = (n) => readFileSync(new URL(`../sample_data/${n}`, import.meta.url));
export function loadCsv(name, account) {
  const { rows } = csv.parseCsv(csv.decodeText(sample(name)));
  const h = csv.detectHeaderRow(rows);
  const map = csv.guessMapping(rows[h], account);
  return { map, h, rows: csv.applyMapping(rows.slice(h + 1), map, account) };
}

test('amount formats', () => {
  const cases = { '1,234.56': 123456, '1.234,56': 123456, '(12.00)': -1200, '12.00-': -1200, '-RM 5.10': -510,
    'RM1,000': 100000, '0.07': 7, '.80': 80, '1.005': 101, '12,34': 1234, '1,234,567.89': 123456789, 'MYR 9.90': 990, '$3': 300 };
  for (const [s, c] of Object.entries(cases)) assert.equal(parseAmount(s)?.cents, c, s);
  assert.deepEqual(parseAmount('1,600.00 CR'), { cents: 160000, marker: 'CR' });
  for (const s of ['', '-', 'abc', 'REF 12A', '1.2.3,4,5']) assert.equal(parseAmount(s), null, s);
});

test('date formats and order detection', () => {
  assert.equal(parseDate('05/11/2026'), '2026-11-05');
  assert.equal(parseDate('05/11/2026', { order: 'MDY' }), '2026-05-11');
  for (const s of ['5 Nov 2026', '05-NOV-26', '2026-11-05', 'Nov 5, 2026', '05Nov2026', '20261105', '2026-11-05T10:00']) assert.equal(parseDate(s), '2026-11-05', s);
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate('5 Nov'), null);
  assert.deepEqual(detectDateOrder(['01/02/2026', '01/25/2026']), { order: 'MDY', ambiguous: false });
  assert.equal(detectDateOrder(['01/02/2026', '03/04/2026']).ambiguous, true);
  assert.equal(addMonths('2026-01', -1), '2025-12');
});

test('CSV parser: quotes, embedded newlines, delimiters, BOM', () => {
  assert.deepEqual(csv.parseCsv('\ufeffa,b\r\n"x, ""y""","1\n2"\r\n').rows, [['a', 'b'], ['x, "y"', '1\n2']]);
  assert.deepEqual(csv.parseCsv('a;b\n1,5;2,5').rows[1], ['1,5', '2,5']);
  assert.equal(csv.decodeText(new Uint8Array([0x43, 0xe9])), 'Cé');
});

test('bank CSV: preamble skipped, signs correct, running balance reconciles', () => {
  const { h, rows, map } = loadCsv('dummy_bank.csv', 'bank');
  assert.equal(h, 2);
  assert.equal(rows.length, 55);
  assert.ok(rows.every((r) => r.flags.length === 0));
  assert.equal(rows.find((r) => /SALARY/.test(r.description)).cents, 850000);
  assert.equal(rows[0].cents, -165000);
  assert.deepEqual(csv.checkBalances(rows), { total: 54, ok: 54, inverted: false });
  assert.equal(map.amount, -1);
  assert.equal(csv.checkBalances(rows.map((r) => ({ ...r, cents: -r.cents }))).inverted, true);
});

test('card CSV: purchases are outflow, CR is inflow', () => {
  const { rows } = loadCsv('dummy_cc_statement.csv', 'card');
  assert.equal(rows.find((r) => /NETFLIX/.test(r.description)).cents, -5490);
  assert.equal(rows.find((r) => /PAYMENT RECEIVED/.test(r.description)).cents, 182000);
});

test('unparseable CSV rows are flagged, never dropped', () => {
  const rows = csv.applyMapping([['TOTAL', '', 'x'], ['01/13/2026', 'A', '5.00']],
    { date: 0, description: 1, amount: 2, debit: -1, credit: -1, balance: -1, positiveIs: 'in' }, 'bank');
  assert.equal(rows.length, 2);
  assert.ok(['bad-date', 'bad-amount', 'no-description'].every((f) => rows[0].flags.includes(f)));
  assert.equal(rows[1].date, '2026-01-13');
});

test('duplicates: re-import rejected, genuine repeats kept', () => {
  const t = { date: '2026-11-11', cents: -1290, description: 'Zus Coffee  KLCC' };
  const same = { ...t, description: 'ZUS COFFEE KLCC' };
  assert.deepEqual(markDuplicates([same, same], []).map((r) => r.dup), [null, 'file']);
  assert.deepEqual(markDuplicates([same, same], [t]).map((r) => r.dup), ['ledger', 'file']);
  assert.deepEqual(markDuplicates([same, same], [t, t]).map((r) => r.dup), ['ledger', 'ledger']);
  assert.equal(markDuplicates([{ ...t, cents: 1290 }], [t])[0].dup, null);
  const { rows } = loadCsv('dummy_cc_statement.csv', 'card');
  assert.ok(markDuplicates(rows, rows).every((r) => r.dup === 'ledger'));
});

test('bank PDF: sign from balance arithmetic, year rollover, continuation line', async () => {
  const pages = await pdfToLines(new Uint8Array(sample('dummy_bank.pdf')));
  const { rows, yearKnown, reconcile } = extractTransactions(pages, 'bank');
  assert.equal(yearKnown, true);
  assert.deepEqual(reconcile, { ok: true, difference: 0 });
  assert.deepEqual(rows.map((r) => [r.date, r.description, r.cents, r.flags]), [
    ['2026-12-28', 'SALARY ACME AIR SDN BHD', 850000, []],
    ['2027-01-02', 'HOUSING LOAN REPAYMENT', -165000, []],
    ['2027-01-05', 'SALE DEBIT JAYA GROCER BANGSAR', -18840, []],
    ['2027-01-09', 'DUITNOW TRANSFER ALI', 12000, []],
  ]);
});

test('card PDF: two date columns, FX row, CR payment, summary lines ignored', async () => {
  const { rows } = extractTransactions(await pdfToLines(new Uint8Array(sample('dummy_cc_statement.pdf'))), 'card');
  assert.deepEqual(rows.map((r) => [r.date, r.cents]), [
    ['2026-11-21', -5490], ['2026-11-24', -4485], ['2026-11-30', 160000], ['2026-12-15', -4185]]);
  assert.equal(rows[0].description, 'NETFLIX.COM');
});

test('locked PDF: retry after a wrong password, and cancel', async () => {
  const asked = [];
  const pages = await pdfToLines(new Uint8Array(sample('dummy_bank_locked.pdf')), async (wrong) => {
    asked.push(wrong);
    return wrong ? 'dummy123' : 'nope';
  });
  assert.deepEqual(asked, [false, true]);
  assert.equal(extractTransactions(pages, 'bank').rows.length, 4);
  await assert.rejects(pdfToLines(new Uint8Array(sample('dummy_bank_locked.pdf')), async () => null), PdfCancelled);
});

test('payslip PDF', async () => {
  const pages = await pdfToLines(new Uint8Array(sample('dummy_payslip.pdf')));
  assert.deepEqual(extractPayslip(pages.flat()), { date: '2026-11-25', gross: 1080000, deductions: 230000, net: 850000, balanced: true, ytd: { now: 118800, total: 1306800 } });
});

test('unknown sign and year are flagged as guesses', () => {
  const { rows } = extractTransactions([['05/01 SOMETHING 10.00 90.00']], 'bank', { fallbackYear: 2026 });
  assert.deepEqual([rows[0].date, rows[0].cents], ['2026-01-05', -1000]);
  assert.ok(rows[0].flags.includes('guessed-sign') && rows[0].flags.includes('guessed-year'));
});

test('spaced two-digit numbers after a date are not mistaken for years', () => {
  const page = ['Statement Date 30 NOV 2026', '25 NOV 99 SPEEDMART 0231 12.00', '26 NOV 26 KFC KLCC 9.00', '27-NOV-26 SHELL 50.00'];
  const { rows } = extractTransactions([page], 'card');
  assert.deepEqual(rows.map((r) => [r.date, r.description]), [
    ['2026-11-25', '99 SPEEDMART 0231'], ['2026-11-26', 'KFC KLCC'], ['2026-11-27', 'SHELL']]);
});

// Layout modelled on a Malaysian bilingual card statement. All data is made up.
const cardPages = (charge, closing) => [
  ['CREDIT CARD STATEMENT / PENYATA KAD KREDIT', 'MY 09 JAN 2026 29 JAN 2026', '0000-0000 WORLD CARD 20,000.00 75.00 5.00', 'Statement Balance (RM)'],
  ['Posting Date Transaction Date Transaction Description Amount (RM)', 'PREVIOUS BALANCE 100.00',
    '13 DEC 04 DEC BUS/MRT 111222333 SINGAPORE SG 15.00', '702SINGAPORE DOLLAR 4.60',
    '02 JAN 31 DEC 1713-7-ELEVEN-KLANG MY 10.00', 'Get 14% OFF all courses. Now till 30 June 2027 @', 'website > Search',
    '03 JAN 03 JAN TRANSFER / TOP-UP THANK YOU 100.00 CR', 'FROM SAMPLE PERSON', 'CONTINUED ON NEXT PAGE..'],
  ['08 JAN 06 JAN SAMPLE KITCHEN 50.00', charge, `STATEMENT BALANCE ${closing}`,
    '**Cash advance fee: 1% or a minimum of RM4.11', 'Finance charge for retail transaction 1.25% per month'],
];

test('bilingual card PDF: purchase dates, clean descriptions, balance proof', () => {
  const pages = cardPages('CURRENT MONTH FINANCE CHARGES RATE 17.00%', '75.00');
  assert.equal(looksLikeCard(pages.flat()), true);
  const { rows, reconcile } = extractTransactions(pages, 'card');
  assert.deepEqual(rows.map((r) => [r.date, r.description, r.cents, r.flags]), [
    ['2025-12-04', 'BUS/MRT 111222333 SINGAPORE SG', -1500, []],
    ['2025-12-31', '1713-7-ELEVEN-KLANG MY', -1000, []],
    ['2026-01-03', 'TRANSFER / TOP-UP THANK YOU', 10000, []],
    ['2026-01-06', 'SAMPLE KITCHEN', -5000, []]]);
  assert.deepEqual(reconcile, { ok: true, difference: 0 });
});

test('undated finance charge becomes a flagged row; a lost row breaks the proof', () => {
  const pages = cardPages('CURRENT MONTH FINANCE CHARGES RATE 17.00% 7.25', '82.25');
  const r = extractTransactions(pages, 'card');
  assert.deepEqual([r.rows.at(-1).cents, r.rows.at(-1).flags, r.reconcile.ok], [-725, ['statement-date'], true]);
  pages[2].shift();
  assert.deepEqual(extractTransactions(pages, 'card').reconcile, { ok: false, difference: 5000 });
});

// Layout modelled on a statement that covers several cards. All data is made up.
const multiCard = () => [
  ['UOB CARD CENTRE', 'STATEMENT OF ACCOUNT', 'Statement Date 05 JAN 26', 'Payment Due Date 25 JAN 26', 'Credit Limit (RM) 10,000.00',
    'IMPORTANT NOTICE EFFECTIVE 1 OCTOBER 2024, CERTAIN SERVICES WILL BE TAXED'],
  ['20 days from the Statement Date and applicable if'],
  ['Statement Date 05 JAN 26 Minimum Payment Due 50.00', 'Previous Balance Credit / Payment Debit / Fees', '300.00 302.00 .00 160.00 .00 158.00',
    'ONE MASTERCARD **0000-1111-2222-3333** SAMPLE PERSON', 'CREDIT LIMIT RM 10,000.00', 'PREVIOUS BAL 200.00', "25 DEC PAYMENT REC'D WITH THANKS 200.00 CR", '05 JAN CASH REBATE OTHERS 2.00 CR',
    '09 DEC 24MTH-EZBELI SAMPLE SHOP 06/24 100.00', '16 DEC CBTL-SAMPLE MALL MY 20.00', 'SUB-TOTAL 118.00'],
  ['MINIMUM PAYMENT DUE 25.00', 'SIMPLE VISA **0000-1111-2222-4444** SAMPLE PERSON', 'PREVIOUS BAL 100.00', "25 DEC PAYMENT REC'D WITH THANKS 100.00 CR", '08 DEC 99 SPEEDMART-0001 MY 15.00'],
  ['01 JAN AEON CO - SAMPLE MY 25.00', 'SUB-TOTAL 40.00', 'MINIMUM PAYMENT DUE 25.00'],
];

test('multi-card PDF: two-digit statement year beats dates in notices', () => {
  const pages = multiCard();
  assert.equal(looksLikeCard(pages.flat()), true);
  const r = extractTransactions(pages, 'card');
  assert.deepEqual(r.rows.map((x) => [x.date, x.cents]), [['2025-12-25', 20000], ['2026-01-05', 200], ['2025-12-09', -10000],
    ['2025-12-16', -2000], ['2025-12-25', 10000], ['2025-12-08', -1500], ['2026-01-01', -2500]]);
  assert.ok(r.rows.every((x) => !x.flags.length));
  assert.deepEqual(r.reconcile, { ok: true, difference: 0 });
  pages[4].shift();
  assert.equal(extractTransactions(pages, 'card').reconcile.difference, 2500);
});

test('a real closing balance after a sub-total takes precedence', () => {
  const r = extractTransactions([['Statement Date 05 JAN 26', 'PREVIOUS BALANCE 100.00', '02 JAN SHOP 10.00', 'SUB-TOTAL 10.00', 'STATEMENT BALANCE 110.00']], 'card');
  assert.deepEqual(r.reconcile, { ok: true, difference: 0 });
});

test('each row carries its own card, and only the last four digits survive', () => {
  const r = extractTransactions(multiCard(), 'card');
  assert.deepEqual(r.accounts.map((a) => a.label), ['UOB One Mastercard •3333', 'UOB Simple Visa •4444']);
  assert.deepEqual(r.rows.map((x) => x.accountId.slice(-4)), ['3333', '3333', '3333', '3333', '4444', '4444', '4444']);
  assert.doesNotMatch(JSON.stringify(r), /1111|2222|SAMPLE PERSON/);
});

test('card number formats; reference numbers are not cards', () => {
  assert.deepEqual(readNumber('0000-1111-2222-5555 WORLD MASTERCARD 20,000.00', 'card'), { last4: '5555', product: 'World Mastercard' });
  assert.equal(readNumber('XXXX-XXXX-XXXX-5555 PRINCIPAL', 'card').last4, '5555');
  assert.equal(readNumber('0000111122225555', 'card').last4, '5555');
  assert.equal(readNumber('Account No: 1234567890', 'bank').last4, '7890');
  for (const s of ['1-300-88-5465', 'W10-1808-32001529', 'Tel: 03-6204 7788', 'STATEMENT BALANCE 1,234.56']) assert.equal(readNumber(s, 'card'), null, s);
});

test('duplicates know about cards, and rows from the first release are recognised', () => {
  const t = { id: '1', date: '2026-11-11', cents: -1290, description: 'ZUS COFFEE', account: 'card' };
  const on = (accountId, x = {}) => ({ ...t, accountId, ...x });
  assert.equal(markDuplicates([on('a')], [on('b')])[0].dup, null);
  assert.equal(markDuplicates([on('a')], [t])[0].dup, 'ledger');
  const old = { ...t, id: 'old', date: '2026-11-13', description: 'ZUS COFFEE Get 14% OFF' };
  const [m] = markDuplicates([on('a')], [old]);
  assert.deepEqual([m.dup, m.matchId], ['near', 'old']);
  assert.equal(markDuplicates([on('a')], [{ ...old, date: '2026-12-11' }])[0].dup, null, 'next month is a new purchase');
  assert.equal(markDuplicates([on('a')], [{ ...old, accountId: 'a' }])[0].dup, null, 'current rows match exactly or not at all');
});

test('due date: beside its label, under a shared heading, or estimated', () => {
  const inline = extractTransactions(multiCard(), 'card');
  assert.deepEqual([inline.due, inline.dueEstimated, inline.rows[0].payMonth, inline.accounts[0].cycle], ['2026-01-25', false, '2026-01', { day: 5, gap: 20 }]);
  const head = ['CREDIT CARD STATEMENT', 'Statement / Invoice Date Payment Due Date', 'Tarikh Penyata Tarikh Akhir Bayaran', 'MY 20 DEC 2026 10 JAN 2027', '18 DEC SHOP 10.00'];
  assert.equal(extractTransactions([head], 'card').due, '2027-01-10');
  const none = extractTransactions([['Statement Date 05 JAN 26', '04 JAN SHOP 10.00']], 'card');
  assert.deepEqual([none.due, none.dueEstimated], ['2026-01-25', true]);
  assert.equal(extractTransactions([['Statement Date 05 JAN 26', '04 JAN SHOP 10.00 90.00']], 'bank').rows[0].payMonth, undefined);
});

test('payslip dates: dotted, or only a month name', () => {
  const base = ['| TOTAL EARNINGS : 5,000.00 | TOTAL DEDUCTIONS : 1,000.00 |', '| NET PAY : 4,000.00 |', '| Contribution for the Month | Year To Date |'];
  assert.deepEqual(extractPayslip(['| Month : February 2026 |', ...base, 'DATE : 27.02.2026']), { date: '2026-02-27', gross: 500000, deductions: 100000, net: 400000, balanced: true });
  assert.equal(extractPayslip(['| Month : February 2026 |', ...base]).date, '2026-02-28');
});

test('payslip year-to-date EPF; the same payslip with another date is not a second salary', () => {
  const p = extractPayslip(['Gross Pay 5,000.00', '| Meal Allowance 300.00 | EPF Employee Contr. 550.00 |', 'Total Deductions 1,000.00', 'Net Pay 4,000.00', '| Contribution | Current | Month | Year To Date |', '| Employer EPF 600.00 600.00 7,200.00 |', '| Employee EPF 550.00 550.00 6,600.00 |']);
  assert.deepEqual(p.ytd, { now: 55000, total: 660000 });
  const slip = (date) => ({ id: date, date, cents: 400000, description: `Payslip ${date.slice(0, 7)}`, account: 'payslip' });
  assert.equal(markDuplicates([slip('2026-12-31')], [slip('2026-12-25')])[0].dup, 'near');
  assert.equal(markDuplicates([slip('2027-01-31')], [slip('2026-12-25')])[0].dup, null);
});
