/**
 * Pure: exactly what a personal draft sends (Req 8.7, 12.2). Only the first
 * name, the notes (at most 500 characters) and the 5 newest history entries
 * (type, time, a short note) leave the device; never the phone, the email,
 * the tags or anything about other people.
 */
import type { DraftRequest, GroupDraftRequest, Tone } from '../../../worker/schemas'
import {
  DRAFT_ENTRY_NOTE_MAX,
  DRAFT_NOTES_MAX,
  DRAFT_RECENT_MAX,
  GROUP_CONTEXT_MAX,
  GROUP_NAMES_MAX,
} from '../../../worker/schemas'
import type { PersonCandy } from '../people/personTypes'

export type DraftChannel = 'text' | 'email'

export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0]?.slice(0, 80) || 'friend'
}

export function draftRequestFor(person: PersonCandy, channel: DraftChannel, tone: Tone): DraftRequest {
  const recent = person.history
    .slice()
    .sort((a, b) => b.at - a.at)
    .slice(0, DRAFT_RECENT_MAX)
    .map((e) => ({
      type: e.type,
      at: e.at,
      ...(e.note ? { note: e.note.slice(0, DRAFT_ENTRY_NOTE_MAX) } : {}),
    }))
  return {
    firstName: firstNameOf(person.name),
    notes: person.notes.slice(0, DRAFT_NOTES_MAX),
    recent,
    channel,
    tone,
  }
}

/**
 * What a group draft sends (Req 12.2): the group name, the user's context,
 * the tone and, only when the user allows it, first names (never of samples).
 */
export function groupRequestFor(
  groupName: string,
  context: string,
  tone: Tone,
  people: readonly PersonCandy[],
  shareNames: boolean,
): GroupDraftRequest {
  const names = people.filter((p) => !p.isSample).map((p) => firstNameOf(p.name)).slice(0, GROUP_NAMES_MAX)
  return {
    groupName: groupName.slice(0, 40),
    context: context.slice(0, GROUP_CONTEXT_MAX),
    channel: 'email',
    tone,
    ...(shareNames && names.length > 0 ? { firstNames: names } : {}),
  }
}

/** The channel to start with: text when there is a phone, else email when there is one, else text. */
export function defaultChannel(person: Pick<PersonCandy, 'phone' | 'email'>): DraftChannel {
  if (/\d/.test(person.phone)) return 'text'
  if (person.email.trim()) return 'email'
  return 'text'
}
