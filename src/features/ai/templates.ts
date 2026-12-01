/**
 * Pure ready-made drafts, used whenever the AI helper is not (offline, over
 * the daily limit, an error, or a sample). Deterministic: the same name, gap
 * and notes always give the same text. Short, friendly, spooky-cute, and no
 * em dashes (Req 8.4, 13.2).
 */
import type { DraftResponse } from '../../../worker/schemas'
import type { AiFailure } from './aiClient'

/** The one sentence shown when a template stood in for the helper. */
export const TEMPLATE_NOTICE: Readonly<Record<Exclude<AiFailure, 'aborted'>, string>> = {
  offline: 'You are offline, so here is a ready-made draft.',
  limit: 'The helper is resting for today, here is a ready-made draft.',
  error: 'The helper is resting, here is a ready-made draft.',
}

/**
 * Shown when the user picks a ready-made draft on purpose, so it is never mistaken for an AI draft.
 * It names the button exactly as it reads at that moment ("Write a draft" or "Write another").
 */
export const manualTemplateNotice = (buttonLabel: string): string =>
  `This is a ready-made draft, tap ${buttonLabel} to ask the helper.`

/** Small stable hash, so the variant depends only on the inputs. */
function pick<T>(options: readonly T[], seed: string): T {
  let h = 2166136261
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619)
  return options[(h >>> 0) % options.length]!
}

function opener(days: number | null): string {
  if (days === null) return 'Just thinking of you'
  if (days >= 60) return 'It has been ages'
  if (days >= 14) return 'It has been a little while'
  return 'Just thinking of you'
}

const TEXT_ENDINGS = [
  'How are things with you?',
  'How have you been?',
  'What is new with you?',
  'Fancy catching up soon?',
] as const

const EMAIL_ENDINGS = [
  'I would love to hear how you are doing.',
  'Tell me what you have been up to lately.',
  'Let me know if you fancy catching up soon.',
] as const

/** A short check-in text. `days` is the time since the last contact, null when there is none. */
export function checkInText(firstName: string, days: number | null, notes = ''): string {
  const name = firstName.trim() || 'friend'
  return `Hi ${name}! ${opener(days)}. ${pick(TEXT_ENDINGS, `${name}|${notes}`)}`
}

/** A short check-in email with a subject. */
export function checkInEmail(firstName: string, days: number | null, notes = ''): Required<DraftResponse> {
  const name = firstName.trim() || 'friend'
  return {
    subject: days !== null && days >= 14 ? `Long time, ${name}!` : `Hello, ${name}`,
    body: `Hi ${name},\n\n${opener(days)}, so I wanted to say hello. ${pick(EMAIL_ENDINGS, `${name}|${notes}`)}\n\nTalk soon!`,
  }
}

/** A short group email for everyone in a jar or a tag. Never names one person. */
export function groupMessage(groupName: string, context = ''): Required<DraftResponse> {
  const group = groupName.trim() || 'everyone'
  const about = context.trim()
  return {
    subject: about ? `${about.slice(0, 50)}` : `Hello, ${group}!`,
    body: about
      ? `Hi all,\n\n${about}\n\nHope to see you there. Reply any time with questions.\n\nCheers!`
      : `Hi all,\n\nJust a little hello from me to the ${group} crew. Hope you are all doing well, and let me know what you are up to.\n\nCheers!`,
  }
}

/** Whole days since `at`, or null. */
export function daysSince(at: number | null, now: number): number | null {
  return at === null ? null : Math.max(0, Math.floor((now - at) / 86_400_000))
}
