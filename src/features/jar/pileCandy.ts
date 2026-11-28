/** What the jar pile draws: a Task or a Person. Pure types and helpers. */
import type { PersonCandy } from '../people/personTypes';
import type { Task } from '../tasks/taskTypes';

export type PileCandy = Task | PersonCandy;

/** A candy that is still in the jar. Only a completed Task is not live (Persons never complete). */
export function isLiveCandy(c: PileCandy): boolean {
  return !('completedAt' in c) || c.completedAt === null;
}
