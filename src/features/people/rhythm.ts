/** Check-in Rhythm arithmetic. Pure: no clock, no side effects. */
import type { Rhythm } from './personTypes';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Returns the time one Rhythm after `anchor` (epoch ms).
 * Days and weeks are fixed 24 h units. Months use local calendar arithmetic:
 * the day of month is kept and clamped to the last day of the target month
 * (Jan 31 plus 1 month is Feb 28 or 29), and the time of day is kept.
 */
export function addRhythm(anchor: number, rhythm: Rhythm): number {
  if (rhythm.unit === 'day') return anchor + rhythm.n * DAY_MS;
  if (rhythm.unit === 'week') return anchor + rhythm.n * 7 * DAY_MS;

  const d = new Date(anchor);
  const targetFirst = new Date(d.getFullYear(), d.getMonth() + rhythm.n, 1);
  const year = targetFirst.getFullYear();
  const month = targetFirst.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const day = Math.min(d.getDate(), lastDay);
  return new Date(
    year,
    month,
    day,
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    d.getMilliseconds(),
  ).getTime();
}

/** Length of one Rhythm period in ms, counted from `anchor`. Always positive. */
export function periodOf(anchor: number, rhythm: Rhythm): number {
  return addRhythm(anchor, rhythm) - anchor;
}
