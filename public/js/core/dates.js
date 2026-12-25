// Dates are ISO strings (YYYY-MM-DD). No Date objects cross module boundaries,
// so timezone shifts cannot move a transaction into another month.

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MALAY = { mac: 3, mei: 5, julai: 7, ogos: 8, ogo: 8, okt: 10, dis: 12 };

function monthNumber(word) {
  const w = word.toLowerCase();
  if (MALAY[w]) return MALAY[w];
  const i = MONTHS.indexOf(w.slice(0, 3));
  return i < 0 ? null : i + 1;
}

export function iso(y, m, d) {
  if (y < 100) y += 2000;
  if (y < 1970 || y > 2100 || m < 1 || m > 12 || d < 1) return null;
  if (d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * @param order 'DMY' | 'MDY', for all-numeric dates
 * @param inferYear (month) => year, for dates printed without a year
 */
export function parseDate(input, { order = 'DMY', inferYear } = {}) {
  const s = String(input ?? '').trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[T\s])/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = s.match(/^(\d{1,2})[-/. ]?([A-Za-z]{3,9})\.?(?:[-/., ]*(\d{4}|\d{2}))?(?=$|\s)/);
  if (m) {
    const mon = monthNumber(m[2]);
    if (!mon) return null;
    const y = m[3] ? +m[3] : inferYear?.(mon);
    return y ? iso(y, mon, +m[1]) : null;
  }
  m = s.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})(?=$|\s)/);
  if (m) {
    const mon = monthNumber(m[1]);
    return mon ? iso(+m[3], mon, +m[2]) : null;
  }
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?(?=$|\s)/);
  if (m) {
    const [d, mon] = order === 'MDY' ? [+m[2], +m[1]] : [+m[1], +m[2]];
    const y = m[3] ? +m[3] : inferYear?.(mon);
    return y ? iso(y, mon, d) : null;
  }
  return null;
}

/** Look at a whole column: one value above 12 settles DMY vs MDY for all rows. */
export function detectDateOrder(values) {
  let dmy = 0;
  let mdy = 0;
  let numeric = 0;
  for (const v of values) {
    const m = String(v ?? '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    numeric++;
    if (+m[1] > 12) dmy++;
    if (+m[2] > 12) mdy++;
  }
  return { order: mdy > dmy ? 'MDY' : 'DMY', ambiguous: numeric > 0 && !!dmy === !!mdy };
}

export const monthOf = (d) => d.slice(0, 7);

export function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export function monthLabel(ym, long = false) {
  const [y, m] = ym.split('-').map(Number);
  const name = new Date(Date.UTC(y, m - 1, 1)).toLocaleString('en', { month: long ? 'long' : 'short', timeZone: 'UTC' });
  return long ? `${name} ${y}` : `${name} ${String(y).slice(2)}`;
}

export function today() {
  const d = new Date();
  return iso(d.getFullYear(), d.getMonth() + 1, d.getDate());
}
