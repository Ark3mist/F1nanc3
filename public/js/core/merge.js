// Combining two copies of the vault, row by row.
//
// Every item has a key such as "transactions:<id>". `sync.stamps` holds when it
// was last changed by the user and `sync.deleted` when it was removed. Rules:
//   - an item on one side only is kept, unless the other side deleted it later
//   - an item changed on both sides takes the later change
//   - the same statement imported on both devices counts once
// Every choice depends only on the two copies, so the order does not matter.
import { markDuplicates } from './dedupe.js';
import { allCategories } from './custom.js';
import { recategorise } from './rules.js';

const LISTS = ['transactions', 'rules', 'batches', 'commitments', 'pots'];
const MAPS = ['accounts', 'presets'];
const SETTINGS = ['currency', 'cardMonth', 'discretionary']; // others belong to the device

const stable = (x) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));

/** A category set by a rule is derived, so it is not an edit of the row. */
function essence(key, v) {
  if (!key.startsWith('transactions:') || v.catSource === 'manual') return stable(v);
  const { category, catSource, ...rest } = v;
  return stable(rest);
}

function items(d) {
  const out = new Map();
  for (const k of LISTS) for (const x of d[k]) out.set(`${k}:${x.id}`, x);
  for (const k of MAPS) for (const [id, x] of Object.entries(d[k])) out.set(`${k}:${id}`, x);
  for (const name of d.settings.categories) out.set(`category:${name}`, name);
  for (const k of SETTINGS) out.set(`settings:${k}`, d.settings[k]);
  return out;
}

export const snapshot = (d) => new Map([...items(d)].map(([k, v]) => [k, essence(k, v)]));

/** Later than anything seen, so a device with a slow clock can still win. */
const tick = (sync, now) => Math.max(now, 1 + Math.max(0, ...Object.values(sync.stamps), ...Object.values(sync.deleted)));

/** Compare with the last snapshot and stamp what the user changed. */
export function track(before, d, now = Date.now()) {
  const after = snapshot(d);
  const changed = [...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k);
  const gone = [...before.keys()].filter((k) => !after.has(k));
  if (changed.length || gone.length) {
    const t = tick(d.sync, now);
    for (const k of changed) { d.sync.stamps[k] = t; delete d.sync.deleted[k]; }
    for (const k of gone) { d.sync.deleted[k] = t; delete d.sync.stamps[k]; }
  }
  return after;
}

/** Of two versions of one item, the one to keep. Same answer from both sides. */
function newer(key, a, ta, b, tb) {
  if (ta !== tb) return ta > tb;
  // Neither was stamped (from before merging existed): a manual choice wins.
  if (key.startsWith('transactions:') && (a.catSource === 'manual') !== (b.catSource === 'manual')) return a.catSource === 'manual';
  return stable(a) >= stable(b);
}

/**
 * @returns {{data: object, report: {added, updated, removed, duplicates, other}}}
 * `mine` keeps its draft, last export and other device settings.
 */
