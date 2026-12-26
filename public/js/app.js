import { h, dialog, field, toast, guard } from './ui/dom.js';
import * as store from './store.js';
import * as updates from './ui/updates.js';
import { VERSION } from './version.js';
import * as dashboard from './ui/dashboard.js';
import * as importer from './ui/import.js';
import * as ledger from './ui/ledger.js';
import * as settings from './ui/settings.js';
import * as savings from './ui/savings.js';
import * as review from './ui/review.js';
import * as commitments from './ui/commitments.js';
import { icon } from './ui/icons.js';
import { addCash } from './ui/cash.js';

const AUTO_LOCK_MS = settings.AUTO_LOCK_MINUTES * 60 * 1000;
const wide = matchMedia('(min-width: 1024px)');
const root = document.getElementById('app');
// Bottom bar order: Dashboard sits in the notch. The sidebar lists it first.
const TABS = {
  import: { label: 'Import', icon: 'import', view: importer },
  ledger: { label: 'Ledger', icon: 'ledger', view: ledger },
  dashboard: { label: 'Dashboard', icon: 'dashboard', view: dashboard },
  commitments: { label: 'Plan', icon: 'commitments', view: commitments },
  settings: { label: 'Vault & Rules', icon: 'vault', view: settings },
};
const BAR = Object.keys(TABS);
/** Pages reached from another page. `under` is the tab shown as current. */
const PAGES = { ...TABS, review: { view: review, under: 'dashboard' }, savings: { view: savings, under: 'commitments' } };
const SIDEBAR = ['dashboard', 'import', 'ledger', 'commitments', 'settings'];
let tab = 'dashboard';

let tabButtons = {};
/** Real DOM order, so keyboard focus follows what is on screen. */
function orderNav() {
  const nav = document.querySelector('nav');
  if (!nav) return;
  const shown = wide.matches ? SIDEBAR : BAR;
  const current = shown.includes(tab) ? tab : PAGES[tab].under;
  for (const [k, el] of Object.entries(tabButtons)) {
    if (k === current) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
  }
  nav.append(...shown.map((k) => tabButtons[k]));
}

/* ---------- lock screen ---------- */
async function lockScreen() {
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = h('button', { class: 'primary', type: 'submit' }, 'Unlock');
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    error.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Unlocking…';
    try {
      await store.unlock(new FormData(form).get('pass'));
      start();
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = 'Unlock';
    }
  } }, field('Passphrase', h('input', { type: 'password', name: 'pass', autocomplete: 'current-password', required: true })), error, submit);
  root.replaceChildren(h('main', { class: 'lock card' }, icon('vault', 'hero'), h('h1', null, 'SafeVault Offline'), h('p', { class: 'muted' }, 'The vault is locked.'), form,
    h('div', { class: 'row' }, h('button', { class: 'link', onclick: guard(async () => { if (await settings.importBackup()) start(); }) }, 'Restore from backup'),
      h('button', { class: 'link', onclick: guard(settings.wipeDevice) }, 'Forgot passphrase: wipe')), h('small', { class: 'version' }, `Version ${VERSION}`)));
  form.elements.pass.focus();
}

async function open() {
  let direct;
  try { direct = await store.openDirectly(); } catch (e) {
    // Damaged data or a missing key. Never start an empty vault over it.
    root.replaceChildren(h('main', { class: 'lock card' }, h('h1', null, 'The vault could not be opened'), h('p', { class: 'error' }, e.message),
      h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => location.reload() }, 'Try again'),
        h('button', { onclick: guard(async () => { if (await settings.importBackup()) start(); }) }, 'Restore from backup'),
        h('button', { class: 'link', onclick: guard(settings.wipeDevice) }, 'Wipe and start again')), h('small', { class: 'version' }, `Version ${VERSION}`)));
    return;
  }
  if (direct) start(); else await lockScreen();
}

/** Asked once, for vaults from before the passphrase became optional. */
async function offerRemoval() {
  if (!store.state().settings.askPassphrase) return;
  const remove = await dialog({ title: 'Open without a passphrase?', submit: 'Remove passphrase', cancel: 'Keep it',
    body: h('p', null, 'The app will open straight away from now on. Anyone who can use this device will be able to see your finances, so keep a screen lock on it. You can add a passphrase again in Vault & Rules.') });
  await store.update((d) => { delete d.settings.askPassphrase; });
  if (!remove) return;
  await store.dropPassphrase();
  toast('Passphrase removed.');
  go(tab);
}

