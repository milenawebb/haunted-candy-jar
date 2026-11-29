/**
 * App icon badge (Req 11). Side effects live here, so the desk logic stays pure.
 * Uses the Badging API where it exists and skips silently where it does not.
 * It never asks for notification permission.
 */
type BadgeNavigator = {
  setAppBadge?: (count?: number) => Promise<void>
  clearAppBadge?: () => Promise<void>
}

/** Sets the badge to `count`, or clears it at zero. Never throws, never shows a message. */
export function updateBadge(count: number): void {
  if (typeof navigator === 'undefined') return
  const nav = navigator as unknown as BadgeNavigator
  try {
    const result = count > 0 ? nav.setAppBadge?.(count) : nav.clearAppBadge?.()
    // The API returns a promise that can reject (for example without permission).
    if (result && typeof result.catch === 'function') result.catch(() => {})
  } catch {
    // Unsupported or blocked: no error, no message.
  }
}
