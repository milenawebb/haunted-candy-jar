/** Pure dispatcher: the decay stage of any Candy at logical time `now`. */
import type { DecayStage } from '../tasks/taskTypes';
import { decayFunction } from '../tasks/decayFunction';
import { personDecay } from '../people/personDecay';
import type { Candy } from './candyTypes';

export function stageOf(c: Candy, now: number): DecayStage {
  return c.kind === 'task' ? decayFunction(c, now) : personDecay(c, now);
}
