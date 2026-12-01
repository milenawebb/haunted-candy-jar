/**
 * Pure text for the person card (the candy menu header): how long ago the
 * last reach-out was, and the check-in rhythm. Takes `now` (the logical clock,
 * the same one the stage uses) and never reads the real time.
 */
import type { PersonCandy, Rhythm } from './personTypes'

const DAY_MS = 24 * 60 * 60 * 1000

/** "Last reached out 12 days ago", "1 day ago", "today", or "Not reached out yet". */
export function lastReachedText(person: Pick<PersonCandy, 'lastContactAt'>, now: number): string {
  if (person.lastContactAt === null) return 'Not reached out yet'
  const days = Math.floor(Math.max(0, now - person.lastContactAt) / DAY_MS)
  if (days === 0) return 'Last reached out today'
  return `Last reached out ${days} ${days === 1 ? 'day' : 'days'} ago`
}

/**
 * "Check in every 2 weeks", "Check in every month". A rhythm in days that is a whole number of
 * weeks reads as weeks (14 days is "2 weeks"); other day counts and months read as stored.
 */
export function rhythmText(rhythm: Rhythm): string {
  const { n, unit } = rhythm.unit === 'day' && rhythm.n % 7 === 0 ? { n: rhythm.n / 7, unit: 'week' as const } : rhythm
  return n === 1 ? `Check in every ${unit}` : `Check in every ${n} ${unit}s`
}
