import { h, card, select, table, td, field, dialog, confirmDialog, toast, guard } from './dom.js';
import { parseAmount, formatMoney, formatNumber, toInput } from '../core/money.js';
import { daysBetween, monthLabel, today } from '../core/dates.js';
import * as csv from '../core/csv.js';
import { pdfToLines, PdfCancelled } from '../core/pdf-text.js';
import { extractTransactions, extractPayslip, looksLikeCard } from '../core/extract.js';
import { markDuplicates } from '../core/dedupe.js';
import { categorise, recategorise, compileRules } from '../core/rules.js';
import * as store from '../store.js';
import { detectBank, makeAccount, readNumber } from '../core/accounts.js';
import { categoryOptions } from './categories.js';
import { accountSelect } from './accounts.js';
import { icon } from './icons.js';
import { ACCOUNTS } from './ledger.js';

const MAX_BYTES = 25 * 1024 * 1024;
const FLAGS = {
  'bad-date': ['Date not readable', 'bad'], 'bad-amount': ['Amount not readable', 'bad'],
  'ambiguous-date': ['Day/month unclear', 'warn'], 'guessed-year': ['Year guessed', 'warn'],
  'guessed-sign': ['In/out guessed', 'warn'], 'statement-date': ['Statement date used', 'warn'], 'no-description': ['No description', 'warn'],
  'payslip-mismatch': ['Gross − deductions ≠ net', 'warn'],
};
let docType = 'bank';
let notices = []; // about the most recent file
let mapper = null; // CSV waiting for column mapping

const isBad = (r) => !r.date || !r.cents;

/** Move parsed rows into the encrypted draft. The ledger is not touched. */
async function stage(rows, source, accounts = []) {
  await store.update((d) => {
    for (const a of accounts) {
      const known = d.accounts[a.id] ??= a; // keeps a name the user has edited
      if (a.cycle) known.cycle ??= a.cycle;
    }
    const compiled = compileRules(d.rules);
    const fresh = rows.map(({ balance, ...r }) => ({ ...r, id: crypto.randomUUID(), source, ...(r.category ? {} : categorise(r, d.rules, compiled)) }));
    const all = markDuplicates([...d.draft, ...fresh], d.transactions);
    d.draft = all.map((r, i) => (i < d.draft.length ? r : { ...r, include: !isBad(r) && !r.matchId }));
  });
}

async function handleFile(file, go) {
  notices = [];
  mapper = null;
  if (file.size > MAX_BYTES) throw new Error('File is larger than 25 MB.');
  const buffer = await file.arrayBuffer();
  const isPdf = new TextDecoder('latin1').decode(buffer.slice(0, 1024)).includes('%PDF-');
  if (!isPdf && /\.(xlsx?|docx?|zip|png|jpe?g)$/i.test(file.name)) throw new Error('Only CSV and PDF files are supported. Export the statement as CSV.');

  if (isPdf) {
    let pages;
    try {
      pages = await pdfToLines(new Uint8Array(buffer), async (wrong) => dialog({
        title: 'Locked PDF', submit: 'Open',
        body: h('div', null, wrong && h('p', { class: 'error' }, 'Wrong password.'),
          field('PDF password', h('input', { type: 'password', name: 'pw', autocomplete: 'off', required: true }), 'Used once in memory. Never stored.')),
        onSubmit: (fd) => fd.get('pw'),
      }));
    } catch (e) {
      if (e instanceof PdfCancelled) return;
      throw new Error(`Could not read this PDF: ${e.message}`);
    }
    if (!pages.flat().length) throw new Error('This PDF contains no text. It is probably a scan. Use the CSV export instead.');
    if (docType === 'payslip') await payslipDialog(extractPayslip(pages.flat()), file.name);
    else {
      if (docType === 'bank' && looksLikeCard(pages.flat())) {
        docType = 'card';
        notices.push(['info', 'This is a credit card statement, so it was read as one.']);
      }
      const r = extractTransactions(pages, docType, { fallbackYear: new Date().getFullYear() });
      if (!r.rows.length) throw new Error('No transactions recognised in this PDF. Use the CSV export instead.');
      if (r.reconcile?.ok) notices.push(['good', `Verified: ${r.rows.length} rows add up exactly to the statement’s closing balance.`]);
      else if (r.reconcile) notices.push(['warn', `The rows are off by ${formatMoney(Math.abs(r.reconcile.difference), store.state().settings.currency)} against the statement’s closing balance. A row is missing, extra or misread.`]);
      else notices.push(['warn', `PDF rows are heuristic guesses. Compare the row count (${r.rows.length}) and totals with the statement.`]);
      if (r.skipped && !r.reconcile?.ok) notices.push(['info', `${r.skipped} line${r.skipped > 1 ? 's' : ''} with an amount did not look like a transaction (totals, balances) and ${r.skipped > 1 ? 'were' : 'was'} left out.`]);
      if (r.due) notices.push(['info', `Counted in ${monthLabel(r.due.slice(0, 7), true)}, when this bill is due (${r.due}${r.dueEstimated ? ', estimated' : ''}).`]);
      const latest = r.rows.map((x) => x.date).filter(Boolean).sort().at(-1);
      if (latest && (latest > today() || daysBetween(latest, today()) > 400)) {
        notices.push(['warn', `These rows run up to ${latest}. Check that the year is right.`]);
      }
      await stage(r.rows, file.name, r.accounts);
    }
    go('import');
    return;
  }

  const { rows } = csv.parseCsv(csv.decodeText(buffer));
  if (!rows.length) throw new Error('The file is empty.');
  if (docType === 'payslip') {
    await payslipDialog(extractPayslip(rows.map((r) => r.filter(Boolean).join(' '))), file.name);
  } else {
    const header = csv.detectHeaderRow(rows);
    mapper = { rows, header, file: file.name, account: docType, found: accountAbove(rows.slice(0, header), docType), ...mapFor(rows[header], docType) };
  }
  go('import');
}

