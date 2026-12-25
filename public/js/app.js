import { h, field, toast, guard } from './ui/dom.js';
import { MIN_PASSPHRASE } from './core/crypto.js';
import * as store from './store.js';
import * as dashboard from './ui/dashboard.js';
import * as importer from './ui/import.js';
import * as ledger from './ui/ledger.js';
import * as settings from './ui/settings.js';

const AUTO_LOCK_MS = 15 * 60 * 1000;
const root = document.getElementById('app');
const TABS = { dashboard: ['Dashboard', dashboard], import: ['Import', importer], ledger: ['Ledger', ledger], settings: ['Vault & Rules', settings] };
let tab = 'dashboard';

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
  root.replaceChildren(h('main', { class: 'lock card' }, h('h1', null, 'F1nanc3'),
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
  root.replaceChildren(
    h('header', null, h('strong', { class: 'brand' }, 'F1nanc3'),
      h('nav', { 'aria-label': 'Main' }, Object.entries(TABS).map(([k, [label]]) => h('button', { 'aria-current': k === tab ? 'page' : null, onclick: () => go(k) }, label))),
      h('button', { class: 'lock-btn', onclick: () => store.lock() }, 'Lock')),
    h('main', null, stale && tab !== 'settings' && h('p', { class: 'note warn' }, 'No backup in the last 30 days. If this browser clears its storage, the ledger is lost. ',
      h('button', { class: 'link', onclick: () => go('settings') }, 'Back up now')),
    TABS[tab][1].render({ data, go })));
  scrollTo(0, scroll);
}

function start() {
  go('dashboard');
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
  root.textContent = 'F1nanc3 does not run inside another page.';
} else if (!globalThis.isSecureContext || !crypto.subtle) {
  root.textContent = 'F1nanc3 needs HTTPS or localhost for encryption.';
} else {
  registerWorker().catch((e) => console.warn('Offline mode unavailable:', e.message));
  lockScreen().catch((e) => { root.textContent = `Storage unavailable: ${e.message}. Private browsing may block it.`; });
}
