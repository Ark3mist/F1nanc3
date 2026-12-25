// Regenerates the fictional CSV files in sample_data/. Deterministic output.
import { writeFileSync } from 'node:fs';

const out = new URL('../sample_data/', import.meta.url);
const f = (c) => (c / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const q = (s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const dmy = (y, m, d) => `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
const months = [7, 8, 9, 10, 11];

const bank = [];
const card = [];
months.forEach((m, i) => {
  const b = (d, desc, cents) => bank.push({ m, d, desc, cents });
  const c = (d, desc, cents) => card.push({ m, d, desc, cents });
  b(1, 'HOUSING LOAN REPAYMENT 88120034', -165000);
  b(3, `TNB BILL PAYMENT ${220114 + i * 733}`, -[14820, 15635, 13990, 16210, 17105][i]);
  b(5, 'UNIFI HOME BILL 1029384', -13900);
  b(8, 'JAYA GROCER BANGSAR 0231', -[21240, 18815, 24390, 20160, 19975][i]);
  b(12, 'ATM WITHDRAWAL KL SENTRAL', -30000);
  b(15, `CREDIT CARD PAYMENT ${5500 + i}`, -[182000, 150000, 171500, 140000, 160000][i]);
  b(18, 'GREAT EASTERN TAKAFUL', -25000);
  b(22, 'AEON BIG WANGSA MAJU', -[16450, 18230, 15105, 17760, 18845][i]);
  b(25, 'SALARY ACME AIR SDN BHD', 850000);
  b(26, 'TRANSFER TO SAVINGS 7719', -100000);
  b(28, 'DUITNOW TRANSFER ALI', i === 2 ? 12000 : -8000);

  c(2, `NETFLIX.COM ${88231 + i}`, 5490);
  c(4, 'SPOTIFY P2B9F1 STOCKHOLM', 1690);
  c(6, 'SHELL MONT KIARA', [13200, 12850, 14010, 13575, 13820][i]);
  c(7, `HARVEY NORMAN INSTALMENT ${String(i + 3).padStart(2, '0')}/12`, 24900);
  c(9, 'GRABFOOD KUALA LUMPUR', [6420, 5890, 7015, 6630, 12880][i]);
  c(11, 'ZUS COFFEE KLCC', 1290);
  c(11, 'ZUS COFFEE KLCC', 1290); // two real, identical purchases on one day
  c(14, 'SHOPEE MALAYSIA', [21900, 8750, 16440, 12999, 23450][i]);
  c(16, 'PAYMENT RECEIVED - THANK YOU', -[182000, 150000, 171500, 140000, 160000][i]);
  c(19, 'NANDOS MID VALLEY', [9850, 11230, 8875, 10460, 21540][i]);
  c(21, 'ANYTIME FITNESS TTDI', 15800);
  c(23, 'GUARDIAN PHARMACY', [4530, 0, 6785, 2990, 5120][i]);
  c(24, 'PETRONAS DAMANSARA', [11200, 12100, 11850, 12460, 11940][i]);
  if (i === 3) c(26, 'RETAIL INTEREST CHARGES', 4185);
  if (i === 3) c(26, 'LATE PAYMENT CHARGE', 1000);
  if (i === 1) c(27, 'SHOPEE MALAYSIA REFUND', -3500);
  c(28, 'XQZ TRADING 4471', [3300, 7120, 0, 4400, 2650][i]); // stays Uncategorized
});

let bal = 1245000;
const lines = ['DUMMY BANK BERHAD - FICTIONAL SAMPLE DATA', 'Account,XXXX-XXXX-0000', '',
  'Date,Description,Debit,Credit,Balance'];
for (const t of bank) {
  bal += t.cents;
  lines.push([dmy(2026, t.m, t.d), t.desc, t.cents < 0 ? f(-t.cents) : '', t.cents > 0 ? f(t.cents) : '', f(bal)].map(q).join(','));
}
writeFileSync(new URL('dummy_bank.csv', out), `${lines.join('\n')}\n`);

const cl = ['Transaction Date,Posting Date,Description,Amount (MYR)'];
for (const t of card.filter((x) => x.cents)) {
  cl.push([dmy(2026, t.m, t.d), dmy(2026, t.m, Math.min(t.d + 1, 30)), t.desc, t.cents < 0 ? `${f(-t.cents)}CR` : f(t.cents)].map(q).join(','));
}
writeFileSync(new URL('dummy_cc_statement.csv', out), `${cl.join('\n')}\n`);
console.log(`bank ${bank.length} rows, card ${cl.length - 1} rows`);
