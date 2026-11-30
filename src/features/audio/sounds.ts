/**
 * Sounds, synthesised with Web Audio (no audio files). Callers check the Sound
 * Toggle first; these functions never throw and do nothing without Web Audio.
 */
import { getAudioContext } from './audioContext'

/** A soft two-note chime (a fifth, sine tones with a slow fade) for the end of a focus candle. */
export function playFocusChime(): void {
  const ctx = getAudioContext()
  if (!ctx) return
  try {
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
    const start = ctx.currentTime + 0.02
    const notes: Array<[freq: number, at: number]> = [
      [659.25, 0], // E5
      [987.77, 0.18], // B5
    ]
    for (const [freq, at] of notes) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = start + at
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 1.7)
    }
  } catch {
    // A blocked or closed context: stay quiet.
  }
}
