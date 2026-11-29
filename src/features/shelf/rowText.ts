/** Pure text for Shelf rows. Takes `now` and never reads the clock. */
import type { Candy } from '../candy/candyTypes';
import { nextCheckInAt } from '../people/personDecay';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole local days from `from` to `to` (calendar days, so a clock change never miscounts). */
export function dayDiff(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((db - da) / DAY_MS);
}

function span(days: number): string {
  if (days < 14) return days === 1 ? '1 day' : `${days} days`;
  if (days < 60) return `${Math.round(days / 7)} weeks`;
  const months = Math.round(days / 30);
  return months < 24 ? `${months} months` : `${Math.round(days / 365)} years`;
}

/** "today", "yesterday", "3 days ago", "2 weeks ago", ... */
export function agoText(at: number, now: number): string {
  const d = dayDiff(at, now);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${span(d)} ago`;
}

/** "today", "tomorrow", "in 3 days", ... and for a past time the same as agoText. */
export function whenText(at: number, now: number): string {
  const d = dayDiff(now, at);
  if (d < 0) return agoText(at, now);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  return `in ${span(d)}`;
}

/** The second line of a Person row: last contact and the next check-in. */
export function personMeta(c: Extract<Candy, { kind: 'person' }>, now: number): string {
  const last = c.lastContactAt === null ? 'No contact yet' : `Last contact ${agoText(c.lastContactAt, now)}`;
  const next = nextCheckInAt(c);
  const check = next <= now ? `check-in was due ${agoText(next, now)}` : `next check-in ${whenText(next, now)}`;
  return `${last}, ${check}`;
}