export function mergeVaults(mine, theirs) {
  const [A, B] = [items(mine), items(theirs)];
  const [sa, sb] = [mine.sync, theirs.sync];
  const stamps = {};
  const deleted = {};
  const kept = new Map();
  const report = { added: 0, updated: 0, removed: 0, duplicates: 0, other: 0 };
  const isRow = (k) => k.startsWith('transactions:');
  const count = (k, what) => { if (isRow(k)) report[what]++; else report.other++; };

  for (const k of new Set([...Object.keys(sa.deleted), ...Object.keys(sb.deleted)])) deleted[k] = Math.max(sa.deleted[k] ?? 0, sb.deleted[k] ?? 0);
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    const [a, b, ta, tb] = [A.get(k), B.get(k), sa.stamps[k] ?? 0, sb.stamps[k] ?? 0];
    const t = Math.max(a === undefined ? 0 : ta, b === undefined ? 0 : tb);
    if (k in deleted && deleted[k] >= t) { if (a !== undefined) count(k, 'removed'); continue; }
    delete deleted[k];
    if (t) stamps[k] = t;
    if (a === undefined) { kept.set(k, b); count(k, 'added'); } else if (b === undefined) kept.set(k, a);
    else {
      const mineWins = newer(k, a, ta, b, tb);
      const [win, lose] = mineWins ? [a, b] : [b, a];
      // The later version wins, but details only the other one has are kept.
      const both = isRow(k) ? { ...lose, ...win } : win;
      kept.set(k, both);
      if (essence(k, both) !== essence(k, a)) count(k, 'updated');
    }
  }

  const drop = (k, survivor) => {
    deleted[k] = Math.max(stamps[k] ?? 0, stamps[survivor] ?? 0, deleted[k] ?? 0);
    delete stamps[k];
    kept.delete(k);
  };
  const ofKind = (kind) => [...kept].filter(([k]) => k.startsWith(`${kind}:`));

  // Things typed in on both devices under different ids.
  const sameThing = {
    rules: (x) => x.pattern.trim().toUpperCase(),
    commitments: (x) => `${x.type}|${x.name.trim().toUpperCase()}|${x.cents}`,
    pots: (x) => x.name.trim().toUpperCase(),
    accounts: (x) => `${x.kind}|${x.label.trim().toUpperCase()}`,
  };
  const moved = new Map(); // account id -> the id that replaced it
  for (const [kind, name] of Object.entries(sameThing)) {
    const first = new Map();
    for (const [k, x] of ofKind(kind).sort(([p], [q]) => (p < q ? -1 : 1))) {
      const id = name(x);
      const other = first.get(id);
      if (!other) { first.set(id, k); continue; }
      const [win, lose] = newer(k, x, stamps[k] ?? 0, kept.get(other), stamps[other] ?? 0) ? [k, other] : [other, k];
      first.set(id, win);
      if (kind === 'accounts') moved.set(kept.get(lose).id, kept.get(win).id);
      drop(lose, win);
    }
  }
  const finalId = (id) => { let x = id; while (moved.has(x)) x = moved.get(x); return x; };
  if (moved.size) for (const [k, t] of ofKind('transactions')) if (moved.has(t.accountId)) kept.set(k, { ...t, accountId: finalId(t.accountId) });

  // The same statement imported separately. Rows known to both sides are
  // settled already, so only rows new to each other can be duplicates. Cash is
  // left alone: two equal cash payments are more likely real than repeated.
  const only = (has, not) => ofKind('transactions').filter(([k, t]) => has.has(k) && !not.has(k) && t.account !== 'cash').map(([, t]) => t)
    .sort((x, y) => (`${x.batch}|${x.id}` < `${y.batch}|${y.id}` ? -1 : 1));
  const [left, right] = [only(A, B), only(B, A)].sort((x, y) => ((x[0]?.batch ?? '') + (x[0]?.id ?? '') < (y[0]?.batch ?? '') + (y[0]?.id ?? '') ? -1 : 1));
  for (const { matchId, ...r } of markDuplicates(right, left)) {
    if (!matchId) continue;
    const [kl, kr] = [`transactions:${matchId}`, `transactions:${r.id}`];
    const [l, x] = [kept.get(kl), kept.get(kr)];
    // Whole imports stay together, so "Undo import" still removes one file.
    const keepLeft = `${l.batch}|${l.id}` < `${x.batch}|${x.id}`;
    const [win, lose] = keepLeft ? [kl, kr] : [kr, kl];
    const choice = newer('transactions:', l, stamps[kl] ?? 0, x, stamps[kr] ?? 0) ? l : x;
    kept.set(win, { ...kept.get(lose), ...kept.get(win), category: choice.category, catSource: choice.catSource });
    const latest = Math.max(stamps[kl] ?? 0, stamps[kr] ?? 0);
    report.added--; // one of the pair came from the other copy
    drop(lose, win);
    if (latest) stamps[win] = latest;
    report.duplicates++;
  }
  // An import whose rows were all duplicates has nothing left to undo.
  const live = new Set(ofKind('transactions').map(([, t]) => t.batch));
  for (const [k, b] of ofKind('batches')) if (!live.has(b.id) && (A.has(k) !== B.has(k))) drop(k, k);

  const list = (kind) => ofKind(kind).map(([, x]) => x);
  const map = (kind) => Object.fromEntries(ofKind(kind).map(([k, x]) => [k.slice(kind.length + 1), x]));
  const data = { ...mine, sync: { stamps, deleted }, settings: { ...mine.settings, categories: list('category').sort() } };
  for (const k of LISTS) data[k] = list(k);
  for (const k of MAPS) data[k] = map(k);
  for (const k of SETTINGS) data.settings[k] = kept.get(`settings:${k}`);
  data.batches.sort((x, y) => (x.at < y.at ? -1 : 1));
  data.transactions.sort((x, y) => (x.date + x.id < y.date + y.id ? -1 : 1));
  // A category in use on one device and removed on the other is brought back.
  for (const x of [...data.rules, ...data.transactions.filter((t) => t.catSource === 'manual')]) {
    if (!allCategories(data).includes(x.category)) data.settings.categories.push(x.category);
  }
  data.transactions = recategorise(data.transactions, data.rules).transactions;
  return { data: structuredClone(data), report };
}
