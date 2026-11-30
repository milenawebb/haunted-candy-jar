/**
 * The one AudioContext of the app, made on first use (after a tap, so the
 * browser allows it). Null where Web Audio is missing. Side effects live here.
 */
let shared: AudioContext | null = null

export function getAudioContext(): AudioContext | null {
  if (shared) return shared
  const Ctor =
    typeof window === 'undefined'
      ? undefined
      : (window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
  if (!Ctor) return null
  try {
    shared = new Ctor()
  } catch {
    shared = null
  }
  return shared
}
