/**
 * Pure freshness score (Req 10.1 to 10.3): the share of Persons that are
 * Fresh, Dull or Spooky (not yet due), as a whole percent. Null when there are
 * no Persons, so the score can be hidden. Takes `now` and never reads the clock.
 */
import { personDecay } from '../people/personDecay';
import type { PersonCandy } from '../people/personTypes';

export function freshnessScore(persons: readonly PersonCandy[], now: number): number | null {
  if (persons.length === 0) return null;
  let fresh = 0;
  for (const p of persons) {
    const stage = personDecay(p, now);
    if (stage === 'Fresh' || stage === 'Dull' || stage === 'Spooky') fresh++;
  }
  return Math.round((100 * fresh) / persons.length);
}
