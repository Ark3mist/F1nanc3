// Update centre. New versions are downloaded and verified by the service
// worker, then wait here until the user accepts them.
import { h, toast } from './dom.js';
import * as store from '../store.js';

let reg = null;
let state = { status: 'idle', info: null }; // idle | checking | current | ready | updating | offline | failed | unavailable
const listeners = new Set();
const set = (x) => { state = { ...state, ...x }; for (const fn of listeners) fn(state); };
export const updateState = () => state;
/** Listeners belong to elements, and are dropped once the element is gone. */
export function onUpdate(el, fn) {
  const run = (s) => { if (el.isConnected) fn(s); else listeners.delete(run); };
  listeners.add(run);
}

/** Ask the waiting worker what it is, before it takes over. */
const describe = (worker) => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  const timer = setTimeout(() => resolve({ version: null, notes: [] }), 1500);
  port1.onmessage = (e) => { clearTimeout(timer); resolve(e.data); };
  worker.postMessage('describe', [port2]);
});

const settled = (worker) => new Promise((resolve) => {
  const done = () => { if (worker.state !== 'installing') resolve(worker.state); };
  worker.addEventListener('statechange', done);
  done();
});

/** Without a passphrase there is nothing to lock. */
export const updateLabel = () => (store.hasPassphrase() ? 'Update and lock' : 'Update now');

async function ready() {
  if (!reg.waiting || !reg.active) return false;
  set({ status: 'ready', info: await describe(reg.waiting) });
  banner();
  return true;
}

export async function check() {
  if (!reg) { set({ status: 'unavailable' }); return; }
  set({ status: 'checking' });
  try { await reg.update(); } catch { if (!await ready()) set({ status: navigator.onLine ? 'failed' : 'offline' }); return; }
  const result = reg.installing ? await settled(reg.installing) : null;
  if (await ready()) return;
  set({ status: result === 'redundant' ? 'failed' : 'current' });
}

export async function apply() {
  if (!reg?.waiting) { await check(); return; }
  set({ status: 'updating' });
  await store.flush();
  reg.waiting.postMessage('activate');
  setTimeout(() => { if (state.status === 'updating') { set({ status: 'ready' }); toast('The update did not start. Close every SafeVault tab and open it again.', 'error'); } }, 10000);
}

function banner() {
  if (document.getElementById('update')) return;
  const { version, notes } = state.info;
  const el = h('div', { id: 'update', role: 'status' }, h('strong', null, version ? `Version ${version} is ready` : 'A new version is ready'),
    notes.length > 0 && h('p', null, notes.join('. '), '.'),
    h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => { el.remove(); apply(); } }, updateLabel()), h('button', { onclick: () => el.remove() }, 'Later')));
  document.body.append(el);
}

export async function init() {
  if (!('serviceWorker' in navigator)) return;
  // On a first visit the worker also takes control. That is not an update.
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', async () => { if (had) { await store.flush(); location.reload(); } });
  reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  await ready();
  reg.addEventListener('updatefound', async () => {
    if (state.status === 'checking' || !reg.active) return; // check() reports it
    await settled(reg.installing);
    await ready();
  });
}
