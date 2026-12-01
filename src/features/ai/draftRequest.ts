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

/** Notes longer than this are cut (with an ellipsis) in the "What the helper sees" summary. */
export const SEES_NOTES_PREVIEW = 120

/**
 * A short, readable summary of what the draft helper gets, for "What the helper sees". With no
 * notes and no recent contacts it is one line that says only the first name goes along.
 */
export function helperSummary(req: Pick<DraftRequest, 'firstName' | 'notes' | 'recent'>): string[] {
  const notes = req.notes.trim()
  if (!notes && req.recent.length === 0) {
    return [`Only the first name, ${req.firstName}. Add notes to this person for a more personal draft.`]
  }
  const lines = [`First name: ${req.firstName}`]
  if (notes) lines.push(`Notes: ${notes.length > SEES_NOTES_PREVIEW ? `${notes.slice(0, SEES_NOTES_PREVIEW).trimEnd()}...` : notes}`)
  if (req.recent.length > 0) lines.push(`Recent contacts: ${[...new Set(req.recent.map((e) => e.type))].join(', ')}`)
  return lines
}

/**
 * What a group draft sends (Req 12.2): the group name, the user's context,
 * the tone and, only when the user allows it, first names.
 */
export function groupRequestFor(
  groupName: string,
  context: string,
  tone: Tone,
  people: readonly PersonCandy[],
  shareNames: boolean,
): GroupDraftRequest {
  const names = people.map((p) => firstNameOf(p.name)).slice(0, GROUP_NAMES_MAX)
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
