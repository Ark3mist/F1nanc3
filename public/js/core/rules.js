// Deterministic keyword -> category engine.

export const INCOME = 'Income (Payslip)';
export const DEBT = 'Debt & Financing';
export const RECURRING = 'Recurring / Subscriptions';
export const TRANSFERS = 'Transfers';
export const UNCATEGORIZED = 'Uncategorized';
export const SEVEN_ELEVEN = '7-Eleven';
export const FAMILY = 'Family Support';
export const CATEGORIES = [INCOME, 'Groceries', DEBT, RECURRING, 'Dining & Food', SEVEN_ELEVEN,
  'Transport & Fuel', 'Shopping', 'Healthcare', FAMILY, TRANSFERS, UNCATEGORIZED];
/** Neither income nor spending. */
export const NON_SPEND = new Set([INCOME, TRANSFERS]);

// dir limits a rule to money 'in' or 'out'; account limits it to one source.
const B = (category, dir, words, account) => words.split('|').map((pattern) => ({ pattern, category, dir, account }));

export const BUILTIN_RULES = [
  // Card settlement is a transfer. Counting it as spending would double every
  // card purchase that is imported from the card statement.
  ...B(TRANSFERS, 'in', 'PAYMENT RECEIVED|PAYMENT THANK YOU|THANK YOU|PAYMENT|AUTOPAY|GIRO PAYMENT|IBG|DUITNOW', 'card'),
  ...B(TRANSFERS, 'out', 'CREDIT CARD PAYMENT|CARD PAYMENT|CC PAYMENT|PAYMENT TO CREDIT CARD|CARD REPAYMENT|PAY CARD|VISA PAYMENT|MASTERCARD PAYMENT', 'bank'),
  ...B(TRANSFERS, 'any', 'OWN ACCOUNT|TRANSFER TO SAVINGS|TRANSFER FROM SAVINGS|ASNB|FD PLACEMENT'),
  // The payment rail, not the payee: only used when nothing else matches.
  ...B(TRANSFERS, 'any', 'FUND TRANSFER|INTERBANK TRANSFER|DUITNOW TRANSFER|INSTANT TRANSFER|TRANSFER').map((r) => ({ ...r, tier: 2 })),
  ...B(TRANSFERS, 'out', 'ATM WITHDRAWAL|CASH WITHDRAWAL|TNG RELOAD|EWALLET RELOAD|TNG EWALLET'),
  ...B(INCOME, 'in', 'SALARY|PAYROLL|GAJI|WAGES|BONUS|DIVIDEND|INTEREST CREDIT|INTEREST EARNED|INTEREST PAID|CREDIT INTEREST|PROFIT CREDITED', 'bank'),
  ...B(DEBT, 'out', 'FINANCE CHARGE|FINANCE CHARGES|INTEREST CHARGE|INTEREST CHARGES|INTEREST CHARGED|RETAIL INTEREST|LATE CHARGE|LATE CHARGES|LATE FEE|LATE PAYMENT|OVERLIMIT FEE|CASH ADVANCE|MINIMUM PAYMENT|MIN PAYMENT|LOAN|LOANS|FINANCING|HIRE PURCHASE|MORTGAGE|INSTALMENT|INSTALLMENT|INSTALMENTS|INSTALLMENTS|INSTAL|EPP|EZYPAY|EZYPAY PLUS|EZBELI|EASI-PAYMENT|EASI PAYMENT|FLEXIPAY|EASY PAYMENT PLAN|BALANCE TRANSFER|ATOME|SPAYLATER|PAYLATER|GRAB PAYLATER|KLARNA|AFTERPAY|AFFIRM|PTPTN|AEON CREDIT'),
  ...B(RECURRING, 'any', 'NETFLIX|SPOTIFY|DISNEY PLUS|DISNEYPLUS|YOUTUBE PREMIUM|YOUTUBEPREMIUM|GOOGLE YOUTUBE|ANTHROPIC|GOOGLE ONE|ICLOUD|APPLE.COM/BILL|AMAZON PRIME|HBO|VIU|ASTRO|ADOBE|MICROSOFT 365|DROPBOX|CHATGPT|OPENAI|CLAUDE.AI|TNB|TENAGA|TENAGA NASIONAL|AIR SELANGOR|SYABAS|INDAH WATER|IWK|UNIFI|TELEKOM|TELEKOM MALAYSIA|TIME DOTCOM|TIME FIBRE|MAXIS|CELCOM|CELCOMDIGI|DIGI|U MOBILE|YES 4G|HOTLINK|PRUDENTIAL|AIA|GREAT EASTERN|ALLIANZ|ZURICH|ETIQA|TAKAFUL|INSURANCE|COWAY|CUCKOO|MEMBERSHIP|SUBSCRIPTION|FITNESS FIRST|CELEBRITY FITNESS|ANYTIME FITNESS|GYM'),
  ...B(SEVEN_ELEVEN, 'any', '7-ELEVEN|7 ELEVEN|7ELEVEN|SEVEN ELEVEN|SEVEN-ELEVEN'),
  ...B('Groceries', 'any', 'JAYA GROCER|VILLAGE GROCER|AEON BIG|AEON|LOTUS|LOTUSS|LOTUS\'S|TESCO|GIANT|MYDIN|NSK|ECONSAVE|99 SPEEDMART|SPEEDMART|COLD STORAGE|BEN\'S INDEPENDENT|HERO MARKET|THE FOOD PURVEYOR|KK MART|FAMILYMART|FAMILYMART-PLUS|FAMILY MART|SUPERMARKET|GROCER|GROCERY|HAPPYFRESH|PASAR|PASARAYA'),
  ...B('Dining & Food', 'any', 'GRABFOOD|GRAB FOOD|FOODPANDA|SHOPEEFOOD|MCDONALD|MCDONALDS|MCDONALD\'S|KFC|PIZZA|BURGER|SUBWAY|STARBUCKS|ZUS COFFEE|COFFEE|COFFEE BEAN|KOPITIAM|CAFE|RESTAURANT|RESTORAN|BAKERY|NANDO\'S|NANDOS|SUSHI|SECRET RECIPE|OLDTOWN|TEALIVE|MAMAK|BISTRO|DINING|KITCHEN|CBTL|ROTIBOY|AYAM|BISTR|NASI|TEXAS CHICKEN'),
  ...B('Transport & Fuel', 'any', 'GRAB|GRABCAR|PETRONAS|SHELL|PETRON|CALTEX|BHPETROL|BHP|SETEL|TOUCH N GO|TOUCH \'N GO|TNG|RAPIDKL|RAPID KL|LRT|MRT|KTM|KLIA EKSPRES|PLUS TOLL|TOLL|PARKING|PARKIR|JPJ|UBER|TAXI|FUEL|PETROL|TYRE|TYRES'),
  ...B('Shopping', 'any', 'SHOPEE|LAZADA|ALIEXPRESS|ZALORA|AMAZON|TAOBAO|SHEIN|TEMU|IKEA|UNIQLO|H&M|ZARA|DECATHLON|MR DIY|MR D.I.Y|HARVEY NORMAN|SENHENG|COURTS|POPULAR BOOK|PADINI|MUJI|DAISO|APPLE STORE|SEPHORA|ECOSHOP|ECO-SHOP|NINSO|LC WAIKIKI|SPORTS DIRECT|SITI KHADIJAH|PLAYSTATION'),
  ...B('Healthcare', 'any', 'GUARDIAN|WATSONS|CARING PHARMACY|BIG PHARMACY|PHARMACY|FARMASI|CLINIC|KLINIK|HOSPITAL|DENTAL|PERGIGIAN|MEDICAL|OPTICAL|SUNWAY MEDICAL|GLENEAGLES|PANTAI|KPJ'),
];

