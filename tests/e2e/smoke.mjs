// Browser end-to-end test. Needs Playwright with Chromium (not a project
// dependency): npm i -g playwright && npx playwright install chromium
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { serve, BASE } from '../../scripts/serve.mjs';

const require = createRequire(import.meta.url);
let playwright;
try { playwright = require('playwright'); } catch { playwright = require(`${execSync('npm root -g').toString().trim()}/playwright`); }

const sample = (n) => fileURLToPath(new URL(`../../sample_data/${n}`, import.meta.url));
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const PASS = 'correct horse battery staple';
const step = async (name, fn) => { await fn(); console.log(`ok - ${name}`); };

const server = await serve(0);
const origin = `http://localhost:${server.address().port}`;
const browser = await playwright.chromium.launch();
const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1200, height: 900 } });
const page = await context.newPage();
const problems = [];
const foreign = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()); });
context.on('request', (r) => { if (!/^(blob|data):/.test(r.url()) && !r.url().startsWith(origin)) foreign.push(r.url()); });
const shot = async (n) => { if (shots) await page.screenshot({ path: `${shots}/${n}.png`, fullPage: true }); };
const tab = (n) => page.locator('nav').getByRole('button', { name: n }).click();
const unlock = async (p = PASS) => { await page.getByLabel('Passphrase').fill(p); await page.getByRole('button', { name: 'Unlock' }).click(); };
const importFile = async (type, name) => { await tab('Import'); await page.locator('.segments').getByText(type, { exact: true }).click(); await page.setInputFiles('#file', sample(name)); };
const committed = async (n) => page.getByText(`${n} transaction${n === 1 ? '' : 's'} committed.`).waitFor();