/** Some CSV exports print the account number above the table. */
function accountAbove(rows, kind) {
  const lines = rows.map((r) => r.join(' '));
  const n = lines.map((l) => readNumber(l, kind)).find(Boolean);
  return n ? makeAccount(kind, detectBank(lines), n.last4, n.product) : null;
}

function mapFor(headerRow, account) {
  const preset = store.state().presets[csv.headerSignature(headerRow, account)];
  return { map: preset ? { ...preset } : csv.guessMapping(headerRow, account), fromPreset: !!preset };
}

function mapperView(go) {
  const m = mapper;
  const head = m.rows[m.header];
  const width = Math.max(...m.rows.slice(m.header, m.header + 20).map((r) => r.length));
  const cols = [[-1, 'Not used'], ...Array.from({ length: width }, (_, i) => [i, head[i] || `Column ${i + 1}`])];
  const redraw = () => go('import');
  const col = (key, label, hint) => field(label, select(cols, m.map[key], (v) => { m.map[key] = +v; redraw(); }), hint);
  const split = m.map.debit >= 0 || m.map.credit >= 0;
  const preview = csv.applyMapping(m.rows.slice(m.header + 1), m.map, m.account);
  const ready = m.map.date >= 0 && m.map.description >= 0 && (split || m.map.amount >= 0);
  const cur = store.state().settings.currency;
  return card(`Map columns: ${m.file}`,
    m.fromPreset && h('p', { class: 'note info' }, 'Your saved mapping for this bank format is applied.'),
    h('div', { class: 'form-grid' },
      field('Header row', select(m.rows.slice(0, 40).map((r, i) => [i, `${i + 1}: ${r.filter(Boolean).join(', ').slice(0, 40)}`]), m.header, (v) => { m.header = +v; Object.assign(m, mapFor(m.rows[m.header], m.account)); redraw(); })),
      col('date', 'Date'), col('description', 'Description'),
      col('debit', 'Debit (money out)'), col('credit', 'Credit (money in)'),
      !split && col('amount', 'Amount', 'For files with a single amount column'),
      !split && field('Positive amounts are', select([['in', 'Money in'], ['out', 'Money out (typical for cards)']], m.map.positiveIs, (v) => { m.map.positiveIs = v; redraw(); })),
      col('balance', 'Running balance', 'Optional. Used to verify the import.'),
      field('Date format', select([['auto', 'Detect'], ['DMY', 'Day first'], ['MDY', 'Month first']], m.map.dateOrder, (v) => { m.map.dateOrder = v; redraw(); }))),
    balanceNote(preview),
    table(['Date', 'Description', { label: `Amount (${cur})`, num: 1 }], preview.slice(0, 5).map((r) => h('tr', null, td(r.date ?? 'not readable'), td(r.description),
      h('td', { class: 'num' }, r.cents == null ? 'not readable' : `${r.cents > 0 ? '+' : '\u2212'}${formatNumber(Math.abs(r.cents))}`)))),
    h('div', { class: 'row end' }, h('button', { onclick: () => { mapper = null; redraw(); } }, 'Cancel'),
      h('button', { class: 'primary', disabled: !ready, onclick: guard(async () => {
        await store.update((d) => { d.presets[csv.headerSignature(head, m.account)] = { ...m.map, name: m.file }; });
        const check = csv.checkBalances(preview);
        notices = check ? [[check.ok === check.total ? 'good' : 'warn', balanceText(check)]] : [];
        await stage(preview.map((r) => (m.found ? { ...r, accountId: m.found.id } : r)), m.file, m.found ? [m.found] : []);
        mapper = null;
        redraw();
      }) }, `Review ${preview.length} rows`)));
}

