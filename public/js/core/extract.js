// Regex heuristics that turn statement text into staged rows. This is a guess
// by nature, so every row carries flags and nothing is committed unreviewed.
import { parseAmount } from './money.js';
import { parseDate, detectDateOrder } from './dates.js';

const MON = '(?:jan|feb|mar|mac|apr|may|mei|jun|jul|aug|ogos?|sep|sept|oct|okt|nov|dec|dis)[a-z]*';
const DATE = `(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[-/ ]?${MON}(?:[-/ ,]*20\\d{2}|[-/]?\\d{2}(?![\\d.,:/-]))?|\\d{1,2}[/-]\\d{1,2}(?:[/-](?:20\\d{2}|\\d{2}))?)(?![\\d.,/])`;
const LINE_DATE = new RegExp(`^(${DATE})\\s+(.*)$`, 'i');
const FULL_DATE = new RegExp(`\\b(\\d{1,2}[-/ ]${MON}[-/ ,]*20\\d{2}|\\d{1,2}[/-]\\d{1,2}[/-](?:20)?\\d{2}|20\\d{2}-\\d{2}-\\d{2})\\b`, 'gi');
const AMOUNT = /(?<![\d.,/])[-+(]?\s?(?:RM|MYR|\$)?\s?(?:\d{1,3}(?:,\d{3})+|\d*)\.\d{2}(?![\d/%.])\)?(?:\s?(?:CR|DR)\b|[-+](?!\d))?/gi;
const NOT_A_ROW = /(opening|closing|previous|beginning|ending|outstanding|current|new) balance|balance (b\/?f|c\/?f|brought|carried)|baki (awal|akhir)|credit limit|payment due|minimum (payment|amount) due|statement (date|period)|sub-?total|^\W*total|^\W*jumlah/i;
const OPENING = /(opening|previous|beginning) balance|balance (b\/?f|brought)|baki awal/i;

/** A date without a year belongs to the last such month before the statement date. */
function yearInference(lines) {
  let text = lines.filter((l) => /statement|tarikh penyata|period/i.test(l)).join(' ');
  if (!text.match(FULL_DATE)) text = lines.slice(0, 60).join(' ');
  const found = [...text.matchAll(FULL_DATE)].map((m) => parseDate(m[1])).filter(Boolean).sort();
  if (!found.length) return { known: false, infer: null };
  const [y, m] = found.at(-1).split('-').map(Number);
  return { known: true, infer: (mon) => (mon > m ? y - 1 : y) };
}

/** @returns {{rows: object[], skipped: number, yearKnown: boolean}} */
export function extractTransactions(pages, account, { fallbackYear } = {}) {
  const lines = pages.flat();
  const year = yearInference(lines);
  const infer = year.infer ?? (fallbackYear ? () => fallbackYear : undefined);
  const heads = lines.map((l) => l.match(LINE_DATE)?.[1]).filter(Boolean);
  const order = detectDateOrder(heads);
  const rows = [];
  let balance = null;
  let skipped = 0;
  let open = null; // last row, while it may still gain description lines

  for (const page of pages) {
    open = null;
    for (const line of page) {
      const amounts = [...line.matchAll(AMOUNT)];
      if (NOT_A_ROW.test(line)) {
        if (OPENING.test(line) && amounts.length) balance = signed(parseAmount(amounts.at(-1)[0]), 'CR');
        else if (amounts.length) skipped++;
        open = null;
        continue;
      }
      const m = line.match(LINE_DATE);
      if (!m || !amounts.length) {
        if (!m && !amounts.length && open && open.extra < 2 && line.length < 60 && !/page|muka|statement|account/i.test(line)) {
          open.row.description = `${open.row.description} ${line}`.trim();
          open.extra++;
        } else if (amounts.length) { skipped++; open = null; } else open = null;
        continue;
      }
      const date = parseDate(m[1], { order: order.order, inferYear: infer });
      const flags = [];
      if (!date) flags.push('bad-date');
      else if (order.ambiguous && !new RegExp(MON, 'i').test(m[1])) flags.push('ambiguous-date');
      if (date && !year.known && !/\d{4}|[/-]\d{2}$/.test(m[1].replace(/^\d{1,2}[/-]\d{1,2}$/, ''))) flags.push('guessed-year');

      // Cut the description at the first of the trailing amounts.
      const tail = trailingAmounts(line, amounts);
      const offset = line.length - m[2].length;
      let description = line.slice(offset, tail[0].index);
      const second = description.match(LINE_DATE); // transaction date next to posting date
      if (second) description = second[2];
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
      const row = { date, description, cents: cents || null, account, flags, balance: newBalance };
      rows.push(row);
      open = { row, extra: 0 };
    }
  }
  for (const r of rows) if (r.description) r.flags = r.flags.filter((f) => f !== 'no-description');
  return { rows, skipped, yearKnown: year.known };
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
  for (const re of [/pay(ment)? date|tarikh/i, /period|month|bulan/i, /./]) {
    for (const l of lines.filter((x) => re.test(x))) {
      const m = [...l.matchAll(FULL_DATE)].at(-1);
      if (m) date = parseDate(m[1]);
      if (date) break;
    }
    if (date) break;
  }
  const balanced = gross != null && net != null && deductions != null && gross - deductions === net;
  return { date, gross, deductions, net, balanced };
}
