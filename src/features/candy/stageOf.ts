/** Pure dispatcher: the decay stage of any Candy at logical time `now`. */
import type { DecayStage, Task } from '../tasks/taskTypes';
import { decayFunction } from '../tasks/decayFunction';
import { personDecay } from '../people/personDecay';
import type { Candy } from './candyTypes';

/**
 * Adapter for callers that still hold a plain v1 Task (no `kind` tag): a value
 * without `kind` is a Task. Only a value tagged 'person' uses personDecay.
 */
export function stageOf(c: Candy | Task, now: number): DecayStage {
  return 'kind' in c && c.kind === 'person' ? personDecay(c, now) : decayFunction(c, now);
}
