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
 * The streak to show at `now` (Req 10.7, 10.8). With no Persons the stored
 * streak is kept as is (there was nobody to contact). Otherwise it counts while
 * the last Reached out was today or yesterday, and is 0 once a whole local day
 * has passed without one. The best streak is never touched. Derived at read
 * time, so no timer or sweep is needed.
 */
export function currentStreak(stats: Stats, now: number, personCount: number): number {
  if (personCount === 0) return stats.streak;
  if (stats.lastContactDay === dayKey(now) || stats.lastContactDay === previousDayKey(now)) return stats.streak;
  return 0;
}

/** True when a Reached out was logged on the local day of `now` (a cleared day). */
export function clearedToday(stats: Stats, now: number): boolean {
  return stats.lastContactDay === dayKey(now);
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
