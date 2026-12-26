import { h, card, select, table, num, td, field, dialog, confirmDialog, toast, guard } from './dom.js';
import { CATEGORIES, NON_SPEND, BUILTIN_RULES, recategorise } from '../core/rules.js';
import { MIN_PASSPHRASE } from '../core/crypto.js';
import { allCategories, deleteCategory, ensureCategory, parseShortcut, remember, renameCategory } from '../core/custom.js';
import { label } from './categories.js';
import { renameAccount } from './accounts.js';
import { ruleDialog } from './ledger.js';
import { apply as applyUpdate, check as checkUpdate, onUpdate, updateLabel, updateState } from './updates.js';
import { RELEASES, VERSION } from '../version.js';
import * as store from '../store.js';

/** Shown here, enforced in app.js. */
export const AUTO_LOCK_MINUTES = 15;

const pw = (name, auto) => h('input', { type: 'password', name, autocomplete: auto, required: true });

export async function exportBackup() {
  let passphrase = '';
  if (!store.hasPassphrase()) {
    const choice = await dialog({ title: 'Export backup', submit: 'Export',
      body: h('div', { class: 'stack' }, field('Protect the file with a passphrase', h('input', { type: 'password', name: 'p', autocomplete: 'new-password' }), `Optional, at least ${MIN_PASSPHRASE} characters. You need it to restore the file.`),
        h('p', { class: 'note warn' }, 'If you leave this empty, anyone who gets the file can read your finances. Do not email it or put it in a shared folder.')),
      onSubmit: (fd) => { const p = fd.get('p'); if (p && p.length < MIN_PASSPHRASE) throw new Error(`Use at least ${MIN_PASSPHRASE} characters, or leave it empty.`); return { p }; } });
    if (!choice) return;
    passphrase = choice.p;
  }
  const env = await store.exportVault(passphrase);
  const name = `safevault-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(env)], name, { type: 'application/json' });
  // Installed iOS apps handle downloads poorly; the share sheet offers "Save to Files".
  if (navigator.standalone && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') throw e; toast('Backup was not saved.', 'error'); }
    return;
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  toast('Backup exported. Keep it somewhere other than this device.');
}

/** Works from the lock screen too, so a new device can be set up from a backup. */
export async function importBackup(currentCount) {
  const found = await dialog({
    title: 'Open a backup', submit: 'Check backup',
    body: h('div', { class: 'stack' }, field('Backup file', h('input', { type: 'file', name: 'file', accept: '.json,application/json', required: true })),
      field('Passphrase of that backup', h('input', { type: 'password', name: 'pass', autocomplete: 'off' }), 'Leave empty if the file has none.')),
    onSubmit: async (fd) => store.inspectBackup(await fd.get('file').text(), fd.get('pass')),
  });
  if (!found) return false;
  const when = new Date(found.env.savedAt).toLocaleString();
  const intro = h('p', null, `The backup from ${when} holds ${found.count} transactions.`);
  if (!currentCount) {
    if (!await confirmDialog('Restore this backup?', `The backup from ${when} holds ${found.count} transactions. It becomes the content of this app.`, 'Restore', false)) return false;
  } else {
    const plan = store.previewMerge(found);
    const { added, updated, removed, duplicates, other } = plan.report;
    const rows = (n, text) => n > 0 && h('li', null, `${n} ${n === 1 ? 'row' : 'rows'} ${text}`);
    const nothing = !added && !updated && !removed && !duplicates && !other;
    const option = (value, title, text, checked) => h('label', { class: 'option' }, h('input', { type: 'radio', name: 'how', value, checked }), h('span', null, h('strong', null, title), text));
    const how = await dialog({ title: 'Combine or replace?', submit: 'Continue', body: h('div', { class: 'stack' }, intro,
      option('merge', 'Combine with this device', h('ul', { class: 'notes' }, nothing ? h('li', null, 'Nothing new. Both are the same.') : [rows(added, 'added'), rows(updated, 'updated by a later edit'), rows(removed, 'removed, because they were deleted there'),
        rows(duplicates, 'found on both, counted once'), other > 0 && h('li', null, `${other} other changes, such as rules, categories or commitments`)]), true),
      option('replace', 'Replace this device', h('small', { class: 'block' }, `Deletes the ${currentCount} transactions here and uses the backup instead. This cannot be undone.`), false)),
    onSubmit: (fd) => fd.get('how') });
    if (!how) return false;
    if (how === 'merge') {
      await store.applyMerge(plan);
      toast(`Combined. ${store.state().transactions.length} transactions in total.`);
      return true;
    }
    if (!await confirmDialog('Replace everything here?', `The ${currentCount} transactions on this device will be deleted.`, 'Replace')) return false;
  }
  await store.restore(found);
  toast('Backup restored.');
  return true;
}

export async function wipeDevice() {
  const ok = await dialog({
    title: 'Wipe device data', submit: 'Wipe', danger: true,
    body: h('div', { class: 'stack' }, h('p', null, 'Deletes the vault from this browser. Without an exported backup, everything is gone.'),
      field('Type WIPE to confirm', h('input', { name: 'c', autocomplete: 'off', required: true }))),
    onSubmit: (fd) => { if (fd.get('c').trim() !== 'WIPE') throw new Error('Type WIPE in capitals.'); return true; },
  });
  if (!ok) return;
  await store.wipe();
  location.reload();
}

/** "SETEL = Petrol": makes the category if needed and remembers the merchant. */
function shortcut(again) {
  const error = h('p', { class: 'error', role: 'alert' });
  const input = h('input', { name: 'rule', 'aria-label': 'Merchant = category', placeholder: 'SETEL = Petrol', maxlength: 130, required: true });
  return h('form', { class: 'quick', onsubmit: guard(async (e) => {
    e.preventDefault();
    error.textContent = '';
    try {
      const { pattern, category } = parseShortcut(input.value);
      const r = await store.update((d) => { const c = ensureCategory(d, category, label); return { c, n: remember(d, pattern, c) }; });
      toast(`Remembered: ${pattern} is ${label(r.c)}. ${r.n} transaction${r.n === 1 ? '' : 's'} changed.`);
      again();
    } catch (err) { error.textContent = err.message; }
  }) }, h('div', { class: 'row' }, input, h('button', { type: 'submit', class: 'primary' }, 'Remember')), error);
}

function passphraseCard(again) {
  const pair = () => [field('New passphrase', pw('a', 'new-password'), `At least ${MIN_PASSPHRASE} characters. It cannot be recovered if you forget it.`), field('Repeat new passphrase', pw('b', 'new-password'))];
  const both = (fd) => { if (fd.get('a') !== fd.get('b')) throw new Error('The new passphrases do not match.'); return fd.get('a'); };
  const run = (title, submit, body, onSubmit, done) => guard(async () => { if (await dialog({ title, submit, body: h('div', { class: 'stack' }, body()), onSubmit: async (fd) => { await onSubmit(fd); return true; } })) { toast(done); again(); } });
  const old = () => field('Current passphrase', pw('old', 'current-password'));
  if (!store.hasPassphrase()) {
    return card('Passphrase', h('p', null, 'Off. The app opens straight away.'),
      h('p', { class: 'muted' }, 'Anyone who can use this device can see your finances. Add a passphrase before you share the device.'),
      h('div', { class: 'row' }, h('button', { onclick: run('Add passphrase', 'Add', pair, (fd) => store.setPassphrase(null, both(fd)), 'Passphrase added. Export a new backup now.') }, 'Add passphrase')));
  }
  return card('Passphrase', h('p', null, `On. Locks after ${AUTO_LOCK_MINUTES} minutes without activity.`), h('div', { class: 'row' },
    h('button', { onclick: () => store.lock() }, 'Lock vault now'),
    h('button', { onclick: run('Change passphrase', 'Change', () => [old(), pair(), h('p', { class: 'muted' }, 'Older backup files still open with the old passphrase. If it was exposed, delete them.')],
      (fd) => store.setPassphrase(fd.get('old'), both(fd)), 'Passphrase changed. Export a new backup now.') }, 'Change passphrase'),
    h('button', { onclick: run('Remove passphrase', 'Remove', () => [old(), h('p', { class: 'muted' }, 'Anyone who can use this device will be able to see your finances.')],
      (fd) => store.setPassphrase(fd.get('old'), null), 'Passphrase removed.') }, 'Remove passphrase')));
}

function versionCard() {
  const text = h('p', { role: 'status' });
  const button = h('button', { onclick: () => (updateState().status === 'ready' ? applyUpdate() : checkUpdate()) });
  const notes = h('ul', { class: 'notes' });
  const draw = ({ status, info }) => {
    const waiting = status === 'ready';
    text.textContent = { idle: `You have version ${VERSION}.`, checking: 'Checking…', current: `Version ${VERSION} is the latest. A release can take up to 10 minutes to appear.`,
      ready: `Version ${info?.version ?? 'new'} is ready. You have ${VERSION}.`, updating: 'Updating…', offline: 'You are offline. Connect to the internet to check.',
      failed: 'The update could not be downloaded and verified. Nothing was changed. Try again later.', unavailable: 'Updates are not available in this browser mode.' }[status];
    button.textContent = waiting ? updateLabel() : 'Check for updates';
    button.className = waiting ? 'primary' : '';
    button.disabled = status === 'checking' || status === 'updating';
    notes.replaceChildren(...(waiting ? info.notes : []).map((n) => h('li', null, n)));
  };
  const el = card('App version', text, notes, h('div', { class: 'row' }, button),
    h('details', null, h('summary', null, 'What changed'), RELEASES.map((r) => [h('p', null, h('strong', null, r.version)), h('ul', { class: 'notes' }, r.notes.map((n) => h('li', null, n)))])),
    h('p', { class: 'muted' }, 'Updates never install by themselves. Export a backup first.'));
  draw(updateState());
  onUpdate(el, draw);
  return el;
}

function categoryCard(data, again) {
  const ask = (title, value) => dialog({ title, submit: 'Save', body: field('Category name', h('input', { name: 'name', value, required: true, maxlength: 24 })), onSubmit: (fd) => fd.get('name').trim() });
  return card('Your categories', data.settings.categories.length ? table(['Name', { label: 'Rows', num: 1 }, ''], data.settings.categories.map((c) => h('tr', null, td(c), num(data.transactions.filter((t) => t.category === c).length),
    td(h('div', { class: 'row end-tight' },
      h('button', { class: 'small', 'aria-label': `Rename ${c}`, onclick: guard(async () => { const to = await ask('Rename category', c); if (to) { await store.update((d) => renameCategory(d, c, to, label)); again(); } }) }, 'Rename'),
      h('button', { class: 'small', 'aria-label': `Delete ${c}`, onclick: guard(async () => {
        if (!await confirmDialog('Delete category?', `${c} and its rules are removed. Its transactions go back to your other rules.`, 'Delete')) return;
        await store.update((d) => deleteCategory(d, c));
        again();
      }) }, 'Delete')))))) : h('p', { class: 'muted' }, 'None yet. Add your own, such as Petrol, Pets or Travel.'),
  h('div', { class: 'row' }, h('button', { onclick: guard(async () => { const name = await ask('Add category', ''); if (name) { await store.update((d) => ensureCategory(d, name, label)); again(); } }) }, 'Add category')));
}

export function render({ data, go }) {
  const again = () => go('settings');
  const persisted = h('span', null, 'checking');
  navigator.storage?.persisted?.().then((p) => {
    persisted.textContent = p ? 'Protected: the browser will not evict it automatically.' : 'Not protected: the browser may delete it under storage pressure. Install the app and keep backups.';
  });
  const last = data.settings.lastExport;
  const backup = card('Backup and other devices', h('p', null, `Last export: ${last ? new Date(last).toLocaleString() : 'never'}.`), h('p', { class: 'muted' }, 'Browser storage: ', persisted),
      store.canUndoMerge() && h('p', { class: 'note good' }, 'The last backup was combined with this device. ', h('button', { class: 'link', onclick: guard(async () => {
        if (!await confirmDialog('Undo the combine?', 'This device goes back to how it was just before. Changes made since then are lost too.', 'Undo')) return;
        await store.undoMerge();
        toast('Combine undone.');
        again();
      }) }, 'Undo'), ' until you close the app.'),
      h('details', null, h('summary', null, 'Use two devices'), h('ol', { class: 'notes' }, ['Export a backup on the first device.', 'On the second, choose Combine or restore, then Combine.', 'Export from the second and combine it on the first. Both are now the same.'].map((x) => h('li', null, x)))),
      h('div', { class: 'row end' }, h('button', { class: 'primary', onclick: guard(async () => { await exportBackup(); again(); }) }, 'Export backup'),
        h('button', { onclick: guard(async () => { if (await importBackup(data.transactions.length)) again(); }) }, 'Combine or restore')));
  backup.classList.add('first');
  return h('div', { class: 'stack' }, h('h1', null, 'Vault & Rules'), h('div', { class: 'cols settings' },
    h('div', { class: 'col' },
      card('Auto-tag rules', h('p', { class: 'muted' }, 'Your rules always beat the built-in ones. The longest match wins.'),
        shortcut(again),
        data.rules.length ? table(['Description contains', 'Category', ''], data.rules.map((r) => h('tr', null, td(r.pattern), td(label(r.category)), td(h('div', { class: 'row' },
          h('button', { onclick: guard(async () => { if (await ruleDialog({ rule: r })) again(); }) }, 'Edit'),
          h('button', { onclick: guard(async () => {
            await store.update((d) => { d.rules = d.rules.filter((x) => x.id !== r.id); d.transactions = recategorise(d.transactions, d.rules).transactions; });
            again();
          }) }, 'Delete')))))) : h('p', null, 'None yet.'),
        h('div', { class: 'row' }, h('button', { onclick: guard(async () => { if (await ruleDialog()) again(); }) }, 'Add rule'),
          h('button', { onclick: guard(async () => {
            const n = await store.update((d) => { const r = recategorise(d.transactions, d.rules); d.transactions = r.transactions; return r.changed; });
            toast(`${n} transactions recategorised.`);
          }) }, 'Re-run all rules')),
        h('details', null, h('summary', null, `Built-in keywords (${BUILTIN_RULES.length})`),
          CATEGORIES.map((c) => { const w = BUILTIN_RULES.filter((r) => r.category === c); return w.length > 0 && h('p', null, h('strong', null, `${label(c)}: `), [...new Set(w.map((r) => r.pattern))].join(', ')); }))),
      Object.keys(data.accounts).length > 0 && card('Cards and accounts', table(['Name', { label: 'Rows', num: 1 }, ''], Object.values(data.accounts).map((a) => h('tr', null,
        td(a.label), num(data.transactions.filter((t) => t.accountId === a.id).length),
        td(h('button', { onclick: guard(async () => { if (await renameAccount(a)) again(); }) }, 'Edit'))))),
      h('p', { class: 'muted' }, 'Only the last four digits of a number are stored.')),
      data.batches.length > 0 && card('Import history', table(['File', 'Imported', { label: 'Rows', num: 1 }, ''], [...data.batches].reverse().map((b) => {
        const live = data.transactions.filter((t) => t.batch === b.id).length;
        return h('tr', null, td(b.name), td(new Date(b.at).toLocaleDateString()), num(live), td(h('button', { onclick: guard(async () => {
          if (!await confirmDialog('Undo this import?', `Removes ${live} transactions that came from ${b.name}.`, 'Undo import')) return;
          await store.update((d) => { d.transactions = d.transactions.filter((t) => t.batch !== b.id); d.batches = d.batches.filter((x) => x.id !== b.id); });
          again();
        }) }, 'Undo')));
      })))),
    h('div', { class: 'col' },
      card('Preferences', h('div', { class: 'form-grid' },
        field('Appearance', select([['day', 'Day'], ['night', 'Night'], ['auto', 'Same as device']], globalThis.appTheme.get(), (v) => globalThis.appTheme.set(v)), 'Kept on this device only.'),
        field('Currency symbol', h('input', { value: data.settings.currency, maxlength: 5, onchange: guard(async (e) => {
          const v = e.target.value.trim() || 'MYR';
          await store.update((d) => { d.settings.currency = v; });
          again();
        }) }), 'Label only. Amounts are not converted.'),
        field('Count card spending', select([['due', 'In the month the bill is due'], ['purchase', 'On the purchase date']], data.settings.cardMonth, guard(async (v) => { await store.update((d) => { d.settings.cardMonth = v; }); again(); })), 'The first shows what this month’s pay must cover.')),
      h('fieldset', { class: 'checks' }, h('legend', null, 'Discretionary categories, used for cut targets'),
        allCategories(data).filter((c) => !NON_SPEND.has(c)).map((c) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: data.settings.discretionary.includes(c), onchange: guard((e) => store.update((d) => {
          const s = new Set(d.settings.discretionary);
          if (e.target.checked) s.add(c); else s.delete(c);
          d.settings.discretionary = [...s];
        })) }), label(c))))),
      categoryCard(data, again),
      versionCard(),
      passphraseCard(again),
      backup,
      card('Danger zone', h('button', { class: 'danger', onclick: guard(wipeDevice) }, 'Wipe device data')))));
}