/* ---------- unlocked shell ---------- */
function go(name, filter) {
  if (filter) ledger.setFilter(filter);
  const scroll = name === tab ? scrollY : 0;
  tab = name;
  const data = store.state();
  const stale = data.transactions.length > 0 && (!data.settings.lastExport || Date.now() - Date.parse(data.settings.lastExport) > 30 * 86400000);
  tabButtons = Object.fromEntries(Object.entries(TABS).map(([k, t]) => [k, h('button', { 'data-tab': k, class: k === 'dashboard' ? 'center' : null, onclick: () => go(k) },
    h('span', { class: 'nav-icon' }, icon(t.icon), k === 'settings' && stale && h('i', { class: 'dot', title: 'Backup due' })),
    h('span', { class: 'nav-label' }, t.label))]));
  const locks = store.hasPassphrase();
  const lockButton = (cls) => (!locks ? h('button', { class: cls, title: 'Add a passphrase', onclick: () => go('settings') }, icon('unlock'), 'No passphrase') : h('button', { class: cls, title: 'Lock the vault now', 'aria-label': 'AES-GCM Encrypted. Lock vault', onclick: () => store.lock() }, icon('lock'), 'AES-GCM Encrypted'));
  root.replaceChildren(h('div', { class: 'shell' },
    h('div', { class: 'side' },
      h('header', null, h('div', { class: 'brand' }, 'SafeVault Offline'),
        h('div', { class: 'pills' }, h('span', { class: 'pill live' }, h('i'), 'DEVICE ONLY • 100% OFFLINE'), lockButton('pill'))),
      h('nav', { 'aria-label': 'Main' },
        h('div', { class: 'nav-bg', 'aria-hidden': 'true' }, h('span'),
          h('svg', { viewBox: '0 0 132 100', preserveAspectRatio: 'none' }, h('path', { class: 'nav-fill', d: 'M0,26C26,26 30,1 66,1S106,26 132,26V100H0Z' }), h('path', { class: 'nav-line', d: 'M0,26C26,26 30,1 66,1S106,26 132,26' })), h('span'))),
      h('div', { class: 'side-foot' }, lockButton('lock-side'), h('small', null, locks ? [h('kbd', null, 'Alt+L'), ' lock  '] : [h('kbd', null, 'Alt+C'), ' cash  '], h('kbd', null, 'Alt+1–5'), ' switch view'), h('small', { class: 'version' }, VERSION))),
    h('main', { class: `view-${name}` }, stale && name !== 'settings' && name !== 'dashboard' && h('p', { class: 'note warn' }, 'No backup in the last 30 days. ',
      h('button', { class: 'link', onclick: () => go('settings') }, 'Back up now')),
    PAGES[tab].view.render({ data, go, stale, wide: wide.matches })),
    (name === 'dashboard' || name === 'ledger') && h('button', { class: 'fab', onclick: guard(async () => { await addCash(); go(tab); }) }, icon('plus'), 'Cash')));
  orderNav();
  scrollTo(0, scroll);
}

function start() {
  go('dashboard');
  wide.addEventListener('change', () => {
    // Only the dashboard is rebuilt. Other views may hold half-typed input.
    if (tab === 'dashboard') go('dashboard'); else orderNav();
  });
  addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    const target = SIDEBAR[Number(e.code.replace('Digit', '')) - 1];
    if (!['KeyL', 'KeyC'].includes(e.code) && !target) return;
    e.preventDefault();
    if (target) go(target);
    else if (e.code === 'KeyC') guard(async () => { await addCash(); go(tab); })();
    else if (store.hasPassphrase()) store.lock();
  });
  // Wall-clock based: timers stop while a phone sleeps, timestamps do not.
  let last = Date.now();
  const check = () => { if (store.hasPassphrase() && Date.now() - last >= AUTO_LOCK_MS) { store.lock(); return true; } return false; };
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(e, () => { if (!check()) last = Date.now(); }, { passive: true, capture: true });
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5000);
  const wantsCash = new URLSearchParams(location.search).get('add') === 'cash';
  if (wantsCash) history.replaceState(null, '', location.pathname);
  guard(async () => { await offerRemoval(); if (wantsCash) { await addCash(); go(tab); } })();
}

store.onError((e) => toast(`Not saved: ${e.message}`, 'error'));

if (window.top !== window.self) {
  // frame-ancestors is not available in a <meta> policy, so refuse framing here.
  root.textContent = 'SafeVault Offline does not run inside another page.';
} else if (!globalThis.isSecureContext || !crypto.subtle) {
  root.textContent = 'SafeVault Offline needs HTTPS or localhost for encryption.';
} else {
  updates.init().catch((e) => console.warn('Offline mode unavailable:', e.message));
  open().catch((e) => { root.textContent = `Storage unavailable: ${e.message}. Private browsing may block it.`; });
}