const balanceText = (c) => (c.inverted ? 'The running balance shows money in and money out are swapped. Check the mapping.'
  : c.ok === c.total ? `Verified: all ${c.total} balance steps reconcile.`
    : `Only ${c.ok} of ${c.total} balance steps reconcile. Rows may be missing, misread or out of order.`);
function balanceNote(rows) {
  const c = csv.checkBalances(rows);
  return c && h('p', { class: `note ${c.ok === c.total ? 'good' : 'warn'}` }, balanceText(c));
}

/** Payslip fields and their check, shared by the page form and the dialog. */
function payslipFields(p = {}) {
  const input = (name, v) => h('input', { name, inputmode: 'decimal', value: toInput(v), required: true });
  return [field('Pay date', h('input', { type: 'date', name: 'date', value: p.date ?? today(), required: true })),
    field('Gross pay', input('gross', p.gross)), field('Deductions', input('deductions', p.deductions)), field('Net pay', input('net', p.net))];
}
function readPayslip(fd) {
  const [gross, deductions, net] = ['gross', 'deductions', 'net'].map((k) => {
    const a = parseAmount(fd.get(k));
    if (!a || a.cents < 0) throw new Error(`Enter a valid amount for ${k}.`);
    return a.cents;
  });
  if (!net) throw new Error('Net pay must be above zero.');
  if (gross - deductions !== net) throw new Error(`Gross minus deductions is ${formatNumber(gross - deductions)}, not ${formatNumber(net)}. Correct one of them.`);
  return { date: fd.get('date'), description: `Payslip ${fd.get('date').slice(0, 7)}`, cents: net, account: 'payslip', flags: [], payslip: { gross, deductions, net } };
}
const PAYSLIP_HINT = 'If the salary also appears in a bank statement within 10 days, it is counted once.';

async function payslipDialog(p, source) {
  const row = await dialog({
    title: 'Payslip', submit: 'Add to review',
    onSubmit: (fd) => { const r = readPayslip(fd); if (p.ytd) r.payslip.ytd = p.ytd; return r; },
    body: h('div', { class: 'stack' },
      p.net === null && h('p', { class: 'note warn' }, 'Some figures were not found. Fill them in from the payslip.'),
      payslipFields(p), h('p', { class: 'muted' }, PAYSLIP_HINT)),
  });
  if (row) await stage([row], source);
}

function payslipCard(go) {
  const error = h('p', { class: 'error', role: 'alert' });
  const form = h('form', { onsubmit: guard(async (e) => {
    e.preventDefault();
    error.textContent = '';
    let row;
    try { row = readPayslip(new FormData(form)); } catch (err) { error.textContent = err.message; return; }
    await stage([row], 'Manual entry');
    go('import');
  }) }, h('div', { class: 'form-grid' }, payslipFields()), error, h('p', { class: 'muted' }, PAYSLIP_HINT),
  h('div', { class: 'row' }, h('button', { type: 'submit' }, 'Add payslip to review'),
    h('button', { type: 'button', onclick: guard(async () => { await cashDialog(); go('import'); }) }, 'Cash or one-off entry')));
  return card('Manual entry', form);
}

