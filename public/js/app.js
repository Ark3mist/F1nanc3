import { h, field, toast, guard } from './ui/dom.js';
import { MIN_PASSPHRASE } from './core/crypto.js';
import * as store from './store.js';
import * as dashboard from './ui/dashboard.js';
import * as importer from './ui/import.js';
import * as ledger from './ui/ledger.js';
import * as settings from './ui/settings.js';
import * as savings from './ui/savings.js';
import * as review from './ui/review.js';
import * as commitments from './ui/commitments.js';
import { icon } from './ui/icons.js';

const AUTO_LOCK_MS = settings.AUTO_LOCK_MINUTES * 60 * 1000;
const wide = matchMedia('(min-width: 1024px)');
const root = document.getElementById('app');
// Bottom bar order: Dashboard sits in the notch. The sidebar lists it first.
const TABS = {
  import: { label: 'Import', icon: 'import', view: importer },
  ledger: { label: 'Ledger', icon: 'ledger', view: ledger },
  dashboard: { label: 'Dashboard', icon: 'dashboard', view: dashboard },
  commitments: { label: 'Commitments', icon: 'commitments', view: commitments },
  settings: { label: 'Vault & Rules', icon: 'vault', view: settings },
  // The bottom bar holds five. Phones reach this from the dashboard.
  savings: { label: 'Savings', icon: 'savings', view: savings, under: 'dashboard' },
};
const BAR = Object.keys(TABS).filter((k) => k !== 'savings');
/** Pages reached from another page. `under` is the tab shown as current. */
const PAGES = { ...TABS, review: { view: review, under: 'dashboard' } };
const SIDEBAR = ['dashboard', 'import', 'ledger', 'commitments', 'savings', 'settings'];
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
    if (!shown.includes(k)) el.remove();
  }
  nav.append(...shown.map((k) => tabButtons[k]));
}

/* ---------- lock screen ---------- */
async function lockScreen() {
  const exists = await store.exists();
  const error = h('p', { class: 'error', role: 'alert' });
  const input = (name, auto) => h('input', { type: 'password', name, autocomplete: auto, required: true, minlength: exists ? null : MIN_PASSPHRASE });
  const submit = h('button', { class: 'primary', type: 'submit' }, exists ? 'Unlock' : 'Create vault');
  const form = h('form', { class: 'stack', onsubmit: async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    error.textContent = '';
    if (!exists && fd.get('pass') !== fd.get('again')) { error.textContent = 'The passphrases do not match.'; return; }
    submit.disabled = true;
    submit.textContent = 'Deriving key…';
    try {
      await (exists ? store.unlock(fd.get('pass')) : store.create(fd.get('pass')));
      start();
    } catch (err) {
      error.textContent = err.message;
      submit.disabled = false;
      submit.textContent = exists ? 'Unlock' : 'Create vault';
    }
  } },
  field('Passphrase', input('pass', exists ? 'current-password' : 'new-password'), !exists && `At least ${MIN_PASSPHRASE} characters. Four or more random words work well.`),
  !exists && [field('Repeat passphrase', input('again', 'new-password')),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', required: true }), 'I understand that a lost passphrase cannot be recovered.')],
  error, submit);
  root.replaceChildren(h('main', { class: 'lock card' }, icon('vault', 'hero'), h('h1', null, 'SafeVault Offline'),
    h('p', { class: 'muted' }, exists ? 'The vault is locked.' : 'Create an encrypted vault. Your data stays on this device.'), form,
    h('div', { class: 'row' }, h('button', { class: 'link', onclick: guard(async () => { if (await settings.importBackup()) start(); }) }, 'Restore from backup'),
      exists && h('button', { class: 'link', onclick: guard(settings.wipeDevice) }, 'Forgot passphrase: wipe'))));
  form.elements.pass.focus();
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
  const lockButton = (cls) => h('button', { class: cls, title: 'Lock the vault now', 'aria-label': 'AES-GCM Encrypted. Lock vault', onclick: () => store.lock() }, icon('lock'), 'AES-GCM Encrypted');
  root.replaceChildren(h('div', { class: 'shell' },
    h('div', { class: 'side' },
      h('header', null, h('div', { class: 'brand' }, 'SafeVault Offline'),
        h('div', { class: 'pills' }, h('span', { class: 'pill live' }, h('i'), 'DEVICE ONLY • 100% OFFLINE'), lockButton('pill'))),
      h('nav', { 'aria-label': 'Main' },
        h('div', { class: 'nav-bg', 'aria-hidden': 'true' }, h('span'),
          h('svg', { viewBox: '0 0 132 100', preserveAspectRatio: 'none' }, h('path', { class: 'nav-fill', d: 'M0,26C26,26 30,1 66,1S106,26 132,26V100H0Z' }), h('path', { class: 'nav-line', d: 'M0,26C26,26 30,1 66,1S106,26 132,26' })), h('span'))),
      h('div', { class: 'side-foot' }, lockButton('lock-side'), h('small', null, h('kbd', null, 'Alt+L'), ' lock  ', h('kbd', null, 'Alt+1–6'), ' switch view'))),
    h('main', { class: `view-${name}` }, stale && name !== 'settings' && name !== 'dashboard' && h('p', { class: 'note warn' }, 'No backup in the last 30 days. ',
      h('button', { class: 'link', onclick: () => go('settings') }, 'Back up now')),
    PAGES[tab].view.render({ data, go, stale, wide: wide.matches }))));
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
    if (e.code !== 'KeyL' && !target) return;
    e.preventDefault();
    if (target) go(target); else store.lock();
  });
  // Wall-clock based: timers stop while a phone sleeps, timestamps do not.
  let last = Date.now();
  const check = () => { if (Date.now() - last >= AUTO_LOCK_MS) { store.lock(); return true; } return false; };
  for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove']) addEventListener(e, () => { if (!check()) last = Date.now(); }, { passive: true, capture: true });
  document.addEventListener('visibilitychange', check);
  setInterval(check, 5000);
}

store.onError((e) => toast(`Not saved: ${e.message}`, 'error'));

/* ---------- offline + controlled updates ---------- */
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const offer = (worker) => {
    if (!worker || !had || document.getElementById('update')) return;
    document.body.append(h('div', { id: 'update', role: 'status' }, 'A new version is ready. ', h('button', { onclick: async () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
      await store.flush();
      worker.postMessage('activate');
    } }, 'Update and lock')));
  };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w?.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
  });
}

if (window.top !== window.self) {
  // frame-ancestors is not available in a <meta> policy, so refuse framing here.
  root.textContent = 'SafeVault Offline does not run inside another page.';
} else if (!globalThis.isSecureContext || !crypto.subtle) {
  root.textContent = 'SafeVault Offline needs HTTPS or localhost for encryption.';
} else {
  registerWorker().catch((e) => console.warn('Offline mode unavailable:', e.message));
  lockScreen().catch((e) => { root.textContent = `Storage unavailable: ${e.message}. Private browsing may block it.`; });
}
