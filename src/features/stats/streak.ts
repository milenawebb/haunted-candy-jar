/** Pure streak bookkeeping. Day keys are local calendar days (YYYY-MM-DD) of `now`. */
import type { Stats } from '../jars/jarTypes';

const pad = (n: number): string => String(n).padStart(2, '0');

/** Local day key of a timestamp. */
export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local day key of the calendar day before `ms` (a calendar step, not 24 h). */
export function previousDayKey(ms: number): string {
  const d = new Date(ms);
  const prev = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12);
  return dayKey(prev.getTime());
}

/**
 * Records a real Reached out. Called by the LOG_CONTACT reducer branch only.
 * Same day: unchanged. Previous day: streak + 1. Otherwise: streak = 1.
 */
export function recordContact(stats: Stats, now: number): Stats {
  const today = dayKey(now);
  if (stats.lastContactDay === today) return stats;
  const streak = stats.lastContactDay === previousDayKey(now) ? stats.streak + 1 : 1;
  return {
    streak,
    bestStreak: Math.max(stats.bestStreak, streak),
    lastContactDay: today,
  };
}
