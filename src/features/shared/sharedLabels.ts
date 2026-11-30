/**
 * Pure helpers for "who did what" on a candy of a shared jar: which member
 * the Bubble shows, and the words for menus and screen readers.
 */
import type { MemberRef } from './sharedTypes'

interface Stamped {
  addedBy?: MemberRef
  assignedTo?: MemberRef
}

/** The member a Bubble shows: who the candy is for when set, else who added it. Null in a personal jar. */
export function bubbleOf(c: Stamped): MemberRef | null {
  return c.assignedTo ?? c.addedBy ?? null
}

/** The lines of the candy menu: "Added by Mia" and, when set, "For Leo". */
export function menuLines(c: Stamped): string[] {
  const lines: string[] = []
  if (c.addedBy) lines.push(`Added by ${c.addedBy.name}`)
  if (c.assignedTo) lines.push(`For ${c.assignedTo.name}`)
  return lines
}

/** The same facts for the accessible label, as ", added by Mia, for Leo" (empty when there is nothing to say). */
export function whoWords(c: Stamped): string {
  return menuLines(c)
    .map((l) => `, ${l.charAt(0).toLowerCase()}${l.slice(1)}`)
    .join('')
}