/** Mappings are saved per bank format and normally applied automatically. */
function presetCard(data, go) {
  const all = Object.entries(data.presets);
  const names = all.map(([sig, m]) => [sig, m.name ?? sig.split('|').slice(1, 4).join(', ')]);
  return card('Bank presets', all.length ? field('Saved column mappings', select([['', mapper ? 'Apply a preset to this file' : 'Open a CSV to apply one'], ...names], '', (sig) => {
    if (!sig) return;
    const { name, ...map } = data.presets[sig];
    mapper.map = map;
    mapper.fromPreset = true;
    go('import');
  }, { disabled: !mapper })) : null,
  h('p', { class: 'muted' }, all.length ? 'A known bank format is recognised by its column headings, so you rarely need this.' : 'None yet. The first time you map a CSV, its layout is saved here and reused.'));
}

async function cashDialog() {
  const row = await dialog({
    title: 'Cash or one-off entry', submit: 'Add to review',
    body: h('div', { class: 'stack' },
      field('Date', h('input', { type: 'date', name: 'date', value: today(), required: true })),
      field('Description', h('input', { name: 'description', required: true, maxlength: 200 })),
      field('Amount', h('input', { name: 'amount', inputmode: 'decimal', required: true })),
      field('Direction', select([['out', 'Money out'], ['in', 'Money in']], 'out', null, { name: 'dir' })),
      field('Category', select([['', 'Detect from description'], ...categoryOptions()], '', null, { name: 'category' }))),
    onSubmit: (fd) => {
      const a = parseAmount(fd.get('amount'));
      if (!a?.cents) throw new Error('Enter a valid amount.');
      const cents = Math.abs(a.cents) * (fd.get('dir') === 'out' ? -1 : 1);
      return { date: fd.get('date'), description: fd.get('description').trim(), cents, account: 'cash', flags: [], ...(fd.get('category') ? { category: fd.get('category'), catSource: 'manual' } : {}) };
    },
  });
  if (row) await stage([row], 'Manual entry');
}

/** Duplicates that can still teach the ledger something: which card it was. */
function repairs(d) {
  const byId = new Map(d.transactions.map((t) => [t.id, t]));
  return d.draft.filter((r) => !r.include && r.matchId && (r.accountId || r.payslip?.ytd)).map((r) => [r, byId.get(r.matchId)]).filter(([r, t]) => t && (r.payslip ? !t.payslip?.ytd : !t.accountId || !t.payMonth));
}

/** One line per card or account found in the draft, so it can be corrected. */
function accountPicker(data, go) {
  const groups = new Map();
  for (const r of data.draft) {
    if (r.account !== 'card' && r.account !== 'bank') continue;
    const k = `${r.account}|${r.source}|${r.accountId ?? ''}`;
    (groups.get(k) ?? groups.set(k, []).get(k)).push(r);
  }
  if (!groups.size) return null;
  return h('div', { class: 'form-grid' }, [...groups.values()].map((list) => {
    const [{ account: kind, accountId, source }] = list;
    return field(`${list.length} rows from ${source}`, accountSelect(data, kind, accountId, guard(async (id) => {
      await store.update(() => { for (const r of list) { if (id) r.accountId = id; else delete r.accountId; } });
      go('import');
    }), go));
  }));
}

