/**
 * Pure text and bookkeeping for the activity toasts of shared jars. No DOM, no
 * timers: the component decides when to show them.
 */
import type { SharedEvent } from '../../../worker/shared/protocol'
import type { IncomingEvent } from './sharedDiff'
import type { MemberRef } from './sharedTypes'

/** "Mia reached out to Nana 👻" or "Mia finished Trash 👻". */
export function eventText(actorName: string, event: SharedEvent): string {
  return event.k === 'reached' ? `${actorName} reached out to ${event.name} 👻` : `${actorName} finished ${event.title} 👻`
}

/** "Leo joined Family chores 👻". */
export const joinedText = (memberName: string, jarName: string) => `${memberName} joined ${jarName} 👻`

/** The toast lines for incoming events. An unknown actor (someone who just left) is "Someone". */
export function textsFor(events: readonly IncomingEvent[], members: readonly MemberRef[]): Array<{ key: string; text: string }> {
  return events.map((e) => {
    const name = members.find((m) => m.id === e.actorId)?.name ?? 'Someone'
    const text = eventText(name, e.event)
    return { key: `${e.actorId}:${e.at}:${text}`, text }
  })
}

/** Members in `next` that were not in `prev`, never counting `meId`. */
export function newMembers(prev: readonly MemberRef[], next: readonly MemberRef[], meId: string): MemberRef[] {
  const known = new Set(prev.map((m) => m.id))
  return next.filter((m) => !known.has(m.id) && m.id !== meId)
}
