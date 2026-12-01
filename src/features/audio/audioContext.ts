/**
 * The one AudioContext of the app. Side effects live here.
 *
 * Browsers block audio until the user interacts with the page, so the context
 * is only ever created inside a user gesture: `unlockAudio()` runs from a
 * pointer or key listener (see `installAudioUnlock`). Before that,
 * `getAudioContext()` returns null and every sound is a silent no-op. Nothing
 * here throws: missing or blocked Web Audio just means silence.
 */
let shared: AudioContext | null = null

type Ctor = typeof AudioContext

function audioCtor(): Ctor | undefined {
  if (typeof window === 'undefined') return undefined
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext
}

/** The context, or null before the first user gesture (or without Web Audio). Never creates one. */
export function getAudioContext(): AudioContext | null {
  return shared
}

/** Creates (or resumes) the context. Call only from a user gesture. Returns it, or null. */
export function unlockAudio(): AudioContext | null {
  try {
    if (!shared) {
      const C = audioCtor()
      if (!C) return null
      shared = new C()
    }
    if (shared.state === 'suspended') void shared.resume().catch(() => undefined)
  } catch {
    shared = null
  }
  return shared
}

/**
 * Unlocks audio on the first tap, click or key press while `wanted()` is true
 * (the Sounds setting), then stops listening. Returns a cleanup function. The
 * listeners are passive and never block input.
 */
export function installAudioUnlock(
  wanted: () => boolean = () => true,
  target: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
): () => void {
  const events = ['pointerdown', 'keydown', 'touchend'] as const
  // While Sounds is off no context is made at all; the Sounds toggle unlocks when it is turned on.
  const onGesture = () => {
    if (wanted() && unlockAudio()) cleanup()
  }
  const cleanup = () => {
    for (const e of events) target.removeEventListener(e, onGesture, true)
  }
  for (const e of events) target.addEventListener(e, onGesture, { capture: true, passive: true })
  return cleanup
}

/** Test hook: forget the context. */
export function resetAudioForTests(): void {
  shared = null
}
