import { useEffect, useRef, useState } from 'react'

/** A live region may change at most once per minute (Req 13.7). */
export const ANNOUNCE_THROTTLE_MS = 60_000

/**
 * Returns `text`, but changes it at most once per `intervalMs`. The first value
 * shows at once. A change that comes too soon waits, and only the latest text
 * is shown when the wait ends. Meant for a polite live region.
 */
export function useThrottledAnnouncement(text: string, intervalMs: number = ANNOUNCE_THROTTLE_MS): string {
  const [shown, setShown] = useState(text)
  const lastChange = useRef(Date.now())
  useEffect(() => {
    if (text === shown) return
    const wait = lastChange.current + intervalMs - Date.now()
    if (wait <= 0) {
      lastChange.current = Date.now()
      setShown(text)
      return
    }
    const id = window.setTimeout(() => {
      lastChange.current = Date.now()
      setShown(text)
    }, wait)
    return () => window.clearTimeout(id)
  }, [text, shown, intervalMs])
  return shown
}
