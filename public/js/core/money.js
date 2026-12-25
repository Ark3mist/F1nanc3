// Money is always an integer number of cents. Floats never touch the ledger.
// Sign convention everywhere: positive = money in, negative = money out.

/**
 * Parse a printed amount. Returns { cents, marker } or null.
 * marker is 'CR', 'DR' or null. Handles "1,234.56", "1.234,56", "(12.00)",
 * "12.00-", "RM 12.00", "12.00CR".
 */
export function parseAmount(input) {
  if (input == null) return null;
  let s = String(input).trim().replace(/[\u2212\u2013]/g, '-').replace(/\u00a0/g, ' ');
  if (!s) return null;
  let marker = null;
  const m = s.match(/\s*(CR|DR)\.?$/i);
  if (m) {
    marker = m[1].toUpperCase();
    s = s.slice(0, m.index).trim();
  }
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  // Drop a leading/trailing currency code or symbol, but reject other text.
  s = s.replace(/^([+-]?)\s*(?:[A-Z]{2,3}|[^\d\s.,+()A-Za-z-]{1,3}|R[Mm])\s*/, '$1')
    .replace(/\s*[A-Z]{3}$/, '').replace(/[\s'’]/g, '');
  if (/^[+-]/.test(s)) {
    if (s[0] === '-') negative = !negative;
    s = s.slice(1);
  } else if (/[+-]$/.test(s)) {
    if (s.at(-1) === '-') negative = !negative;
    s = s.slice(0, -1);
  }
  if (!/^[\d.,]*\d[\d.,]*$/.test(s)) return null;

  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let dec = -1;
  if (lastDot >= 0 && lastComma >= 0) dec = Math.max(lastDot, lastComma);
  else {
    const i = Math.max(lastDot, lastComma);
    if (i >= 0) {
      const sep = s[i];
      const single = s.indexOf(sep) === i;
      const tail = s.length - i - 1;
      // "1,234" is thousands; "12,34" is decimal; "1.234" stays decimal.
      if (single && (sep === '.' || tail !== 3)) dec = i;
    }
  }
  const grouped = dec >= 0 ? s.slice(0, dec) : s;
  // Thousands groups must be well formed (2-digit groups allow the Indian style).
  if (/[.,]/.test(grouped) && !/^\d{1,3}(?:([.,])\d{2,3})(?:\1\d{2,3})*$/.test(grouped)) return null;
  const whole = grouped.replace(/[.,]/g, '') || '0';
  const frac = dec >= 0 ? s.slice(dec + 1) : '';
  if (/[.,]/.test(frac)) return null;
  // Round half up on the third decimal without going through a float.
  let cents = Number(whole) * 100 + Number(frac.padEnd(2, '0').slice(0, 2));
  if (frac.length > 2 && frac[2] >= '5') cents += 1;
  if (!Number.isSafeInteger(cents)) return null;
  return { cents: negative && cents ? -cents : cents, marker };
}

export function formatNumber(cents, { decimals = 2 } = {}) {
  return (cents / 100).toLocaleString('en-US', {
    minimumFractionDigits: decimals, maximumFractionDigits: decimals,
  });
}

export function formatMoney(cents, currency = 'MYR', opts) {
  const sign = cents < 0 ? '\u2212' : '';
  return `${sign}${currency} ${formatNumber(Math.abs(cents), opts)}`;
}

export const toInput = (cents) => (cents == null ? '' : (cents / 100).toFixed(2));
