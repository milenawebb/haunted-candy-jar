/**
 * Pure desk crowding. The desk has a fixed number of slots. When more items
 * want a slot than there are slots, the last slot becomes the "+N more on the
 * Shelf" chip and the lowest priority items are hidden. No DOM, no clock.
 */

/** Why an item is on the desk. Declared in priority order, highest first. */
export type DeskReason = 'celebration' | 'person' | 'cursed' | 'overflow';

export const DESK_PRIORITY: readonly DeskReason[] = ['celebration', 'person', 'cursed', 'overflow'];

/** Text of the crowding chip, for example "+3 more on the Shelf" (Req 5.18). */
export function deskMoreLabel(hidden: number): string {
  return `+${hidden} more on the Shelf`;
}

export interface DeskFit<T> {
  /** Items that get a slot, highest priority first (input order within a priority). */
  visible: T[];
  /** Items without a slot, counting the one the chip displaces. N in "+N more". */
  hidden: number;
  /** True when the last slot holds the chip instead of an item. */
  showChip: boolean;
}

/**
 * Fills `slots` by priority: celebrations, Persons, Cursed Tasks, overflow.
 * With room for everything, all items show and there is no chip. Otherwise the
 * last slot is the chip, so `slots - 1` items show. `visible.length + hidden`
 * always equals `entries.length`.
 */
export function fitDesk<T extends { reason: DeskReason }>(
  entries: readonly T[],
  slots: number,
): DeskFit<T> {
  // Infinity means no limit; NaN means no room.
  const room = Number.isNaN(slots) ? 0 : Math.max(0, Math.floor(slots));
  const ranked = DESK_PRIORITY.flatMap((reason) => entries.filter((e) => e.reason === reason));
  if (ranked.length <= room) return { visible: ranked, hidden: 0, showChip: false };
  const shown = Math.max(0, room - 1);
  return { visible: ranked.slice(0, shown), hidden: ranked.length - shown, showChip: room >= 1 };
}
