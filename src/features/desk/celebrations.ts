/**
 * Pure celebrations: birthdays and anniversaries that fall on the local day
 * of `now`. Derived on every call and never stored. No clock, no side effects.
 */
import type { ImportantDateKind, PersonCandy } from '../people/personTypes';

export interface Celebration {
  /** Stable id `celebration:<personId>:<dateId>:<YYYY-MM-DD>`, also the layout seed. */
  id: string;
  personId: string;
  dateId: string;
  kind: ImportantDateKind;
  /** Short text cue shown on the candy, so color is never the only signal. */
  label: string;
  /** Years since `year` when the date has one (never negative), else null. */
  age: number | null;
}

/** Fallback text for a custom date with no label. */
export const CUSTOM_CELEBRATION_LABEL = 'Special day';

const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** Local calendar day of `now` as YYYY-MM-DD. */
export function localDayKey(now: number): string {
  const d = new Date(now);
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** True when a yearly month/day date falls on the given local day. Feb 29 uses Feb 28 in non-leap years. */
export function dateMatchesDay(
  date: { month: number; day: number },
  year: number,
  month: number,
  day: number,
): boolean {
  if (date.month === 2 && date.day === 29 && !isLeapYear(year)) {
    return month === 2 && day === 28;
  }
  return date.month === month && date.day === day;
}

function labelOf(kind: ImportantDateKind, label: string | undefined): string {
  if (kind === 'birthday') return 'Birthday';
  if (kind === 'home') return 'Anniversary';
  const text = (label ?? '').trim();
  return text.length > 0 ? text : CUSTOM_CELEBRATION_LABEL;
}

/** Text read for a celebration, for example "Mina Moonbeam, Birthday today, turns 30". */
export function celebrationLabel(c: Celebration, name: string): string {
  const age =
    c.age !== null && c.age > 0 ? (c.kind === 'birthday' ? `, turns ${c.age}` : `, ${c.age} years`) : '';
  return `${name}, ${c.label} today${age}`;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Celebrations for the local day of `now`, in a stable order (person name
 * without case, then person id, then date id).
 */
export function celebrationsOn(persons: readonly PersonCandy[], now: number): Celebration[] {
  const today = new Date(now);
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const day = today.getDate();
  const dayKey = localDayKey(now);
  const found: { name: string; celebration: Celebration }[] = [];
  for (const person of persons) {
    for (const date of person.importantDates) {
      if (!dateMatchesDay(date, year, month, day)) continue;
      found.push({
        name: person.name.toLowerCase(),
        celebration: {
          id: `celebration:${person.id}:${date.id}:${dayKey}`,
          personId: person.id,
          dateId: date.id,
          kind: date.kind,
          label: labelOf(date.kind, date.label),
          age: date.year !== undefined && year - date.year >= 0 ? year - date.year : null,
        },
      });
    }
  }
  found.sort(
    (a, b) =>
      compareText(a.name, b.name) ||
      compareText(a.celebration.personId, b.celebration.personId) ||
      compareText(a.celebration.dateId, b.celebration.dateId),
  );
  return found.map((f) => f.celebration);
}
