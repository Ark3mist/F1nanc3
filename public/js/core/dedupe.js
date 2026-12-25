// Duplicate identity = date + amount + description, in canonical form.
// The canonical string is used directly instead of a digest of it: it lives
// inside the encrypted vault, and it cannot collide.

export const normaliseDescription = (s) => String(s ?? '').normalize('NFKC').toUpperCase().replace(/\s+/g, ' ').trim();

export const fingerprint = (t) => `${t.date}|${t.cents}|${normaliseDescription(t.description)}`;

/**
 * Mark staged rows that the ledger already holds. Counted, not just matched:
 * two identical RM 2.10 tolls on one day are both real, and if the ledger has
 * one of them only the first is a duplicate.
 */
export function markDuplicates(staged, ledger) {
  const have = new Map();
  for (const t of ledger) {
    const k = fingerprint(t);
    have.set(k, (have.get(k) ?? 0) + 1);
  }
  const seen = new Map();
  return staged.map((r) => {
    if (!r.date || r.cents == null) return { ...r, dup: null };
    const k = fingerprint(r);
    const n = seen.get(k) ?? 0;
    seen.set(k, n + 1);
    const inLedger = n < (have.get(k) ?? 0);
    return { ...r, dup: inLedger ? 'ledger' : n > 0 ? 'file' : null };
  });
}
