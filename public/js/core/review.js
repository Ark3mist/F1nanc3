// The financial review: a fixed set of tests an accountant would run on one
// month, an opinion that says how far the figures can be trusted, and advice
// ranked by urgency, then by money. Rules only. Same ledger, same answer.
import { budgetMonth } from './budget.js';
import { DEBT, FAMILY, NON_SPEND, RECURRING, UNCATEGORIZED } from './rules.js';

const WALLET = /\b(TNG|TOUCH ?'?N ?GO|E-?WALLET|TOP-?UP|SHOPEEPAY|GRABPAY|BOOST|BIGPAY)\b/i;
const FIXED = new Set([DEBT, RECURRING, FAMILY]);

/**
 * Pay this month against the year so far, from the EPF line of a payslip.
 * EPF is a fixed percentage, so the ratio of contributions is the ratio of pay.
 */
export function payAgainstYear(payslip, date) {
  const { now, total } = payslip?.ytd ?? {};
  const n = Number(date?.slice(5, 7));
  const ratio = now > 0 && total >= now && n > 1 ? now / (total / n) : null;
  // Outside this range the figures were misread, or the year was not a full one.
  return ratio > 0.2 && ratio < 4 ? ratio : null;
}

/** A top-up of 101.00 or 75.75 is a round amount plus 1%. */
export const topUpFee = (t) => {
  const paid = -t.cents;
  return paid > 0 && WALLET.test(t.description) && paid % 101 === 0 && ((paid / 101) * 100) % 500 === 0 ? paid / 101 : 0;
};

/**
 * @param a result of analyse()  @param rows its transactions  @param $ money formatter
 * @returns {{opinion, verdict, statement, tests, advice, largest, reasons, payRatio}}
 */
export function review({ a, rows, month, commitments = [], $ }) {
  const s = a.summary;
  const mine = rows.filter((t) => budgetMonth(t) === month && !a.matched.has(t.id));
  const spend = mine.filter((t) => !NON_SPEND.has(t.category));
  const unexplained = Math.max(0, s.byCategory[UNCATEGORIZED] ?? 0);
  const fixed = Object.entries(s.byCategory).reduce((x, [k, v]) => (FIXED.has(k) ? x + v : x), 0);
  const variable = s.expense - fixed - (s.byCategory[UNCATEGORIZED] ?? 0);
  const share = (x, of) => (of > 0 ? x / of : 0);
  const pct = (x) => `${Math.round(x * 100)}%`;

  const wallets = spend.filter((t) => t.cents < 0 && t.category !== UNCATEGORIZED && WALLET.test(t.description));
  const walletSum = wallets.reduce((x, t) => x - t.cents, 0);
  const fees = spend.reduce((x, t) => x + topUpFee(t), 0);
  const penalties = a.penalties.reduce((x, t) => x - t.cents, 0);
  const slips = rows.filter((t) => t.payslip);
  const slip = slips.find((t) => budgetMonth(t) === month);
  const payRatio = payAgainstYear(slip?.payslip, slip?.date);
  const dataMonths = new Set(rows.filter((t) => t.account !== 'commitment').map(budgetMonth).filter((m) => m <= month)).size;

  /* ---- how far can the figures be trusted? ---- */
  const reasons = [];
  if (!commitments.length) reasons.push('No commitments are listed. Loans, rent and family support paid from the bank may be missing.');
  if (!mine.some((t) => t.account === 'bank')) reasons.push('No bank statement covers this month, so bank and cash spending is not seen.');
  if (s.cardPayments && !s.hasCard) reasons.push(`${$(s.cardPayments)} was paid to a card whose statement is not imported.`);
  if (share(unexplained, s.expense) > 0.05) reasons.push(`${$(unexplained)} (${pct(share(unexplained, s.expense))} of spending) has no category.`);
  if (share(walletSum, s.expense) > 0.05) reasons.push(`${$(walletSum)} went into e-wallets. What it bought is not recorded.`);
  if (s.transfersOut) reasons.push(`${$(s.transfersOut)} left as transfers or cash and is not counted as spending.`);
  if (dataMonths < 3) reasons.push(`Only ${dataMonths} month${dataMonths === 1 ? '' : 's'} of data. A trend needs at least three.`);
  const opinion = !s.income ? 'none' : reasons.length ? 'qualified' : 'clean';

  /* ---- tests ---- */
  const tests = [];
  const test = (id, name, value, target, status, note) => tests.push({ id, name, value, target, status, note });
  const grade = (x, pass, watch) => (x <= pass ? 'pass' : x <= watch ? 'watch' : 'fail');
  const lowest = slips.length >= 3 ? Math.min(...slips.slice(-12).map((t) => t.cents)) : null;
  const stressed = lowest ?? Math.round(s.income * 0.7);
  if (s.income) {
    const rate = s.savingsRate;
    test('surplus', 'Surplus', pct(rate), '20% or more', rate >= 0.2 ? 'pass' : rate >= 0.1 ? 'watch' : 'fail', 'Share of net income left after all spending.');
    test('debt', 'Debt service', pct(s.debtRatio), '36% or less', grade(s.debtRatio, 0.36, 0.5), 'Loan and instalment payments against net income.');
    test('fixed', 'Fixed costs', pct(fixed / s.income), '50% or less', grade(fixed / s.income, 0.5, 0.65), 'Debt, subscriptions, bills and family support. Hard to cut quickly.');
    const left = stressed - s.expense;
    test('stress', lowest == null ? 'Income falls 30%' : 'Lowest recent payslip', left >= 0 ? `${$(left)} left` : `${$(-left)} short`, 'No shortfall', left >= 0 ? 'pass' : 'fail', `At ${$(stressed)} of income with spending unchanged.`);
  }
  test('penalty', 'Interest and late fees', $(penalties), 'Zero', penalties ? 'fail' : 'pass', 'Money that buys nothing.');
  test('trace', 'Unexplained spending', pct(share(unexplained, s.expense)), '5% or less', grade(share(unexplained, s.expense), 0.05, 0.15), 'Spending with no category.');

  /* ---- verdict ---- */
  const bad = (id) => tests.find((t) => t.id === id)?.status;
  let verdict;
  if (!s.income) verdict = { level: 'none', title: 'No opinion possible', text: 'There is no income for this month. Import a payslip or a bank statement first.' };
  else if (s.net < 0) verdict = { level: 'bad', title: 'Living beyond this month’s income', text: `Spending exceeds income by ${$(-s.net)}. This is paid from savings or carried as debt.` };
  else if (bad('debt') === 'fail' || penalties) verdict = { level: 'bad', title: 'Solvent, but debt is costing you', text: `There is a surplus of ${$(s.net)}, but debt or penalties need attention first.` };
  else if (bad('surplus') !== 'pass' || bad('stress') === 'fail') verdict = { level: 'warn', title: 'In surplus, with a thin margin', text: `${$(s.net)} is left over, but a lower pay month could remove it.` };
  else verdict = { level: 'good', title: 'In surplus, with room to spare', text: `${$(s.net)} is left after spending, and the month survives a much lower income.` };
  if (verdict.level === 'good' && (!commitments.length || bad('trace') === 'fail')) {
    Object.assign(verdict, { level: 'warn', title: 'In surplus on paper, not yet proven' });
  }
  if (opinion === 'qualified') verdict.text += ' Treat the surplus as an upper limit until the gaps below are closed.';

  /* ---- advice: urgency first, then yearly value ---- */
  const advice = [];
  // One month says nothing reliable about a year: annual bills would be counted twelve times.
  const say = (rank, title, why, act, yearly = 0) => advice.push({ rank, title, why, act, yearly: dataMonths >= 3 ? yearly : 0, size: yearly });
  const largest = spend.filter((t) => t.cents < 0 && t.category !== DEBT && !t.commitment).sort((x, y) => x.cents - y.cents).slice(0, 5)
    .map((t) => ({ id: t.id, date: t.date, description: t.description, cents: -t.cents, share: share(-t.cents, s.expense), category: t.category }));

  if (s.income && s.net < 0) say(0, 'Close the shortfall before anything else', `You need ${$(-s.net)} more than you earned.`, 'Pause discretionary spending and new instalments until a month ends in surplus.');
  if (penalties) say(0, 'Stop paying interest and late fees', `${$(penalties)} was charged this month.`, 'Set up automatic payment of the full card balance.');
  if (s.debtRatio > 0.36) say(0, 'Take on no new debt', `Debt already takes ${pct(s.debtRatio)} of net income.`, 'Put any surplus on the debt with the highest interest rate first.');
  if (!commitments.length) say(1, 'List your fixed commitments', 'Without loans and family support, the surplus is overstated.', 'Add them under Commitments, then read this review again.');
  if (share(unexplained, s.expense) > 0.05) {
    const top = largest.find((t) => t.category === UNCATEGORIZED);
    say(1, 'Explain the uncategorised spending', `${$(unexplained)} cannot be judged.${top ? ` The largest item is ${top.description}, ${$(top.cents)}.` : ''}`, 'Categorise the largest items first. If you do not recognise one, call the bank.');
  }
  if (s.net > 0) {
    const half = Math.floor(s.net / 2 / 5000) * 5000;
    if (half) say(2, `Move ${$(half)} to savings on payday`, 'Money left in a spending account tends to be spent.', `That is half of this month’s surplus. ${opinion === 'qualified' ? 'Start here and raise it once the gaps are closed.' : 'Raise it if the next months hold.'}`, half * 12);
  }
  if (payRatio != null && payRatio < 0.9) say(2, 'Make this month your spending ceiling', `Pay was ${pct(1 - payRatio)} below your average for the year, judged by EPF.`, 'If you can live on this month, save the difference in every better month.');
  if (payRatio != null && payRatio > 1.1) say(2, 'Do not budget from this month', `Pay was ${pct(payRatio - 1)} above your average for the year, judged by EPF.`, 'Plan spending on the average and save the excess.');
  if (bad('stress') === 'fail' && s.net >= 0) say(2, 'Build a buffer before new commitments', `At ${$(stressed)} of income this month would not balance.`, `Aim for three months of spending, ${$(s.expense * 3)}, in an account you can reach.`);
  for (const c of a.cuts.items.slice(0, 2)) if (c.category === RECURRING) say(3, 'Cancel what you do not use', `Bills and subscriptions came to ${$(c.monthly)} a month.`, 'List each one, keep those used this month, and check whether any is billed twice.', c.cut15.annual);
  else say(3, `Trim ${c.category} by 15%`, `It averages ${$(c.monthly)} a month.`, `Worth ${$(c.cut15.monthly)} a month.`, c.cut15.annual);
  if (walletSum && share(walletSum, s.expense) > 0.05) say(3, 'Make e-wallet spending visible', `${$(walletSum)} went in across ${wallets.length} top-ups.`, 'Set one monthly top-up as a cap, or pay merchants by card so each purchase is recorded.');
  if (fees) say(4, 'Avoid the top-up fee', `Some top-ups look like a round amount plus 1%, ${$(fees)} in total.`, 'Check the wallet’s fee for card top-ups. A bank transfer is often free.', fees * 12);
  advice.sort((x, y) => x.rank - y.rank || y.size - x.size);

  return { opinion, verdict, reasons, tests, advice, largest, payRatio, statement: { income: s.income, fixed, variable, unexplained: s.byCategory[UNCATEGORIZED] ?? 0, net: s.net } };
}
