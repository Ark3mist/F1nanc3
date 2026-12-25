// Regex heuristics that turn statement text into staged rows. This is a guess
// by nature, so every row carries flags and nothing is committed unreviewed.
import { parseAmount } from './money.js';
import { parseDate, detectDateOrder, daysBetween } from './dates.js';
import { cycleOf, addDays } from './budget.js';
import { accountId, detectBank, makeAccount, readNumber } from './accounts.js';

const MON = '(?:jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogos?|sep|sept|oct|okt|nov|dec|dis)[a-z]*';
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[-/ ]?${MON}(?:[-/ ,]*20\\d{2}|[-/]?\\d{2}(?![\\d.,:/-]))?|\\d{1,2}[/-]\\d{1,2}(?:[/-](?:20\\d{2}|\\d{2}))?)(?![\\d.,/])`;
const LINE_DATE = new RegExp(`^(${DATE})\\s+(.*)$`, 'i');
const FULL_DATE = new RegExp(`\\b(\\d{1,2}[-/ ]${MON}[-/ ,]*20\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-](?:20)?\\d{2}|20\\d{2}-\\d{2}-\\d{2})\\b`, 'gi');
const AMOUNT = /(?<![\d.,/])[-+(]?\s?(?:RM|MYR|\$)?\s?(?:\d{1,3}(?:,\d{3})+|\d*)\.\d{2}(?![\d/%.])\)?(?:\s?(?:CR|DR)\b|[-+](?!\d))?/gi;
const NOT_A_ROW = /(opening|closing|previous|beginning|ending|outstanding|current|new|statement) bal(ance)?\b|balance (b\/?f|c\/?f|brought|carried)|baki (awal|akhir)|credit limit|payment due|minimum (payment|amount) due|statement (date|period)|sub-?total|^\W*total|^\W*jumlah/i;
const OPENING = /(opening|previous|beginning) bal(ance)?\b|balance (b\/?f|brought)|baki awal/i;
const CLOSING = /(statement|closing|ending|new) balance|baki akhir/i;
const SUBTOTAL = /^\W*sub-?total/i; // some card statements close each card with this
const PENALTY = /finance charge|interest charge|late (payment )?(charge|fee)/i;

/** Statement titles are explicit, so a wrong choice in the UI can be corrected. */
export const looksLikeCard = (lines) => lines.slice(0, 15).some((l) => /credit card statement|penyata kad kredit|card cent(re|er)/i.test(l))
  || (lines.some((l) => /credit limit/i.test(l)) && lines.some((l) => /minimum payment due/i.test(l)));

const LABEL = /statement[^\d]{0,20}date|tarikh penyata/i;
// Two-digit years are safe only here: elsewhere "13 NOV 04 NOV" would read as 2004.
const LABELLED_DATE = new RegExp(`\\b(\\d{1,2}[-/ ]?${MON}[-/ ,]*(?:20\\d{2}|\\d{2}(?!\\d))|\\d{1,2}[/-]\\d{1,2}[/-](?:20)?\\d{2}|20\\d{2}-\\d{2}-\\d{2})\\b`, 'i');

/** The date printed next to, or just under, the "Statement Date" label. */
function statementDate(lines) {
  const at = lines.flatMap((l, i) => (LABEL.test(l) ? [i] : []));
  const read = (s) => { const m = s?.match(LABELLED_DATE); return m ? parseDate(m[1]) : null; };
  for (const i of at) {
    const d = read(lines[i].slice(lines[i].search(LABEL)));
    if (d) return d;
  }
  for (const i of at) for (const n of [1, 2, 3]) { const d = read(lines[i + n]); if (d) return d; }
  return null;
}

/** When the bill must be paid: near its label, and 5 to 35 days after the statement. */
function paymentDueDate(lines, statement) {
  const all = new RegExp(LABELLED_DATE.source, 'gi');
  for (const [i, l] of lines.entries()) {
    const at = l.search(/due date|tarikh akhir bayaran/i);
    if (at < 0) continue;
    const near = [l.slice(at), ...lines.slice(i + 1, i + 4)].join(' ');
    const hit = [...near.matchAll(all)].map((m) => parseDate(m[1])).find((d) => d && daysBetween(statement, d) >= 5 && daysBetween(statement, d) <= 35);
    if (hit) return hit;
  }
  return null;
}

/** A date without a year belongs to the last such month before the statement date. */
function yearInference(lines) {
  const printed = statementDate(lines);
  if (printed) {
    const [y, m] = printed.split('-').map(Number);
    return { known: true, date: printed, infer: (mon) => (mon > m ? y - 1 : y) };
  }
  let text = lines.filter((l) => /statement|tarikh penyata|period/i.test(l)).join(' ');
  if (!text.match(FULL_DATE)) text = lines.slice(0, 60).join(' ');
  const found = [...text.matchAll(FULL_DATE)].map((m) => parseDate(m[1])).filter(Boolean);
  if (!found.length) return { known: false, infer: null, date: null };
  // The statement date is printed first. Later dates count only when close to it
  // (period end, due date), so an advert's "until June 2027" cannot set the year.
  const near = found.filter((d) => Math.abs(daysBetween(found[0], d)) <= 45).sort();
  const [y, m] = near.at(-1).split('-').map(Number);
  return { known: true, date: found[0], infer: (mon) => (mon > m ? y - 1 : y) };
}

/**
 * `reconcile` compares the rows with the statement's own opening and closing
 * balance. When it is ok, no row is missing and no amount or sign is wrong.
 * @returns {{rows: object[], skipped: number, yearKnown: boolean, reconcile: ?{ok: boolean, difference: number}, accounts: object[]}}
 */
export function extractTransactions(pages, account, { fallbackYear } = {}) {
  const lines = pages.flat();
  const year = yearInference(lines);
  const infer = year.infer ?? (fallbackYear ? () => fallbackYear : undefined);
  const heads = lines.map((l) => l.match(LINE_DATE)?.[1]).filter(Boolean);
  const order = detectDateOrder(heads);
  const rows = [];
  let balance = null;
  let skipped = 0;
  const openings = [];
  const closings = [];
  let subtotal = false; // the last closing figure was only a sub-total
  let inTable = false; // between an opening and a closing balance
  let open = null; // last row, while it may still gain description lines

  const printedDue = account === 'card' && year.date ? paymentDueDate(lines, year.date) : null;
  const due = account === 'card' && year.date ? printedDue ?? addDays(year.date, 20) : null;
  const bank = detectBank(lines.filter((l) => !LINE_DATE.test(l)));
  const accounts = new Map();
  let current; // id of the card whose section we are in

  for (const page of pages) {
    open = null;
    for (const line of page) {
      const number = LINE_DATE.test(line) ? null : readNumber(line, account);
      if (number) {
        current = accountId(account, bank, number.last4);
        // The first mention with a product name gives the label.
        if (!accounts.has(current) || (number.product && !accounts.get(current).product)) {
          accounts.set(current, { ...makeAccount(account, bank, number.last4, number.product), product: number.product });
        }
      }
      const amounts = [...line.matchAll(AMOUNT)];
      if (NOT_A_ROW.test(line)) {
        const last = amounts.at(-1);
        const atEnd = last && !line.slice(last.index + last[0].length).trim();
        // A card balance is money owed, so an unmarked figure is positive debt.
        const value = last && signed(parseAmount(last[0]), account === 'card' ? 'DR' : 'CR');
        if (OPENING.test(line) && atEnd) { balance = value; openings.push(value); inTable = true; subtotal = false; }
        else if (CLOSING.test(line) && atEnd && inTable) { closings.push(value); inTable = false; subtotal = false; }
        else if (CLOSING.test(line) && atEnd && subtotal) { closings[closings.length - 1] = value; subtotal = false; }
        else if (account === 'card' && SUBTOTAL.test(line) && atEnd && inTable) { closings.push(value); inTable = false; subtotal = true; }
        else if (amounts.length) skipped++;
        open = null;
        continue;
      }
      const m = line.match(LINE_DATE);
      if (!m && account === 'card' && inTable && amounts.length && PENALTY.test(line)) {
        // Charges are printed under the table without a date of their own.
        const tail = trailingAmounts(line, amounts);
        const a = parseAmount(tail.at(-1)[0]);
        if (a?.cents) {
          rows.push({ date: year.date, description: line.slice(0, tail[0].index).trim(), account, balance: null,
            cents: a.marker === 'CR' ? Math.abs(a.cents) : -Math.abs(a.cents), flags: [year.date ? 'statement-date' : 'bad-date'], ...(current ? { accountId: current } : {}) });
        }
        open = null;
        continue;
      }
      if (!m || !amounts.length) {
        // Card rows fit on one line. What follows is adverts or FX details.
        if (account !== 'card' && !m && !amounts.length && open && open.extra < 2 && line.length < 60 && !/page|muka|statement|account/i.test(line)) {
          open.row.description = `${open.row.description} ${line}`.trim();
          open.extra++;
        } else if (amounts.length) { skipped++; open = null; } else open = null;
        continue;
      }
      let date = parseDate(m[1], { order: order.order, inferYear: infer });
      const flags = [];
      if (!date) flags.push('bad-date');
      else if (order.ambiguous && !new RegExp(MON, 'i').test(m[1])) flags.push('ambiguous-date');
      if (date && !year.known && !/\d{4}|[/-]\d{2}$/.test(m[1].replace(/^\d{1,2}[/-]\d{1,2}$/, ''))) flags.push('guessed-year');

      // Cut the description at the first of the trailing amounts.
      const tail = trailingAmounts(line, amounts);
      const offset = line.length - m[2].length;
      let description = line.slice(offset, tail[0].index);
      const second = description.match(LINE_DATE); // transaction date next to posting date
      if (second) {
        description = second[2];
        // Banks differ on which date comes first. The purchase is the earlier one.
        const other = parseDate(second[1], { order: order.order, inferYear: infer });
        if (date && other && other < date && daysBetween(other, date) <= 60) date = other;
      }
      else if (new RegExp(`^${DATE}\\s*$`, 'i').test(description)) description = '';
      // "25 NOV 26 SHOP": a spaced two-digit year is only a year if it is this year.
      // Otherwise "25 NOV 99 SPEEDMART" would land in 2099.
      if (date && description.startsWith(`${date.slice(2, 4)} `)) description = description.slice(3);
      description = description.replace(/\s+/g, ' ').replace(/\s*(RM|MYR)$/i, '').trim();

      let cents = null;
      let newBalance = null;
      const first = parseAmount(tail[0][0]);
      if (account !== 'card' && tail.length >= 2) {
        newBalance = signed(parseAmount(tail.at(-1)[0]), 'CR');
        // The statement's own arithmetic gives the sign with certainty.
        const delta = balance == null ? null : newBalance - balance;
        const mag = tail.slice(0, -1).map((a) => Math.abs(parseAmount(a[0])?.cents ?? 0)).find((v) => v && v === Math.abs(delta));
        if (mag) cents = delta;
      }
      if (cents == null && first?.cents) {
        // Foreign-currency card rows print the original amount first.
        const a = account === 'card' ? parseAmount(tail.at(-1)[0]) : first;
        const raw = (account === 'card' ? tail.at(-1) : tail[0])[0];
        const mag = Math.abs(a.cents);
        if (a.marker) cents = a.marker === 'CR' ? mag : -mag;
        else if (/[+]/.test(raw)) cents = account === 'card' ? -mag : mag;
        else if (a.cents < 0) cents = account === 'card' ? mag : -mag;
        else { cents = -mag; if (account !== 'card') flags.push('guessed-sign'); }
      }
      if (!cents) flags.push('bad-amount');
      if (!description) flags.push('no-description');
      if (newBalance != null) balance = newBalance;
      const row = { date, description, cents: cents || null, account, flags, balance: newBalance, ...(current ? { accountId: current } : {}) };
      rows.push(row);
      open = { row, extra: 0 };
    }
  }
  for (const r of rows) if (r.description) r.flags = r.flags.filter((f) => f !== 'no-description');
  if (due) for (const r of rows) r.payMonth = due.slice(0, 7);
  return { rows, skipped, due, dueEstimated: !!due && !printedDue, yearKnown: year.known, reconcile: reconcile(rows, openings, closings, account),
    accounts: [...accounts.values()].filter((a) => rows.some((r) => r.accountId === a.id)).map(({ product, ...a }) => (due ? { ...a, cycle: cycleOf(year.date, due) } : a)) };
}

function reconcile(rows, openings, closings, account) {
  if (!openings.length || !closings.length) return null;
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const moved = sum(rows.map((r) => r.cents ?? 0));
  // One card statement can hold several cards, each with its own balances.
  // Bank statements instead repeat a brought-forward balance on every page.
  const difference = account === 'card'
    ? sum(closings) - (sum(openings) - moved)
    : closings.at(-1) - (openings[0] + moved);
  if (account === 'card' && openings.length !== closings.length) return null;
  return { ok: difference === 0, difference };
}

function signed(a, positiveMarker) {
  if (!a) return null;
  return a.marker && a.marker !== positiveMarker ? -Math.abs(a.cents) : a.cents;
}

/** Amounts with nothing but spaces between them, at the end of the line. */
function trailingAmounts(line, amounts) {
  const out = [amounts.at(-1)];
  for (let i = amounts.length - 2; i >= 0; i--) {
    const end = amounts[i].index + amounts[i][0].length;
    if (line.slice(end, out[0].index).trim()) break;
    out.unshift(amounts[i]);
  }
  return out;
}

/** Payslip summary. Fields that are not found stay null for the user to fill. */
export function extractPayslip(lines) {
  const pick = (...patterns) => {
    for (const re of patterns) {
      for (const [i, line] of lines.entries()) {
        const at = line.search(re);
        if (at < 0) continue;
        const here = line.slice(at).match(AMOUNT) ?? lines[i + 1]?.match(/^\W*[\d,]+\.\d{2}\W*$/);
        const a = here && parseAmount(here[0]);
        if (a) return Math.abs(a.cents);
      }
    }
    return null;
  };
  let gross = pick(/gross (pay|salary|income|earnings)/i, /total (earnings|income|gross)/i, /gaji kasar|jumlah pendapatan/i);
  let deductions = pick(/total deductions?/i, /jumlah potongan/i, /\bdeductions\b/i);
  let net = pick(/net (pay|salary|income|amount)/i, /take[- ]home/i, /gaji bersih/i);
  if (net == null && gross != null && deductions != null) net = gross - deductions;
  if (deductions == null && gross != null && net != null) deductions = gross - net;
  if (gross == null && deductions != null && net != null) gross = net + deductions;
  let date = null;
  const dotted = lines.map((l) => l.match(/\bdate\b[^\d]{0,12}(\d{1,2}\.\d{1,2}\.\d{4})\b/i)?.[1]).find(Boolean);
  if (dotted) date = parseDate(dotted);
  if (!date) {
    // "Month : December 2026" means the pay for that month, so use its last day.
    const m = lines.map((l) => l.match(new RegExp(`(?:month|period|bulan)\\W{0,5}(${MON})\\W{1,3}(20\\d{2})\\b`, 'i'))).find(Boolean);
    if (m) for (let d = 31; d > 27 && !date; d--) date = parseDate(`${d} ${m[1]} ${m[2]}`);
  }
  if (!date) for (const re of [/pay(ment)? date|tarikh/i, /period|month|bulan/i, /./]) {
    for (const l of lines.filter((x) => re.test(x))) {
      const m = [...l.matchAll(FULL_DATE)].at(-1);
      if (m) date = parseDate(m[1]);
      if (date) break;
    }
    if (date) break;
  }
  const balanced = gross != null && net != null && deductions != null && gross - deductions === net;
  // "Employee EPF  this month  ...  year to date": shows how typical this pay is.
  let ytd = null;
  const table = lines.findIndex((l) => /year to date|\bytd\b/i.test(l));
  if (table >= 0) {
    // Only below that heading, and only amounts after the label: the earnings
    // table can print another item's amount on the same line as EPF.
    for (const l of lines.slice(table + 1)) {
      const m = l.match(/(?:employee|pekerja).{0,12}(?:epf|kwsp)(.*)$/i);
      const x = (m?.[1].match(AMOUNT) ?? []).map((v) => parseAmount(v)?.cents);
      if (x.length >= 2 && x[0] > 0 && x.at(-1) >= x[0]) { ytd = { now: x[0], total: x.at(-1) }; break; }
    }
  }
  return { date, gross, deductions, net, balanced, ...(ytd ? { ytd } : {}) };
}
