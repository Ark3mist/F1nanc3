import { daysBetween } from './dates.js';

// Duplicate identity = date + amount + description, in canonical form.
// The canonical string is used directly instead of a digest of it: it lives
// inside the encrypted vault, and it cannot collide.

export const normaliseDescription = (s) => String(s ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();

export const fingerprint = (t) => `${t.date}|${t.cents}|${normaliseDescription(t.description)}`;

/**
 * Mark staged rows that the ledger already holds. Counted, not just matched:
 * two identical RM 2.10 tolls on one day are both real, and if the ledger has
 * one of them only the first is a duplicate. The same purchase on two known
 * cards is two purchases.
 *
 * 'near' finds card rows saved by the first release, which stored the posting
 * date and sometimes extra text. matchId names the ledger row in both cases.
 */
export function markDuplicates(staged, ledger) {
  const pool = new Map();
  const entries = ledger.map((t) => ({ t }));
  for (const e of entries) {
    const k = fingerprint(e.t);
    (pool.get(k) ?? pool.set(k, []).get(k)).push(e);
  }
  const used = new Set();
  const seen = new Map();
  const out = staged.map((r) => {
    if (!r.date || r.cents == null) return { ...r, dup: null, matchId: null };
    const k = fingerprint(r);
    const free = (pool.get(k) ?? []).filter((e) => !used.has(e));
    const hit = free.find(({ t }) => t.accountId === r.accountId) ?? free.find(({ t }) => !t.accountId || !r.accountId);
    if (hit) used.add(hit);
    const own = `${k}|${r.accountId ?? ''}`;
    const n = seen.get(own) ?? 0;
    seen.set(own, n + 1);
    return { ...r, dup: hit ? 'ledger' : n > 0 ? 'file' : null, matchId: hit?.t.id ?? null };
  });
  // One salary a month: the same net pay in the same month is the same payslip,
  // whatever date was typed in.
  for (const r of out) {
    if (r.matchId || r.account !== 'payslip' || !r.date) continue;
    const hit = entries.find((e) => !used.has(e) && e.t.account === 'payslip' && e.t.cents === r.cents && e.t.date.slice(0, 7) === r.date.slice(0, 7));
    if (hit) { used.add(hit); r.dup = 'near'; r.matchId = hit.t.id; }
  }
  const old = entries.filter((e) => e.t.account === 'card' && !e.t.accountId && !used.has(e));
  if (old.length) {
    for (const r of out) {
      if (r.matchId || r.account !== 'card' || !r.accountId || !r.date || !r.cents) continue;
      const name = normaliseDescription(r.description);
      const hit = old.find((e) => !used.has(e) && ((t) => t.cents === r.cents && name && normaliseDescription(t.description).startsWith(name)
        && daysBetween(r.date, t.date) >= 0 && daysBetween(r.date, t.date) <= 10)(e.t));
      if (hit) { used.add(hit); r.dup = 'near'; r.matchId = hit.t.id; }
    }
  }
  return out;
}
