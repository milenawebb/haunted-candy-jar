/** Pure helpers for a Person's contact history. No clock, no side effects. */
import { HISTORY_LIMIT, type ContactEntry } from './personTypes';

export { HISTORY_LIMIT };

/** Newest logged contact (any type except a plain note), or null. Ties go to the later entry. */
export function newestLogged(history: readonly ContactEntry[]): ContactEntry | null {
  let best: ContactEntry | null = null;
  for (const e of history) {
    if (e.type === 'note') continue;
    if (best === null || e.at >= best.at) best = e;
  }
  return best;
}

/** Last_Contact derived from a history: the newest logged contact time, or null. */
export function recomputeLast(history: readonly ContactEntry[]): number | null {
  return newestLogged(history)?.at ?? null;
}

/**
 * Keeps the newest `limit` entries and drops the oldest (by time, then by
 * position). The kept entries stay in their original order. This only
 * shortens the list: callers never derive Last_Contact from it.
 */
export function trimHistory(
  history: readonly ContactEntry[],
  limit: number = HISTORY_LIMIT,
): ContactEntry[] {
  const excess = history.length - limit;
  if (excess <= 0) return history.slice();
  const order = history
    .map((e, i) => ({ at: e.at, i }))
    .sort((a, b) => a.at - b.at || a.i - b.i);
  const drop = new Set(order.slice(0, excess).map((o) => o.i));
  return history.filter((_, i) => !drop.has(i));
}

/**
 * Inserts one entry in time order (oldest first; after any entry at the same
 * time) and trims to the limit. For back-dated entries such as a "Last
 * contacted" date typed into a form.
 */
export function insertEntry(
  history: readonly ContactEntry[],
  entry: ContactEntry,
  limit: number = HISTORY_LIMIT,
): ContactEntry[] {
  const at = history.findIndex((e) => e.at > entry.at);
  const next = history.slice();
  next.splice(at < 0 ? next.length : at, 0, entry);
  return trimHistory(next, limit);
}

/** Appends one entry (oldest first storage) and trims to the limit. */
export function appendEntry(
  history: readonly ContactEntry[],
  entry: ContactEntry,
  limit: number = HISTORY_LIMIT,
): ContactEntry[] {
  return trimHistory([...history, entry], limit);
}