function stagingView(data, go) {
  let rows = data.draft;
  const cur = data.settings.currency;
  const cells = new Map();
  const summary = h('p', { class: 'summary', role: 'status' });
  const commit = h('button', { class: 'primary' }, 'Commit to Ledger');

  const refresh = () => {
    rows = data.draft;
    const marks = markDuplicates(rows, data.transactions);
    rows.forEach((r, i) => {
      r.dup = marks[i].dup;
      r.matchId = marks[i].matchId;
      if (isBad(r)) r.include = false;
      const c = cells.get(r.id);
      c.box.checked = r.include;
      c.box.disabled = isBad(r);
      c.cat.value = r.category;
      c.tr.className = r.include ? '' : 'off';
      const chips = r.flags.map((f) => h('span', { class: `chip ${FLAGS[f][1]}` }, FLAGS[f][0]));
      if (r.dup) chips.push(h('span', { class: `chip ${r.dup === 'ledger' ? 'bad' : 'warn'}` }, { ledger: 'Already in ledger', near: 'Already in ledger, will be updated', file: 'Repeated in file' }[r.dup]));
      c.flags.replaceChildren(...(chips.length ? chips : [h('span', { class: 'chip good' }, 'OK')]));
    });
    const on = rows.filter((r) => r.include);
    const sum = (g) => on.filter(g).reduce((a, r) => a + r.cents, 0);
    summary.textContent = `${on.length} of ${rows.length} rows selected. In ${formatMoney(sum((r) => r.cents > 0), cur)}, out ${formatMoney(-sum((r) => r.cents < 0), cur)}. `
      + `${rows.filter((r) => r.matchId).length} duplicates, ${rows.filter((r) => r.flags.length).length} need checking.`;
    const fixes = repairs(data).length;
    commit.textContent = !on.length && fixes ? `Update ${fixes} existing rows` : `Commit ${on.length} to Ledger`;
    commit.disabled = !on.length && !fixes;
  };
  const edit = (r, fn) => guard(async (e) => {
    fn(e.target);
    if (r.catSource !== 'manual' && r.cents) Object.assign(r, categorise(r, data.rules));
    refresh();
    await store.update(() => {});
  });
  const drop = (r, ...flags) => { r.flags = r.flags.filter((f) => !flags.includes(f)); };

  const body = rows.map((r) => {
    const c = {
      box: h('input', { type: 'checkbox', 'aria-label': 'Include row', onchange: edit(r, (t) => { r.include = t.checked; }) }),
      cat: select(categoryOptions(), r.category, null, { 'aria-label': 'Category', disabled: !!r.payslip }),
      flags: h('td'),
    };
    c.cat.addEventListener('change', edit(r, (t) => Object.assign(r, { category: t.value, catSource: 'manual' })));
    c.tr = h('tr', null, td(c.box),
      td(h('input', { type: 'date', 'aria-label': 'Date', value: r.date ?? '', onchange: edit(r, (t) => {
        const was = isBad(r);
        r.date = t.value || null;
        drop(r, 'bad-date', 'ambiguous-date', 'guessed-year', 'statement-date');
        if (!r.date) r.flags.push('bad-date'); else if (was && !isBad(r)) r.include = true;
      }) })),
      td(h('input', { class: 'wide', 'aria-label': 'Description', value: r.description, onchange: edit(r, (t) => {
        r.description = t.value.trim();
        drop(r, 'no-description');
        if (!r.description) r.flags.push('no-description');
      }) })),
      td(h('input', { class: 'amount', inputmode: 'text', 'aria-label': 'Amount, negative for money out', value: toInput(r.cents), disabled: !!r.payslip, onchange: edit(r, (t) => {
        const was = isBad(r);
        const a = parseAmount(t.value);
        r.cents = a?.cents ? (a.marker ? Math.abs(a.cents) * (a.marker === 'CR' ? 1 : -1) : a.cents) : null;
        drop(r, 'bad-amount', 'guessed-sign');
        if (!r.cents) r.flags.push('bad-amount'); else if (was && !isBad(r)) r.include = true;
        t.value = toInput(r.cents);
      }) })),
      td(c.cat), td(ACCOUNTS[r.account]), c.flags,
      td(h('button', { class: 'icon', 'aria-label': `Remove ${r.description}`, onclick: guard(async () => {
        c.tr.remove();
        await store.update((d) => { d.draft = d.draft.filter((x) => x.id !== r.id); });
        if (data.draft.length) refresh(); else go('import');
      }) }, '×')));
    cells.set(r.id, c);
    return c.tr;
  });
  refresh();

  commit.addEventListener('click', guard(async () => {
    const lost = rows.filter((r) => !r.include && !r.matchId).length;
    if (lost && !await confirmDialog('Leave rows out?', `${lost} unselected row${lost > 1 ? 's are' : ' is'} not a duplicate and will be discarded.`, 'Commit without them')) return;
    const { n, fixed } = await store.update((d) => {
      const fixes = repairs(d);
      for (const [r, t] of fixes) Object.assign(t, r.payslip ? { payslip: r.payslip } : { accountId: t.accountId ?? r.accountId }, r.payMonth ? { payMonth: r.payMonth } : {}, r.dup === 'near' ? { date: r.date, description: r.description } : {});
      const on = d.draft.filter((r) => r.include && !isBad(r));
      const at = new Date().toISOString();
      const batches = new Map();
      for (const r of on) {
        if (!batches.has(r.source)) batches.set(r.source, { id: crypto.randomUUID(), name: r.source, at, count: 0 });
        const b = batches.get(r.source);
        b.count++;
        const { id, date, description, cents, account, category, catSource, payslip, accountId, payMonth } = r;
        d.transactions.push({ id, date, description, cents, account, category, catSource, batch: b.id, ...(payslip ? { payslip } : {}), ...(accountId ? { accountId } : {}), ...(payMonth ? { payMonth } : {}) });
      }
      if (fixes.length) d.transactions = recategorise(d.transactions, d.rules).transactions;
      d.batches.push(...batches.values());
      d.draft = [];
      return { n: on.length, fixed: fixes.length };
    });
    notices = [];
    toast(`${n} transaction${n === 1 ? '' : 's'} committed.${fixed ? ` ${fixed} existing rows updated.` : ''}`);
    go('dashboard');
  }));

  return card('Review before saving',
    notices.map(([kind, text]) => h('p', { class: `note ${kind}` }, text)),
    h('p', { class: 'muted' }, 'Nothing here is in the ledger yet. Negative amounts are money out. This draft is kept encrypted if the app locks.'),
    accountPicker(data, go),
    summary,
    table(['', 'Date', 'Description', `Amount (${cur})`, 'Category', 'Source', 'Checks', ''], body, 'staging'),
    h('div', { class: 'row end sticky' },
      h('button', { onclick: guard(async () => {
        if (!await confirmDialog('Discard this draft?', 'The rows under review will be deleted. The ledger is not affected.', 'Discard')) return;
        await store.update((d) => { d.draft = []; });
        notices = [];
        go('import');
      }) }, 'Discard'),
      h('button', { onclick: guard(async () => {
        await store.update((d) => {
          for (const r of d.draft) {
            if (!r.cents || r.payslip) continue;
            r.cents = -r.cents;
            if (r.catSource !== 'manual') Object.assign(r, categorise(r, d.rules));
          }
        });
        go('import');
      }) }, 'Swap in/out'), commit));
}

