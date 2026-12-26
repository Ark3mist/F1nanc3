# SafeVault Offline

An offline-first, encrypted personal finance tracker. It imports payslips and bank and card statements, categorises them with fixed rules, and works out where money can be saved. There is no backend, no telemetry and no LLM.

Plain HTML, CSS and ES modules with no build step. The only third-party code is pdf.js, which is vendored in the repository.

## Run locally

Needs Node 22.13 or newer. There is nothing to install.

```bash
npm start
```

Open http://localhost:8080/F1nanc3/. Use `localhost`, not a LAN IP address: browsers disable encryption and service workers on plain HTTP.

| Command | Purpose |
|---|---|
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser test, including network-off operation. Needs Playwright installed globally. |
| `npm run stamp` | Refresh asset hashes in `public/sw.js` while developing. |
| `npm run release -- "What changed"` | **Run before every push that changes `public/`.** Names the version `YY.MM.DD-vN`, where N counts that day's updates in Malaysian time, and stores the notes. Tests fail if you forget. Use `-- --amend` to fix a version that is not pushed yet. |

## Try it with fictional data

In **Import**, load these from `sample_data/`:

1. `dummy_bank.csv` as a bank statement. The dashboard then warns that card purchases are missing.
2. `dummy_cc_statement.csv` as a credit card statement. Import it twice to see duplicates rejected.
3. `dummy_payslip.pdf` as a payslip. November income stays at 8,500 because the payslip and the salary credit are the same money.
4. `dummy_bank_locked.pdf` as a bank statement. The password is `dummy123`.

## Deploy to GitHub Pages

1. In the repository, open **Settings > Pages** and set **Source** to **GitHub Actions**.
2. Push to `main`. The workflow runs the tests, then publishes only the `public/` folder.
3. Open the site once while online, then install it: **Share > Add to Home Screen** on iOS, or **Install app** in Chrome.

Protect `main` and use two-factor authentication on GitHub. Anyone who can push to `main` can ship code that reads your passphrase.

## Layout

```
public/            deployed as is
  js/core/         pure logic, no DOM, unit tested
  js/ui/           screens, inline icons, charts
  js/store.js      encrypted IndexedDB
  sw.js            offline cache and egress guard
  vendor/pdfjs/    pdf.js 6.5.438, legacy build, Apache-2.0
scripts/           dev server, hash stamping, sample generators
tests/             unit tests and e2e/smoke.mjs
```

## How the numbers work

- Money is stored as integer cents. Positive is money in, negative is money out.
- **Card spending counts in the month its bill is due**, because that month's income pays it. The due date comes from the PDF, or from the card's statement day for CSV rows. Vault & Rules can switch this to the purchase date.
- **Transfers are not spending.** Card payments are transfers, because the purchases are counted from the card statement. ATM withdrawals and unidentified transfers are also excluded, and the dashboard shows the amount so you can recategorise rent or cash spending.
- **A payslip and its bank credit count once** when they are within 1.00 and 10 days of each other.
- **Unidentified money in is not income** until you categorise it.
- **Duplicates** match on date, amount and description. They are counted, so two real identical purchases on one day both survive.
- **Recurring** means regular monthly, quarterly or annual spacing with amounts within 25% of the median. Groceries, dining, 7-Eleven, fuel, shopping and healthcare must repeat to the cent.
- **Spike alerts** need data in each of the three previous months.
- **Custom categories**: type `SETEL = Petrol` under Vault & Rules. The category is created if needed and the merchant is remembered for past and future rows.
- **Two devices**: export a backup on one and combine it on the other. `js/core/merge.js` merges row by row: the later edit wins, deletions are kept, and a statement imported on both counts once. The result does not depend on the order. There is a preview first and an undo until the app is closed.
- **Cash**: the Cash button (or `Alt+C`) records a payment in one step and remembers the category for the same description. If the bank statement shows withdrawals, the dashboard reports how much of that cash is not recorded.
- **Ledger colours** follow the dashboard category colours. A filled dot means a payment repeats on a regular cycle; a ring means a recurring bill seen once so far.
- **Bulk edit**: in the Ledger, filter or search, tap Select rows, then change many categories at once. The merchant can be remembered, and the change can be undone until you do something else.
- **Savings** (in the Plan tab, beside Commitments) separates what was left over (income minus spending) from what was seen moving to a savings account. Pot balances are entered by hand.
- **Financial review** (`js/core/review.js`) runs fixed tests on one month and gives a verdict, an opinion and ranked advice. A "qualified" opinion lists what the ledger cannot show. The targets are common rules of thumb, not professional advice. If a payslip prints year-to-date EPF, the review can tell whether that month's pay was high or low.
- **Commitments** (loans, family support, rent) are matched to a real statement row first: by the text you give, or by amount, within 10 days of the due day. Only an unmatched one is added, as an expected amount, in months that have data. Matched transfers count as spending.
- **Cards** are read from the statement and rows are grouped by card. Only the last four digits are stored. Importing a PDF again labels rows saved before cards were tracked instead of duplicating them.
- **PDF balance check:** if the statement prints opening and closing balances, the imported rows must add up to them exactly. The review screen says so, or shows the difference.
- **E-wallet top-ups** on a card count as spending, because the app cannot see what the wallet paid for.
- **Display names** such as Debt & Outstanding, and the combined Dining & Shopping group, exist only on screen (`js/ui/categories.js`). Stored categories are unchanged.
- **Card PDFs** use the purchase date, not the posting date.
- **CSV balance check:** if the file has a running balance, every row is checked against it. This catches swapped signs and missing rows.