try {
  await step('opens straight away on first use, with no passphrase', async () => {
    await page.goto(origin + BASE);
    await page.getByText('No data yet').waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready);
  });

  await step('everything below works with the network off', async () => {
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await context.setOffline(true);
    server.closeAllConnections();
    await new Promise((r) => { server.close(r); });
    await page.reload();
    await page.getByText('No data yet').waitFor();
  });

  await step('cash: added in one step, category learned, survives a reload', async () => {
    const add = async (amount, what, category) => {
      await page.getByRole('button', { name: 'Cash', exact: true }).click();
      const d = page.getByRole('dialog');
      await d.getByLabel('Amount', { exact: false }).fill(amount);
      await d.getByLabel('What for').fill(what);
      if (category) await d.locator('[name=category]').selectOption(category);
      const shown = await d.locator('[name=category]').inputValue();
      await d.getByRole('button', { name: 'Save', exact: true }).click();
      await d.waitFor({ state: 'detached' });
      return shown;
    };
    await tab('Ledger');
    assert.equal(await add('12.50', 'Nasi kandar mamak'), 'Dining & Food');
    await add('25', 'Barber', 'Healthcare');
    assert.equal(await add('30', 'barber'), 'Healthcare', 'remembered from last time');
    await page.reload();
    await tab('Ledger');
    assert.match(await page.locator('.account', { hasText: 'Cash' }).innerText(), /67\.50/);
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: /^Delete / }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
      await page.getByRole('dialog').waitFor({ state: 'detached' });
    }
  });

  await step('a plain backup restores; a passphrase can be added', async () => {
    await tab('Vault & Rules');
    await page.getByRole('button', { name: 'Export backup' }).click();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog').getByRole('button', { name: 'Export' }).click()]);
    const text = readFileSync(await dl.path(), 'utf8');
    assert.equal(JSON.parse(text).format, 'safevault-plain');
    await page.getByRole('button', { name: 'Combine or restore' }).click();
    await page.getByLabel('Backup file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await page.getByRole('button', { name: 'Check backup' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByText('Backup restored.').waitFor();
    await page.getByRole('button', { name: 'Add passphrase' }).click();
    await page.getByRole('dialog').locator('[name=a]').fill(PASS);
    await page.getByRole('dialog').locator('[name=b]').fill(PASS);
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('Passphrase added').waitFor();
    await page.reload();
    await unlock();
    await page.locator('nav').waitFor();
    // The device key must be gone, or the passphrase would protect nothing.
    assert.deepEqual(await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('f1nanc3'); r.onsuccess = () => { const g = r.result.transaction('vault').objectStore('vault').getAllKeys(); g.onsuccess = () => { r.result.close(); res(g.result); }; }; })), ['main']);
  });

  await step('bank CSV: mapping, balance check, commit', async () => {
    await importFile('Bank statement', 'dummy_bank.csv');
    await page.getByText('all 54 balance steps reconcile').waitFor();
    await shot('1-mapper');
    await page.getByRole('button', { name: 'Review 55 rows' }).click();
    await shot('2-staging');
    await page.getByRole('button', { name: 'Commit 55 to Ledger' }).click();
    await committed(55);
  });

  await step('dashboard warns when the card statement is missing', async () => {
    await page.getByText('Expenses are understated').waitFor();
  });

  await step('card CSV commits; re-import is rejected as duplicates', async () => {
    await importFile('Credit card statement', 'dummy_cc_statement.csv');
    await page.getByRole('button', { name: 'Review 71 rows' }).click();
    await page.getByRole('button', { name: 'Commit 71 to Ledger' }).click();
    await committed(71);
    await importFile('Credit card statement', 'dummy_cc_statement.csv');
    await page.getByText('Your saved mapping').waitFor();
    await page.getByRole('button', { name: 'Review 71 rows' }).click();
    await page.getByText('71 duplicates').waitFor();
    assert.ok(await page.getByRole('button', { name: 'Commit 0 to Ledger' }).isDisabled());
    await page.getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  });

  await step('payslip is matched to the salary credit, not double counted', async () => {
    await tab('Import');
    for (const [name, v] of [['Pay date', '2026-11-25'], ['Gross pay', '10,800.00'], ['Deductions', '2,300.00'], ['Net pay', '8,500.00']]) await page.getByLabel(name).fill(v);
    await page.getByRole('button', { name: 'Add payslip to review' }).click();
    await page.getByRole('button', { name: 'Commit 1 to Ledger' }).click();
    await committed(1);
    assert.match(await page.locator('.tile').first().innerText(), /MYR 8,500\.00/);
    await shot('3-dashboard');
  });

  await step('locked PDF: wrong password, then right; staged draft survives a lock', async () => {
    await importFile('Bank statement', 'dummy_bank_locked.pdf');
    await page.getByLabel('PDF password').fill('wrong');
    await page.getByRole('button', { name: 'Open' }).click();
    await page.getByText('Wrong password.').waitFor();
    await page.getByLabel('PDF password').fill('dummy123');
    await page.getByRole('button', { name: 'Open' }).click();
    await page.getByText('4 of 4 rows selected').waitFor();
    await page.getByRole('button', { name: 'AES-GCM Encrypted. Lock vault' }).click();
    await unlock('not the right passphrase');
    await page.getByText('Wrong passphrase').waitFor();
    await unlock();
    await tab('Import');
    await page.getByText('4 of 4 rows selected').waitFor();
    await page.getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Discard' }).click();
  });

  await step('rule from a ledger row applies retroactively', async () => {
    await tab('Ledger');
    await page.getByLabel('Search').fill('XQZ');
    await page.getByRole('button', { name: 'XQZ TRADING 4471' }).first().click();
    await page.getByText('Matches 4 of 127').waitFor();
    await page.getByRole('dialog').locator('[name=category]').selectOption('Shopping');
    await page.getByRole('button', { name: 'Save and apply' }).click();
    await page.getByText('4 transactions recategorised').waitFor();
    await page.getByLabel('Search').fill('');
    await shot('4-ledger');
  });

  await step('data at rest is ciphertext', async () => {
    const raw = await page.evaluate(() => new Promise((res) => {
      const r = indexedDB.open('f1nanc3');
      r.onsuccess = () => { const g = r.result.transaction('vault').objectStore('vault').getAll(); g.onsuccess = () => { r.result.close(); res(JSON.stringify(g.result)); }; };
    }));
    assert.ok(raw.length > 10000);
    assert.doesNotMatch(raw, /NETFLIX|SALARY|Groceries/);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
  });

  await step('CSP and service worker block egress', async () => {
    await context.setOffline(false);
    const before = problems.length;
    const out = await page.evaluate(async () => {
      const t = async (f) => { try { await f(); return 'sent'; } catch { return 'blocked'; } };
      const img = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = ok; i.onerror = no; i.src = src; });
      return [await t(() => fetch('https://example.com/')), await t(() => fetch('./manifest.json')), await t(() => img('https://example.com/x.png')),
        await t(() => new Promise((ok, no) => {
          // Only a CSP violation event counts as blocked, not a network failure.
          addEventListener('securitypolicyviolation', no, { once: true });
          setTimeout(ok, 1000);
          new WebSocket('wss://example.com');
        }))];
    });
    assert.deepEqual(out, ['blocked', 'blocked', 'blocked', 'blocked']);
    problems.length = before;
    foreign.length = 0; // attempts made by this step, all refused before the network
  });

  let backup;
  await step('export, wipe, restore', async () => {
    await tab('Vault & Rules');
    await shot('5-settings');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export backup' }).click()]);
    backup = await dl.path();
    assert.doesNotMatch(readFileSync(backup, 'utf8'), /NETFLIX/);
    await page.getByRole('button', { name: 'Wipe device data' }).click();
    await page.getByLabel('Type WIPE').fill('WIPE');
    await page.getByRole('button', { name: 'Wipe', exact: true }).click();
    await page.getByText('No data yet').waitFor();
    await tab('Vault & Rules');
    await page.getByRole('button', { name: 'Combine or restore' }).click();
    await page.getByLabel('Backup file').setInputFiles({ name: 'v.json', mimeType: 'application/json', buffer: readFileSync(backup) });
    await page.getByLabel('Passphrase of that backup').fill(PASS);
    await page.getByRole('button', { name: 'Check backup' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await page.getByText('Backup restored.').waitFor();
    await tab('Dashboard');
    await page.getByText('Where to cut').waitFor();
    // The device had no passphrase after the wipe, and restoring does not add one.
    await page.getByRole('button', { name: 'No passphrase' }).click();
    await page.getByRole('button', { name: 'Add passphrase' }).click();
    await page.getByRole('dialog').locator('[name=a]').fill(PASS);
    await page.getByRole('dialog').locator('[name=b]').fill(PASS);
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByText('Passphrase added').waitFor();
  });

  await step('second tab cannot overwrite newer data', async () => {
    const other = await context.newPage();
    await other.goto(origin + BASE);
    await other.getByLabel('Passphrase').fill(PASS);
    await other.getByRole('button', { name: 'Unlock' }).click();
    await other.locator('nav').getByRole('button', { name: 'Vault & Rules' }).click();
    await other.getByLabel('Currency symbol').fill('SGD');
    await other.getByLabel('Currency symbol').press('Tab');
    await other.getByText('Preferences').waitFor();
    await other.waitForTimeout(500);
    await tab('Vault & Rules');
    await page.getByLabel('Currency symbol').fill('USD');
    await page.getByLabel('Currency symbol').press('Tab');
    await page.getByText('changed in another tab').waitFor();
    await page.getByRole('button', { name: 'AES-GCM Encrypted. Lock vault' }).click();
    await other.getByRole('button', { name: 'Unlock' }).waitFor(); // lock spreads to every tab
    await other.close();
    await unlock();
    await page.getByText('SGD', { exact: false }).first().waitFor();
  });

  await step('change passphrase', async () => {
    await tab('Vault & Rules');
    await page.getByRole('button', { name: 'Change passphrase' }).click();
    await page.getByLabel('Current passphrase').fill(PASS);
    await page.getByLabel('New passphrase', { exact: false }).first().fill('another long passphrase');
    await page.getByLabel('Repeat new passphrase').fill('another long passphrase');
    await page.getByRole('button', { name: 'Change', exact: true }).click();
    await page.getByText('Passphrase changed').waitFor();
    await page.getByRole('button', { name: 'AES-GCM Encrypted. Lock vault' }).click();
    await unlock();
    await page.getByText('Wrong passphrase').waitFor();
    await unlock('another long passphrase');
    await page.locator('nav').waitFor();
  });

  await step('card is read from a PDF; re-import labels older rows instead of duplicating', async () => {
    await importFile('Credit card statement', 'dummy_cc_statement.pdf');
    const picker = page.getByLabel('4 rows from dummy_cc_statement.pdf');
    await page.waitForFunction(() => [...document.querySelectorAll('.review select')].some((e) => e.selectedOptions[0]?.text === 'Sample Visa •1111'));
    await picker.selectOption({ label: 'Not specified' }); // like rows from before cards were tracked
    await page.getByRole('button', { name: 'Commit 4 to Ledger' }).click();
    await committed(4);
    await importFile('Credit card statement', 'dummy_cc_statement.pdf');
    await page.getByRole('button', { name: 'Update 4 existing rows' }).click();
    await page.getByText('4 existing rows updated').waitFor();
    await tab('Ledger');
    await page.locator('.account', { hasText: 'Sample Visa •1111' }).click();
    await page.getByText('4 transactions. In').waitFor();
    assert.equal(await page.locator('.ledger tr.group').count(), 1);
    await page.locator('.account.on').click();
  });

  await step('the same payslip under another date updates the first instead of adding a salary', async () => {
    const salaries = async () => { await tab('Ledger'); await page.getByLabel('Search').fill('Payslip 2026-11'); return page.locator('.ledger tr:not(.group) .tap').count(); };
    assert.equal(await salaries(), 1);
    await page.getByLabel('Search').fill('');
    await importFile('Payslip', 'dummy_payslip.pdf');
    await page.getByRole('dialog').getByLabel('Pay date').fill('2026-11-30');
    await page.getByRole('dialog').getByRole('button', { name: 'Add to review' }).click();
    await page.getByRole('button', { name: 'Update 1 existing rows' }).click();
    await page.getByText('1 existing rows updated').waitFor();
    assert.equal(await salaries(), 1);
    await page.getByLabel('Search').fill('');
  });

  await step('commitments: matched to the statement once, or added as expected', async () => {
    await tab('Plan');
    const add = async (type, amount, day, keyword = '') => {
      await page.getByRole('button', { name: 'Add commitment' }).click();
      const d = page.getByRole('dialog');
      await d.getByLabel('Type').selectOption({ label: type });
      await d.getByLabel('Amount a month').fill(amount);
      await d.getByLabel('Due day').fill(day);
      await d.getByLabel('Text on your bank statement').fill(keyword);
      await d.getByRole('button', { name: 'Save' }).click();
      await d.waitFor({ state: 'detached' });
    };
    await add('Housing Loan', '1,650', '1', 'HOUSING LOAN');
    await add('Parents', '500', '10');
    await tab('Dashboard');
    await page.getByLabel('Month', { exact: true }).selectOption('2026-11');
    const expenses = page.locator('.tile').nth(1);
    const before = Number((await expenses.innerText()).match(/[\d,]+\.\d\d/)[0].replace(/,/g, ''));
    await page.getByText('500.00 from your commitments list was not found').waitFor();
    await tab('Plan');
    await page.getByRole('button', { name: 'Delete Parents' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete Parents' }).waitFor({ state: 'detached' });
    await tab('Dashboard');
    const after = Number((await expenses.innerText()).match(/[\d,]+\.\d\d/)[0].replace(/,/g, ''));
    assert.equal(Math.round((before - after) * 100), 50000); // the loan was already on the statement
  });

  await step('financial review opens from the dashboard and its statement adds up', async () => {
    await page.getByRole('button', { name: 'Open the full review' }).click();
    await page.getByRole('heading', { name: 'Financial review, November 2026' }).waitFor();
    const v = (await page.locator('.settings .col').nth(1).locator('table').first().locator('tbody .num').allInnerTexts())
      .map((t) => Number(t.replace(/[(),]/g, '')) * (t.startsWith('(') ? -1 : 1));
    assert.ok(Math.abs(v[0] + v[1] + v[2] + v[3] - v[4]) < 0.005, v.join(' '));
    assert.equal(await page.locator('nav [aria-current]').innerText(), 'Dashboard');
    for (const width of [360, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `review at ${width}px`);
    }
    await page.getByRole('button', { name: 'Back to dashboard' }).click();
    await page.locator('.arc').waitFor();
  });

  await step('ledger sorts by cost in both directions', async () => {
    await tab('Ledger');
    await page.getByText('Group by card').click();
    const amounts = async () => (await page.locator('.ledger td.num').allInnerTexts()).slice(0, 40).map((t) => Number(t.replace(/[+,]/g, '').replace('\u2212', '-')));
    await page.getByLabel('Sort').selectOption({ label: 'Costliest first' });
    const high = await amounts();
    assert.deepEqual(high, [...high].sort((x, y) => x - y));
    assert.equal(high[0], -1820);
    await page.getByLabel('Sort').selectOption({ label: 'Cheapest first' });
    const low = await amounts();
    assert.ok(low[0] < 0);
    assert.deepEqual(low, [...low].sort((x, y) => y - x));
    await page.getByLabel('Sort').selectOption({ label: 'Newest first' });
    await page.getByText('Group by card').click();
  });

  await step('SHELL = Petrol makes a category, recategorises and is remembered', async () => {
    await tab('Vault & Rules');
    await page.getByLabel('Merchant = category').fill('SHELL = Petrol');
    await page.getByRole('button', { name: 'Remember' }).click();
    await page.getByText('Remembered: SHELL is Petrol. 5 transactions changed.').waitFor();
    await tab('Ledger');
    await page.getByLabel('Category', { exact: true }).selectOption('Petrol');
    await page.getByText('5 transactions. In').waitFor();
    await page.getByLabel('Category', { exact: true }).selectOption('');
    await tab('Dashboard');
    await page.getByLabel('Month', { exact: true }).selectOption('2026-11');
    await page.getByText(/All \d+ categories/).click();
    await page.getByRole('button', { name: 'Petrol', exact: true }).waitFor();
  });

  await step('select all, change category once, undo', async () => {
    await tab('Ledger');
    await page.getByLabel('Search').fill('zus coffee');
    await page.getByRole('button', { name: 'Select rows' }).click();
    await page.getByLabel('Select all matching rows').check();
    await page.getByText('10 selected').waitFor();
    await page.getByLabel('New category for selected rows').selectOption('+');
    await page.getByLabel('Name of the new category').fill('Coffee');
    assert.ok(await page.getByLabel(/Remember "ZUS COFFEE KLCC"/).isChecked());
    await page.getByRole('button', { name: 'Change 10' }).click();
    await page.getByText('10 rows changed to Coffee.').waitFor();
    const cats = () => page.locator('.ledger tr:not(.group) select').evaluateAll((els) => [...new Set(els.map((e) => e.value))]);
    assert.deepEqual(await cats(), ['Coffee']);
    await page.getByRole('button', { name: 'Undo' }).click();
    await page.getByText('Change undone.').waitFor();
    assert.deepEqual(await cats(), ['Dining & Food']);
    // Changing the search must drop the selection, so hidden rows are never edited.
    await page.getByRole('button', { name: 'Select rows' }).click();
    await page.getByLabel('Select all matching rows').check();
    await page.getByLabel('Search').fill('shell');
    await page.getByText('0 selected').waitFor();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByLabel('Search').fill('');
    await tab('Dashboard');
  });

  await step('combine a backup from another device: preview, apply, undo; replace is still possible to refuse', async () => {
    const theirs = { format: 'safevault-plain', version: 1, savedAt: '2026-12-26T00:00:00.000Z', data: { v: 5, rules: [], batches: [], draft: [], commitments: [], pots: [], accounts: {}, presets: {}, settings: { categories: [] },
      transactions: [{ id: 'phone-1', date: '2026-11-12', description: 'PHONE LUNCH', cents: -1500, account: 'cash', category: 'Dining & Food', catSource: 'manual' },
        { id: 'phone-2', date: '2026-07-03', description: 'TNB BILL PAYMENT 220114', cents: -14820, account: 'bank', category: 'Recurring / Subscriptions', catSource: 'builtin' }] } };
    const pick = async () => {
      await tab('Vault & Rules');
      await page.getByRole('button', { name: 'Combine or restore' }).click();
      await page.getByLabel('Backup file').setInputFiles({ name: 'phone.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(theirs)) });
      await page.getByRole('button', { name: 'Check backup' }).click();
      await page.getByText('Combine or replace?').waitFor();
    };
    const total = async () => { await tab('Ledger'); await page.getByLabel('Search').fill(''); return Number((await page.getByText(/^\d+ transactions\. In/).innerText()).match(/^\d+/)[0]); };
    const before = await total();
    await pick();
    await page.getByText('1 row added').waitFor();
    await page.getByText('1 row found on both, counted once').waitFor();
    await page.getByRole('button', { name: 'Continue' }).click();
    await page.getByText(`Combined. ${before + 1} transactions in total.`).waitFor();
    assert.equal(await total(), before + 1);
    await pick();
    await page.getByText('Nothing new. Both are the same.').waitFor();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Undo', exact: true }).last().click();
    await page.getByRole('dialog').getByRole('button', { name: 'Undo' }).click();
    await page.getByText('Combine undone.').waitFor();
    assert.equal(await total(), before);
    await tab('Dashboard');
  });

  await step('savings: history, and a pot with a monthly plan', async () => {
    await page.getByRole('button', { name: 'See savings over time' }).click();
    await page.getByRole('button', { name: 'Savings', pressed: true }).waitFor();
    assert.equal(await page.locator('nav [aria-current]').innerText(), 'Plan');
    await page.getByText('5 months with income').waitFor();
    assert.match(await page.locator('.account', { hasText: 'Moved to savings' }).innerText(), /5,000\.00/);
    await page.getByRole('button', { name: 'Add savings pot' }).click();
    await page.getByRole('dialog').getByLabel('Name').fill('Emergency fund');
    await page.getByRole('dialog').getByLabel('Saved so far').fill('2,500');
    await page.getByRole('dialog').getByLabel('Target', { exact: false }).first().fill('10,000');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('2,500.00 of').waitFor();
    for (const width of [360, 820, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `savings at ${width}px`);
    }
    await page.locator('.switch').getByRole('button', { name: 'Commitments' }).click();
    await page.getByRole('button', { name: 'Add commitment' }).waitFor();
  });

  await step('day and night: applied at once, kept through a lock, readable text', async () => {
    const page_ = () => page.evaluate(() => getComputedStyle(document.body).color + document.documentElement.dataset.theme);
    await tab('Vault & Rules');
    const night = await page_();
    await page.getByLabel('Appearance').selectOption('day');
    const day = await page_();
    assert.ok(night.endsWith('dark') && day.endsWith('light') && night !== day);
    await page.getByRole('button', { name: 'AES-GCM Encrypted. Lock vault' }).click();
    await page.getByLabel('Passphrase').waitFor();
    assert.ok((await page_()).endsWith('light'), 'lock screen follows the choice');
    assert.deepEqual(await page.evaluate(() => Object.entries(localStorage)), [['safevault-theme', 'day']]);
    await unlock('another long passphrase');
    // Measured contrast of every text element against what is behind it.
    const low = async () => page.evaluate(() => {
      const rgb = (c) => { const x = document.createElement('canvas').getContext('2d', { willReadFrequently: true }); x.fillStyle = c; x.fillRect(0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const out = [];
      for (const el of document.querySelectorAll('.shell *')) {
        if (![...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || !el.checkVisibility() || el.closest('svg, :disabled, option')) continue;
        let b = el;
        while (b && rgb(getComputedStyle(b).backgroundColor)[3] < 200) b = b.parentElement;
        const [x, y] = [lum(rgb(getComputedStyle(el).color)), lum(rgb(getComputedStyle(b ?? document.documentElement).backgroundColor))].sort((p, q) => q - p);
        if ((x + 0.05) / (y + 0.05) < 4.4) out.push(`${el.className || el.tagName}: ${el.textContent.trim().slice(0, 30)}`);
      }
      return [...new Set(out)];
    });
    for (const theme of ['day', 'night']) {
      await tab('Vault & Rules');
      await page.getByLabel('Appearance').selectOption(theme);
      for (const t of ['Vault & Rules', 'Ledger', 'Plan', 'Import', 'Dashboard']) { await tab(t); assert.deepEqual(await low(), [], `${theme}: ${t}`); }
    }
  });

  await step('phone, tablet and desktop: right navigation, no sideways scroll', async () => {
    const bar = ['Import', 'Ledger', 'Dashboard', 'Plan', 'Vault & Rules'];
    const side = ['Dashboard', 'Import', 'Ledger', 'Plan', 'Vault & Rules'];
    for (const [width, height, order] of [[360, 740, bar], [390, 844, bar], [768, 1024, bar], [1024, 768, side], [1440, 900, side]]) {
      await page.setViewportSize({ width, height });
      await page.waitForFunction((first) => document.querySelector('nav button').textContent === first, order[0]);
      assert.deepEqual((await page.locator('nav button').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')), order);
      for (const t of order) {
        await tab(t);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${t} at ${width}px`);
      }
    }
    await tab('Dashboard');
    await shot('6-desktop');
  });

  await step('small screens edit a transaction in a sheet; Alt keys switch views', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await tab('Ledger');
    await page.getByRole('button', { name: 'GUARDIAN PHARMACY' }).first().click();
    await page.getByRole('dialog').locator('[name=category]').selectOption('Groceries');
    await page.getByRole('button', { name: 'Save category' }).click();
    await page.locator('.ledger tr', { hasText: 'GUARDIAN PHARMACY' }).first().getByText('Groceries').first().waitFor();
    await page.keyboard.press('Alt+Digit1');
    await page.locator('.bento').waitFor();
  });

  await step('auto-lock after 15 idle minutes, not before', async () => {
    await page.clock.install();
    await page.reload();
    await unlock('another long passphrase');
    await page.locator('nav').waitFor();
    await page.clock.fastForward('14:30');
    assert.ok(await page.locator('nav').isVisible());
    await page.clock.fastForward('00:40');
    await page.getByRole('button', { name: 'Unlock' }).waitFor();
  });

  await step('a vault from before asks once, then opens without a passphrase', async () => {
    await page.evaluate(async (pass) => {
      const c = await import('./js/core/crypto.js');
      const env = await c.seal({ v: 4, transactions: [{ id: 'old', date: '2026-12-01', description: 'OLD VAULT ROW', cents: -500, account: 'cash', category: 'Groceries', catSource: 'manual' }], rules: [], settings: {} }, await c.createSession(pass), 9);
      await new Promise((res) => { const r = indexedDB.open('f1nanc3'); r.onsuccess = () => { const t = r.result.transaction('vault', 'readwrite'); t.objectStore('vault').put(env, 'main'); t.oncomplete = () => { r.result.close(); res(); }; }; });
    }, PASS);
    await page.reload();
    await unlock();
    await page.getByRole('dialog').getByRole('button', { name: 'Remove passphrase' }).click();
    await page.getByText('Passphrase removed.').waitFor();
    await page.reload();
    await tab('Ledger');
    await page.getByText('OLD VAULT ROW').waitFor();
    assert.equal(await page.getByRole('dialog').count(), 0);
  });

  assert.deepEqual(foreign, [], 'no off-origin requests');
  assert.deepEqual(problems, [], 'no page errors or CSP violations');
  console.log('ok - no off-origin requests, page errors or CSP violations');
} catch (e) {
  if (shots) await page.screenshot({ path: `${shots}/failure.png` });
  console.error('FAILED', e, problems);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
