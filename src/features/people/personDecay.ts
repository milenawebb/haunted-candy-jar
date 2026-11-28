/** Pure decay for Persons: time since last contact versus the Rhythm. */
import type { DecayStage } from '../tasks/taskTypes';
import type { PersonCandy } from './personTypes';
import { addRhythm, periodOf } from './rhythm';

/** Anchor is the last logged contact, or creation time when none exists. */
function anchorOf(p: PersonCandy): number {
  return p.lastContactAt ?? p.createdAt;
}

export function elapsedAndPeriod(
  p: PersonCandy,
  now: number,
): { elapsed: number; period: number } {
  const anchor = anchorOf(p);
  return { elapsed: now - anchor, period: periodOf(anchor, p.rhythm) };
}

/** Float ratio elapsed / period. For ordering only, never for thresholds. */
export function overdueRatio(p: PersonCandy, now: number): number {
  const { elapsed, period } = elapsedAndPeriod(p, now);
  return elapsed / period;
}

/** When the next check-in is due. */
export function nextCheckInAt(p: PersonCandy): number {
  return addRhythm(anchorOf(p), p.rhythm);
}

/**
 * Stage from r = elapsed / period, using integer cross-multiplication so the
 * boundaries 0.5, 0.8, 1.0, and 1.5 are exact:
 *   Fresh r < 0.5, Dull r < 0.8, Spooky r < 1.0, Haunted r <= 1.5, Cursed above.
 * A negative elapsed (anchor in the future) is Fresh.
 */
export function personDecay(p: PersonCandy, now: number): DecayStage {
  const { elapsed, period } = elapsedAndPeriod(p, now);
  if (2 * elapsed < period) return 'Fresh';
  if (5 * elapsed < 4 * period) return 'Dull';
  if (elapsed < period) return 'Spooky';
  if (2 * elapsed <= 3 * period) return 'Haunted';
  return 'Cursed';
}
