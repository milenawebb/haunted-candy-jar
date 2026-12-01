/**
 * Plays a named sound. The one place that decides whether a sound is heard:
 * it is silent unless audio was unlocked by a user gesture, and the same sound
 * plays at most once every 300 ms. The Sounds setting is checked by the caller
 * (`useSound`). Never throws: a failed sound is silence.
 */
import { getAudioContext } from './audioContext'
import { createSoundThrottle, type SoundThrottle } from './soundThrottle'
import { SYNTHS, type SoundName } from './sounds'

export type { SoundName }

let throttle: SoundThrottle = createSoundThrottle()

const clockNow = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())

/** True when the sound was handed to Web Audio, false when it was throttled or audio is not available. */
export function playSound(name: SoundName): boolean {
  if (!throttle.allow(name, clockNow())) return false
  const ctx = getAudioContext()
  if (!ctx) return false
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    SYNTHS[name](ctx)
    return true
  } catch {
    return false
  }
}

/** Test hook: a fresh throttle. */
export function resetSoundThrottleForTests(): void {
  throttle = createSoundThrottle()
}
