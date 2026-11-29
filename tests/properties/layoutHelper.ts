import type { Candy, TaskCandy } from '../../src/features/candy/candyTypes'
import { selectDesk, type DeskSelection } from '../../src/features/desk/selectDesk'
import { DEFAULT_JAR_IDS, DEFAULT_JARS, DEFAULT_SETTINGS } from '../../src/features/jars/jarTypes'
import {
  layoutPile,
  partitionJar,
  type PileEntry,
} from '../../src/features/jar/jarPileLayout'
import type { PileCandy } from '../../src/features/jar/pileCandy'

/** Tags plain Tasks as To-dos candies. Persons pass through. */
export function asCandies(items: readonly PileCandy[]): Candy[] {
  return items.map((c): Candy =>
    'kind' in c ? c : ({ ...c, kind: 'task', jarId: DEFAULT_JAR_IDS.todos } as TaskCandy),
  )
}

/**
 * The desk for these candies at `now`. Without `now` it is time zero, when
 * nothing built from a recent timestamp is due, so the jar only fills and
 * overflows (the old "no clock" behavior).
 */
export function selectionAt(
  items: readonly PileCandy[],
  now = 0,
  deskCap = DEFAULT_SETTINGS.deskCap,
): DeskSelection {
  return selectDesk(asCandies(items), DEFAULT_JARS, { deskCap }, now)
}

/** layoutPile for the single-jar view, taking plain Tasks and Persons. */
export function layoutPileAt<T extends PileCandy>(
  items: readonly T[],
  compact = false,
  now = 0,
): PileEntry<T>[] {
  const candies = asCandies(items)
  const byId = new Map(items.map((c) => [c.id, c] as const))
  const entries = layoutPile(candies, selectDesk(candies, DEFAULT_JARS, DEFAULT_SETTINGS, now), compact)
  // Hand back the caller's own objects, so tests compare against what they passed in.
  return entries.map((e) => ({ ...e, task: byId.get(e.task.id)! }))
}

/** partitionJar for plain Tasks and Persons. */
export function partitionAt(items: readonly PileCandy[], now = 0) {
  const candies = asCandies(items)
  return partitionJar(candies, selectDesk(candies, DEFAULT_JARS, DEFAULT_SETTINGS, now))
}