const clean = (s) => String(s ?? '').normalize('NFKC').toUpperCase().replace(/[’`]/g, "'").replace(/[*_]/g, ' ').replace(/\s+/g, ' ').trim();
const isWordChar = (c) => c !== undefined && /[\p{L}\p{N}]/u.test(c);

/** Built-ins match whole words, so "TNB" or "AIA" never fires inside another word. */
function containsWord(hay, needle) {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    if (!isWordChar(hay[i - 1]) && !isWordChar(hay[i + needle.length])) return true;
  }
  return false;
}

const compiledBuiltins = BUILTIN_RULES
  // Debt words outrank merchants: "HARVEY NORMAN INSTALMENT" is debt, not shopping.
  .map((r) => ({ ...r, needle: clean(r.pattern), tier: r.tier ?? (r.category === DEBT ? 0 : 1) }))
  // Then the longest keyword wins, then the account-specific rule.
  .sort((a, b) => a.tier - b.tier || b.needle.length - a.needle.length || !!b.account - !!a.account);

/** User rules are plain "contains" and always beat the built-ins. */
export function compileRules(userRules) {
  return userRules.map((r) => ({ ...r, needle: clean(r.pattern) })).filter((r) => r.needle)
    .sort((a, b) => b.needle.length - a.needle.length);
}

export function categorise(t, userRules = [], compiled = compileRules(userRules)) {
  if (t.payslip) return { category: INCOME, catSource: 'builtin' };
  const hay = clean(t.description);
  const mine = compiled.find((r) => hay.includes(r.needle));
  if (mine) return { category: mine.category, catSource: 'rule' };
  const dir = t.cents > 0 ? 'in' : 'out';
  const hit = compiledBuiltins.find((r) => (r.dir === 'any' || r.dir === dir)
    && (!r.account || r.account === t.account) && containsWord(hay, r.needle));
  return hit ? { category: hit.category, catSource: 'builtin' } : { category: UNCATEGORIZED, catSource: 'none' };
}

/** Re-run rules over history. Categories the user set by hand are kept. */
export function recategorise(transactions, userRules) {
  const compiled = compileRules(userRules);
  let changed = 0;
  const out = transactions.map((t) => {
    if (t.catSource === 'manual') return t;
    const next = categorise(t, userRules, compiled);
    if (next.category === t.category && next.catSource === t.catSource) return t;
    if (next.category !== t.category) changed++;
    return { ...t, ...next };
  });
  return { transactions: out, changed };
}

/** Suggested keyword for "add rule": the merchant without its reference numbers. */
export function suggestPattern(description) {
  const words = clean(description).split(' ');
  const keep = words.filter((w) => !/\d{3,}/.test(w) && !/^\d+([/-]\d+)*$/.test(w));
  return (keep.length ? keep : words).slice(0, 3).join(' ');
}
