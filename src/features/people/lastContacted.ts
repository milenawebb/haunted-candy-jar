/**
 * Pure rules for the optional "Last contacted" date on the Person forms. A
 * date ("yyyy-mm-dd", local) becomes a Last_Contact time: today means `now`,
 * an earlier day means local noon of that day. Takes `now` and never reads the
 * clock.
 */

/** Note on the history entry a "Last contacted" date creates. */
export const LAST_CONTACT_NOTE = 'Added as last contact';
export const LAST_CONTACTED_HELP = "Leave empty if you're starting fresh.";
export const LAST_CONTACTED_FUTURE = "That day hasn't happened yet. Pick today or earlier.";
export const LAST_CONTACTED_TOO_EARLY = 'You already logged a later contact. Pick that day or later.';
export const LAST_CONTACTED_KEEP = 'Your last contact stays. To remove one, delete it in History.';

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Local "yyyy-mm-dd" of a time. */
export function toDateValue(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local noon of a "yyyy-mm-dd" day, or null when it is not a real date. */
function noonOf(value: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d, 12);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return date.getTime();
}

export type LastContactedResult =
  | { kind: 'none' }
  | { kind: 'set'; at: number }
  | { kind: 'error'; message: string };

/**
 * The Last_Contact time for a date typed into the Add form. Empty means none.
 * A day after today (in local time) is an error.
 */
export function lastContactedFromDate(value: string, now: number): LastContactedResult {
  if (value.trim() === '') return { kind: 'none' };
  const noon = noonOf(value);
  if (noon === null) return { kind: 'error', message: LAST_CONTACTED_FUTURE };
  const today = toDateValue(now);
  if (value > today) return { kind: 'error', message: LAST_CONTACTED_FUTURE };
  return { kind: 'set', at: value === today ? now : Math.min(noon, now) };
}

/**
 * The same for the Edit form, where the field starts at the current
 * Last_Contact day. Unchanged or cleared means no change (history owns the
 * contacts, so clearing never deletes one); a day before the current one is
 * an error, because it would not become the Last_Contact.
 */
export function lastContactedEdit(
  value: string,
  current: number | null,
  now: number,
): LastContactedResult | { kind: 'keep'; note: string | null } {
  const currentDay = current === null ? '' : toDateValue(current);
  if (value.trim() === '') return { kind: 'keep', note: current === null ? null : LAST_CONTACTED_KEEP };
  if (value === currentDay) return { kind: 'keep', note: null };
  const r = lastContactedFromDate(value, now);
  if (r.kind !== 'set') return r;
  if (current !== null && value < currentDay) return { kind: 'error', message: LAST_CONTACTED_TOO_EARLY };
  return r;
}
