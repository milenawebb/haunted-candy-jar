/**
 * Candies that just changed because of someone else (a shared jar update).
 * Their lid events stay silent: the update already played its own "pop".
 * Marks expire after a few seconds, longer than any lid sequence.
 */
const QUIET_MS = 5000
const until = new Map<string, number>()

export function markQuiet(ids: Iterable<string>, now = Date.now()): void {
  for (const id of ids) until.set(id, now + QUIET_MS)
}

export function isQuiet(id: string, now = Date.now()): boolean {
  const t = until.get(id)
  if (t === undefined) return false
  if (t < now) {
    until.delete(id)
    return false
  }
  return true
}

/** Test hook. */
export function clearQuietForTests(): void {
  until.clear()
}
