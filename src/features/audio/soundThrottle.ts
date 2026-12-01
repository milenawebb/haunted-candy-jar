/**
 * The sound throttle: the same sound plays at most once every `gapMs`.
 * Different sounds never block each other. Takes `now` as a parameter (no
 * clock reads), so it is easy to test.
 */
export const SOUND_GAP_MS = 300

export interface SoundThrottle {
  /** True (and remembered) when `name` may play at `now`; false when it played less than `gapMs` ago. */
  allow(name: string, now: number): boolean
}

export function createSoundThrottle(gapMs = SOUND_GAP_MS): SoundThrottle {
  const last = new Map<string, number>()
  return {
    allow(name, now) {
      const prev = last.get(name)
      if (prev !== undefined && now - prev < gapMs && now >= prev) return false
      last.set(name, now)
      return true
    },
  }
}
