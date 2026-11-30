import { useEffect, useState } from 'react'

/** Wall-clock now, refreshed every `ms` while `active` (and once more when it turns on). */
export function useNowTick(active: boolean, ms = 1000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), ms)
    return () => window.clearInterval(id)
  }, [active, ms])
  return now
}
