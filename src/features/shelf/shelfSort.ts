/**
 * Pure Shelf sorting and filtering (Req 7.3, 7.4). Takes `now` (the logical
 * clock) and never reads the real time.
 */
import type { Candy } from '../candy/candyTypes';
import { stageOf } from '../candy/stageOf';
import { taskOverdueKey } from '../desk/selectDesk';
import { nextCheckInAt, overdueRatio } from '../people/personDecay';
import type { DecayStage } from '../tasks/taskTypes';
import { displayName, normalize, searchCandies } from './searchIndex';

export type ShelfSort = 'overdue' | 'name' | 'nextCheckIn';
export type ShelfKind = 'all' | 'person' | 'task';

export interface ShelfFilter {
  /** Only this jar, or null for every jar. */
  jarId: string | null;
  /** Only candies with this tag (normalized), or null. Tasks have no tags. */
  tag: string | null;
  kind: ShelfKind;
  /** Only candies on the desk (due Persons, escaped Cursed Tasks, overflow). */
  onDesk: boolean;
}

export const NO_FILTER: Readonly<ShelfFilter> = { jarId: null, tag: null, kind: 'all', onDesk: false };

/** A Task's stand-in for the overdue ratio r, so Tasks and Persons sort together. */
const TASK_RATIO: Readonly<Record<DecayStage, number>> = {
  Fresh: 0.25,
  Dull: 0.65,
  Spooky: 0.9,
  Haunted: 1.25,
  Cursed: 2,
};

/** Higher is more overdue. Persons use r = elapsed / period; Tasks a fixed value per stage. */
export function overdueScore(c: Candy, now: number): number {
  return c.kind === 'person' ? overdueRatio(c, now) : TASK_RATIO[stageOf(c, now)];
}

/** When the candy next needs you: the next check-in for a Person, the due date (or age end) for a Task. */
export function nextCheckInKey(c: Candy): number {
  return c.kind === 'person' ? nextCheckInAt(c) : taskOverdueKey(c);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Name (accents and case folded), then id: the tie-break of every sort. */
function compareName(a: Candy, b: Candy): number {
  return compareText(normalize(displayName(a)), normalize(displayName(b))) || compareText(a.id, b.id);
}

/** A sorted copy. Most overdue first; name A to Z; next check-in soonest first. Ties by name, then id. */
export function sortCandies<T extends Candy>(candies: readonly T[], sort: ShelfSort, now: number): T[] {
  if (sort === 'name') return candies.slice().sort(compareName);
  const key = sort === 'overdue' ? (c: Candy) => -overdueScore(c, now) : nextCheckInKey;
  const keyed = candies.map((c) => ({ c, k: key(c) }));
  keyed.sort((a, b) => a.k - b.k || compareName(a.c, b.c));
  return keyed.map((x) => x.c);
}

/** Every tag in use, normalized, A to Z. */
export function allTags(candies: readonly Candy[]): string[] {
  const tags = new Set<string>();
  for (const c of candies) if (c.kind === 'person') for (const t of c.tags) tags.add(normalize(t));
  return [...tags].sort(compareText);
}

/** True when the candy passes every set filter. */
export function passesFilter(c: Candy, f: ShelfFilter, deskIds: ReadonlySet<string>): boolean {
  if (f.jarId !== null && c.jarId !== f.jarId) return false;
  if (f.kind !== 'all' && c.kind !== f.kind) return false;
  if (f.tag !== null && (c.kind !== 'person' || !c.tags.some((t) => normalize(t) === f.tag))) return false;
  if (f.onDesk && !deskIds.has(c.id)) return false;
  return true;
}

/** Search, then filters, then sort. The filters and the search combine by intersection. */
export function shelfView<T extends Candy>(
  candies: readonly T[],
  opts: { query: string; filter: ShelfFilter; sort: ShelfSort },
  now: number,
  deskIds: ReadonlySet<string>,
): T[] {
  const found = searchCandies(candies, opts.query).filter((c) => passesFilter(c, opts.filter, deskIds));
  return sortCandies(found, opts.sort, now);
}
