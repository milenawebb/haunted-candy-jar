/**
 * Pure desk selection: the single source of truth for who is on the desk.
 * Takes `now` (the logical clock) and never reads the real time.
 */
import type { Candy, PersonCandy, TaskCandy } from '../candy/candyTypes';
import { stageOf } from '../candy/stageOf';
import { JAR_CAPACITY } from '../jar/jarGeometry';
import { ALL_JARS_ID, type Jar, type Settings } from '../jars/jarTypes';
import { overdueRatio } from '../people/personDecay';
import { celebrationsOn, type Celebration } from './celebrations';

/** Most Cursed Tasks that escape to the desk. Separate from the Desk_Cap. */
export const CURSED_TASK_CAP = 3;

export const DESK_CAP_MIN = 1;
export const DESK_CAP_MAX = 20;
export const DESK_CAP_DEFAULT = 5;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface DeskSelection {
  /** Haunted or Cursed, not snoozed, top `deskCap` by ratio descending, then name ascending. */
  personDesk: PersonCandy[];
  /**
   * At most CURSED_TASK_CAP Haunted or Cursed Tasks (the name is historical). Cursed first, then
   * Haunted, each most overdue first, then createdAt, then id.
   */
  cursedTasks: TaskCandy[];
  /** Derived for the local day of `now`. They never count toward a cap. */
  celebrations: Celebration[];
  /** Per jar id: candies beyond the jar capacity once desk-bound ones are removed. */
  overflow: Record<string, Candy[]>;
  /** The Person_Desk_Count: personDesk.length. */
  personDueCount: number;
}

/**
 * Local midnight that starts the day after `now`. A snooze lasts until then,
 * and selectDesk checks `snoozedUntil > now`, so every snooze clears at
 * midnight with no timer (Req 5.13, 5.14). Uses the calendar, so a 23 or 25
 * hour day around a clock change still ends at midnight.
 */
export function startOfNextLocalDay(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
}

/** True for a whole number from DESK_CAP_MIN to DESK_CAP_MAX (Req 5.3). */
export function isValidDeskCap(cap: unknown): cap is number {
  return typeof cap === 'number' && Number.isInteger(cap) && cap >= DESK_CAP_MIN && cap <= DESK_CAP_MAX;
}

/** A usable cap: a whole number from 1 to 20, the default for anything else. */
export function clampDeskCap(cap: number): number {
  if (!Number.isFinite(cap)) return DESK_CAP_DEFAULT;
  return Math.min(DESK_CAP_MAX, Math.max(DESK_CAP_MIN, Math.floor(cap)));
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Name without case, then id, so the order is total and stable. */
function comparePersonName(a: PersonCandy, b: PersonCandy): number {
  return compareText(a.name.toLowerCase(), b.name.toLowerCase()) || compareText(a.id, b.id);
}

/**
 * How early a Task ran out of time: its due date, or when it turns 21 days
 * old when it has none. Earlier means more overdue. The Shelf "next check-in"
 * sort uses the same key.
 */
export function taskOverdueKey(task: { dueDate: number | null; createdAt: number }): number {
  return task.dueDate ?? task.createdAt + 21 * DAY_MS;
}

/** Oldest first, ties by id. */
function compareAge(a: Candy, b: Candy): number {
  return a.createdAt - b.createdAt || compareText(a.id, b.id);
}

/**
 * Splits one jar's non-desk candies into those that stay (the oldest
 * `capacity`) and the overflow. Pure and shared with the pile layout.
 */
export function splitByCapacity<T extends { id: string; createdAt: number }>(
  candies: readonly T[],
  capacity: number = JAR_CAPACITY,
): { inJar: T[]; overflow: T[] } {
  const sorted = candies
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt || compareText(a.id, b.id));
  return { inJar: sorted.slice(0, capacity), overflow: sorted.slice(capacity) };
}

/**
 * The desk for the jar being looked at. On "All jars" (or no jar) it is the whole desk. On one
 * jar it holds only that jar's due people, Cursed tasks and gifts, with the caps applied to that
 * jar alone. `selectDesk` itself stays the whole-app answer (the badge reads that one).
 */
export function selectDeskForView(
  candies: readonly Candy[],
  jars: readonly Jar[],
  settings: Pick<Settings, 'deskCap'>,
  now: number,
  shown: string | null,
): DeskSelection {
  if (shown === null || shown === ALL_JARS_ID) return selectDesk(candies, jars, settings, now);
  return selectDesk(
    candies.filter((c) => c.jarId === shown),
    jars,
    settings,
    now,
  );
}

export function selectDesk(
  candies: readonly Candy[],
  jars: readonly Jar[],
  settings: Pick<Settings, 'deskCap'>,
  now: number,
): DeskSelection {
  const persons: PersonCandy[] = [];
  const tasks: TaskCandy[] = [];
  for (const c of candies) {
    if (c.kind === 'person') persons.push(c);
    else tasks.push(c);
  }

  // Persons: due (Haunted or Cursed) and not snoozed, most overdue first.
  const personDesk = persons
    .filter((p) => {
      const stage = stageOf(p, now);
      return (stage === 'Haunted' || stage === 'Cursed') && !(p.snoozedUntil !== null && p.snoozedUntil > now);
    })
    .map((p) => ({ p, r: overdueRatio(p, now) }))
    .sort((a, b) => b.r - a.r || comparePersonName(a.p, b.p))
    .slice(0, clampDeskCap(settings.deskCap))
    .map((x) => x.p);

  // Haunted and Cursed Tasks: a separate cap, so they never crowd out a Person.
  // Cursed ones come first, then Haunted, each most overdue first.
  const cursedTasks = tasks
    .map((t) => ({ t, cursed: stageOf(t, now) === 'Cursed', haunted: stageOf(t, now) === 'Haunted' }))
    .filter((x) => x.cursed || x.haunted)
    .sort(
      (a, b) =>
        Number(b.cursed) - Number(a.cursed) ||
        taskOverdueKey(a.t) - taskOverdueKey(b.t) ||
        a.t.createdAt - b.t.createdAt ||
        compareText(a.t.id, b.t.id),
    )
    .slice(0, CURSED_TASK_CAP)
    .map((x) => x.t);

  // Overflow per jar, after the desk-bound candies leave.
  const deskIds = new Set<string>([...personDesk, ...cursedTasks].map((c) => c.id));
  const byJar = new Map<string, Candy[]>(jars.map((j) => [j.id, []]));
  for (const c of candies) {
    if (deskIds.has(c.id)) continue;
    const list = byJar.get(c.jarId);
    if (list) list.push(c);
    else byJar.set(c.jarId, [c]);
  }
  const overflow: Record<string, Candy[]> = {};
  for (const [jarId, list] of byJar) overflow[jarId] = list.sort(compareAge).slice(JAR_CAPACITY);

  return {
    personDesk,
    cursedTasks,
    celebrations: celebrationsOn(persons, now),
    overflow,
    personDueCount: personDesk.length,
  };
}
