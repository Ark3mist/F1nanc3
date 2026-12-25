// Which card or account a row belongs to. Only the last four digits are ever
// kept: the full number is read, reduced here, and dropped.

const NUMBER = /(?<![\dX])(?:[\dX*]{4}[- ]){2,3}(\d{4})(?![\dX-])|(?<![\dX*])[\dX*]{12}(\d{4})(?![\dX*])/i;
const BANK_NUMBER = /(?:account|akaun|a\/c)[^\d]{0,30}(\d[\d-]{6,18}\d)(?!\d)/i;
const PRODUCT = /\b((?:[A-Z]+ ){0,3}(?:VISA|MASTERCARD|AMERICAN EXPRESS|AMEX|UNIONPAY|JCB)(?: (?:PLATINUM|GOLD|SIGNATURE|INFINITE|WORLD|CLASSIC|TITANIUM))?)\b/i;
const BANKS = [['CIMB', /\bCIMB\b/i], ['Maybank', /\bMAYBANK\b/i], ['UOB', /\bUOB\b|UNITED OVERSEAS BANK/i], ['Public Bank', /\bPUBLIC (?:ISLAMIC )?BANK\b/i],
  ['RHB', /\bRHB\b/i], ['Hong Leong', /\bHONG LEONG\b/i], ['AmBank', /\bAMBANK\b/i], ['HSBC', /\bHSBC\b/i], ['Standard Chartered', /\bSTANDARD CHARTERED\b/i],
  ['OCBC', /\bOCBC\b/i], ['Alliance', /\bALLIANCE BANK\b/i], ['Affin', /\bAFFIN\b/i], ['Bank Islam', /\bBANK ISLAM\b/i], ['Bank Rakyat', /\bBANK RAKYAT\b/i],
  ['BSN', /\bBSN\b/i], ['Citi', /\bCITIBANK\b/i], ['AEON Credit', /\bAEON CREDIT SERVICE\b/i]];

const title = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

/** The issuer is the bank named on the most lines. Pass lines that are not transactions. */
export function detectBank(lines) {
  const hits = BANKS.map(([name, re]) => [name, lines.filter((l) => re.test(l)).length]).sort((a, b) => b[1] - a[1])[0];
  return hits[1] ? hits[0] : null;
}

/** @returns {?{last4: string, product: ?string}} */
export function readNumber(line, kind) {
  const m = line.match(NUMBER);
  if (m) {
    const before = line.slice(0, m.index);
    const after = line.slice(m.index + m[0].length);
    const product = (before.match(PRODUCT) ?? after.match(PRODUCT))?.[1];
    return { last4: m[1] ?? m[2], product: product ? title(product.trim()) : null };
  }
  const b = kind === 'bank' && line.match(BANK_NUMBER);
  return b ? { last4: b[1].replace(/-/g, '').slice(-4), product: null } : null;
}

export const accountId = (kind, bank, last4) => `${kind}-${(bank ?? 'unknown').toLowerCase().replace(/\W+/g, '')}-${last4}`;

export function makeAccount(kind, bank, last4, product) {
  const name = [bank, product ?? (kind === 'card' ? 'Card' : 'Account')].filter(Boolean).join(' ');
  return { id: accountId(kind, bank, last4), kind, last4, label: `${name} •${last4}` };
}

/** Spending on one account: refunds subtract, transfers and income do not count. */
export const spentOn = (rows, nonSpend) => -rows.reduce((a, t) => (nonSpend.has(t.category) ? a : a + t.cents), 0);