export function render({ data, go }) {
  const pick = h('input', { type: 'file', accept: '.csv,.txt,.pdf,text/csv,application/pdf', class: 'visually-hidden', id: 'file', onchange: guard(async (e) => {
    const [file] = e.target.files;
    e.target.value = '';
    if (file) await handleFile(file, go);
  }) });
  const zone = h('label', { class: 'drop', for: 'file',
    ondragover: (e) => { e.preventDefault(); zone.classList.add('over'); },
    ondragleave: () => zone.classList.remove('over'),
    ondrop: guard(async (e) => {
      e.preventDefault();
      zone.classList.remove('over');
      const files = [...e.dataTransfer.files];
      if (files.length > 1) toast('One file at a time. Using the first.');
      if (files[0]) await handleFile(files[0], go);
    }) }, h('strong', null, 'Choose a CSV or PDF, or drop it here'), h('span', null, 'CSV is more reliable. The file is read on this device only.'));
  const types = [['bank', 'Bank statement'], ['card', 'Credit card statement'], ['payslip', 'Payslip']];
  const review = [mapper && mapperView(go), data.draft.length > 0 && stagingView(data, go)].filter(Boolean);
  return h('div', { class: 'stack' }, h('h1', null, 'Import'), h('div', { class: 'cols import' },
    h('div', { class: 'col' },
      card(null,
        h('fieldset', { class: 'segments' }, h('legend', null, 'Document type'), types.map(([v, label]) => h('label', null,
          h('input', { type: 'radio', name: 'doctype', value: v, checked: docType === v, onchange: () => { docType = v; } }), h('span', null, label)))),
        pick, zone),
      presetCard(data, go), payslipCard(go)),
    h('div', { class: 'col review' }, review.length ? review
      : h('section', { class: 'card empty only-wide' }, icon('import'), h('h2', null, 'Nothing to review'), h('p', { class: 'muted' }, 'Rows from a file or manual entry appear here for checking before they reach the ledger.')))));
}
