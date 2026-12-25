import { parseAmount } from './money.js';
import { parseDate, detectDateOrder } from './dates.js';

/** Decode bank exports: BOM-aware, UTF-8 first, Windows-1252 as fallback. */
export function decodeText(buffer) {
  const b = new Uint8Array(buffer);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

function parseWith(text, delim) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let started = false; // cell already has content, so a quote is literal
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (c === '"' && !started) { quoted = true; started = true; }
    else if (c === delim) { row.push(cell); cell = ''; started = false; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = ''; started = false;
    } else { cell += c; if (c !== ' ') started = true; }
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

/** RFC 4180 parse. The delimiter giving the most consistent width wins. */
export function parseCsv(text) {
  const src = text.replace(/^\ufeff/, '');
  let best = null;
  for (const d of [',', ';', '\t', '|']) {
    const rows = parseWith(src, d);
    const widths = new Map();
    for (const r of rows) if (r.length > 1) widths.set(r.length, (widths.get(r.length) ?? 0) + 1);
    const score = Math.max(0, ...[...widths].map(([w, n]) => n * Math.min(w, 6)));
    if (!best || score > best.score) best = { rows, score, delimiter: d };
  }
  return best;
}

const PATTERNS = {
  date: /\b(date|tarikh)\b/i,
  description: /desc|details|particular|merchant|narrat|payee|transaction$|keterangan|butiran/i,
  debit: /debit|withdraw|money out|paid out|keluar/i,
  credit: /credit|deposit|money in|paid in|masuk/i,
  amount: /amount|amaun|jumlah|value/i,
  balance: /balance|baki/i,
};

/** Banks put account info above the table. Find the real header row. */
export function detectHeaderRow(rows) {
  let best = { index: 0, score: 0 };
  rows.slice(0, 40).forEach((r, index) => {
    const score = Object.values(PATTERNS).filter((p) => r.some((c) => c.length < 40 && p.test(c))).length;
    if (score > best.score && r.filter(Boolean).length >= 3) best = { index, score };
  });
  return best.index;
}

export function guessMapping(header, accountType = 'bank') {
  const find = (key, not) => header.findIndex((h) => PATTERNS[key].test(h) && !not?.test(h));
  const m = {
    date: find('date'),
    description: find('description', /date/i),
    debit: find('debit', /credit|card/i),
    credit: find('credit', /debit|card|limit/i),
    amount: find('amount', /debit|credit|withdraw|deposit|balance/i),
    balance: find('balance'),
    dateOrder: 'auto',
    // Card CSVs usually print purchases as positive numbers.
    positiveIs: accountType === 'card' ? 'out' : 'in',
  };
  if (m.debit >= 0 && m.credit >= 0) m.amount = -1;
  else if (m.amount >= 0) { m.debit = -1; m.credit = -1; }
  return m;
}

/** Same header text = same bank export = same preset. */
export const headerSignature = (header, accountType) =>
  `${accountType}|${header.map((h) => h.toLowerCase().replace(/\s+/g, ' ')).join('|')}`;

/**
 * Turn CSV rows into staged rows. Nothing is dropped silently: an unparseable
 * row comes back flagged and excluded so the user can fix or delete it.
 */
export function applyMapping(rows, map, account) {
  const at = (r, i) => (i >= 0 ? r[i] ?? '' : '');
  const detected = detectDateOrder(rows.map((r) => at(r, map.date)));
  const order = map.dateOrder === 'auto' || !map.dateOrder ? detected.order : map.dateOrder;
  const dateUnsure = detected.ambiguous && (map.dateOrder ?? 'auto') === 'auto';
  return rows.map((r) => {
    const flags = [];
    const date = parseDate(at(r, map.date), { order });
    if (!date) flags.push('bad-date');
    else if (dateUnsure) flags.push('ambiguous-date');

    let cents = null;
    if (map.debit >= 0 || map.credit >= 0) {
      const d = parseAmount(at(r, map.debit));
      const c = parseAmount(at(r, map.credit));
      if (d || c) cents = Math.abs(c?.cents ?? 0) - Math.abs(d?.cents ?? 0);
    } else {
      const a = parseAmount(at(r, map.amount));
      if (a?.marker) cents = a.marker === 'CR' ? Math.abs(a.cents) : -Math.abs(a.cents);
      else if (a) cents = map.positiveIs === 'out' ? -a.cents : a.cents;
    }
    if (!cents) { cents = null; flags.push('bad-amount'); }

    const description = at(r, map.description).replace(/\s+/g, ' ');
    if (!description) flags.push('no-description');
    return { date, description, cents: cents || null, account, flags, balance: parseAmount(at(r, map.balance))?.cents ?? null };
  });
}

/**
 * Arithmetic check on the bank's own running balance. It proves the column
 * mapping and the sign convention, which no regex can.
 */
export function checkBalances(rows) {
  const b = rows.filter((r) => r.balance != null && r.cents != null);
  if (b.length < 3) return null;
  const count = (sign, desc) => {
    let n = 0;
    for (let i = 1; i < b.length; i++) {
      const [prev, cur] = desc ? [b[i], b[i - 1]] : [b[i - 1], b[i]];
      if (prev.balance + sign * cur.cents === cur.balance) n++;
    }
    return n;
  };
  const total = b.length - 1;
  const ok = Math.max(count(1, false), count(1, true));
  const inverted = Math.max(count(-1, false), count(-1, true));
  return { total, ok, inverted: inverted > ok };
}