## Layouts

| Width | Navigation | Notes |
|---|---|---|
| under 768px | Notched bottom bar | Ledger rows open an edit sheet when tapped |
| 768 to 1023px | Floating dock | Two-column summary |
| 1024px and up | Fixed left sidebar | `Alt+L` locks when a passphrase is set, `Alt+C` adds cash, `Alt+1` to `Alt+5` switch view |

## Security

The passphrase is optional and off by default. Locking and auto-lock exist only when it is on. Without it, rely on the screen lock and disk encryption of the device, and note that backup files are readable unless you protect them during export.

| Layer | What it does |
|---|---|
| Encryption | Always AES-256-GCM. **By default there is no passphrase**: a random key that cannot be exported sits beside the data and opens it automatically. This detects damage but does not stop anyone who can use the device. With a passphrase, the key comes from PBKDF2-SHA-256 with 600,000 iterations and a random 16-byte salt. Every save uses a new random IV. The header is authenticated too. |
| Key handling | The key is non-extractable and held only in memory. Lock reloads the page, which discards the key and all decrypted data. Auto-lock uses wall-clock time, so it also triggers after a phone wakes. |
| Page policy | The CSP sets `connect-src 'none'`, plus `form-action 'none'` and `base-uri 'none'`, which `default-src` does not cover. |
| Service worker | Refuses every off-origin or unknown request. Verifies each file against its SHA-256. New versions wait for your approval, or until all tabs are closed. Vault & Rules shows the version, its notes and an update check. |
| Untrusted text | Statement text is only ever inserted as text. There is no `innerHTML` in the app code. |
| Concurrent tabs | A save fails instead of overwriting newer data from another tab. |

### What it does not protect against

- **A compromised device or browser extension.** Either can read the page while the vault is unlocked.
- **A malicious update.** GitHub Pages serves the code, so control of the repository means control of the app.
- **Other sites on the same origin.** All project sites under `<user>.github.io` share one origin. A hostile page there could reach an open, unlocked vault. Host nothing untrusted under that account, or use a custom domain for this app.
- **Weak passphrases.** Anyone holding a backup file can guess offline without limit. Use four or more random words.
- **A lost passphrase.** There is no recovery.
- **Page navigation.** CSP cannot stop injected code from navigating to another site. The defence is that no outside code gets in.
- **GitHub seeing your visit.** GitHub logs the IP address that downloads the app and its updates. It never receives financial data.

pdf.js runs on the main thread by design. A worker takes its CSP from HTTP headers, which GitHub Pages cannot set, so a worker would not be bound by `connect-src 'none'`. The cost is a brief freeze on long PDFs.

The day or night choice is kept unencrypted in `localStorage`, because the lock screen needs it.

## Limits

- PDF extraction is heuristic. Prefer CSV, and compare totals for every PDF.
- Scanned PDFs are not supported (no OCR).
- One currency at a time. The symbol is a label and nothing is converted.
- Outstanding balances are known only for instalments with a printed counter such as `03/12`, and for commitments with an end month. They are payments left, not a loan balance. One statement is enough for those.

## Never commit real statements

`.gitignore` blocks CSV, PDF and vault files except the `dummy_` samples. Do not override it.
