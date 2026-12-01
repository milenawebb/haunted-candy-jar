/**
 * Every sound of the app, synthesised with Web Audio (oscillators, gains and
 * filters; no audio files). Each one is short and soft. These functions only
 * draw sound into a context they are given; `soundPlayer.ts` decides whether
 * and when to call them (Sounds setting, throttle, unlocked context).
 */

export type SoundName = 'lidCreak' | 'glassClink' | 'squeak' | 'crack' | 'warmChime' | 'woo' | 'focusChime' | 'pop'

export const SOUND_NAMES: readonly SoundName[] = ['lidCreak', 'glassClink', 'squeak', 'crack', 'warmChime', 'woo', 'focusChime', 'pop']

interface Tone {
  type: OscillatorType
  /** Start and end frequency (Hz); the pitch glides between them. */
  from: number
  to?: number
  /** Seconds after now. */
  at?: number
  /** Seconds. */
  dur: number
  /** Peak gain. Everything stays at or below 0.12. */
  peak: number
  /** Optional filter in front of the gain. */
  filter?: { type: BiquadFilterType; freq: number; q?: number }
  /** Optional slow wobble of the pitch (Hz rate, cents depth). */
  vibrato?: { rate: number; depth: number }
}

const MAX_PEAK = 0.12

function tone(ctx: AudioContext, t: Tone): void {
  const start = ctx.currentTime + 0.01 + (t.at ?? 0)
  const end = start + t.dur
  const osc = ctx.createOscillator()
  osc.type = t.type
  osc.frequency.setValueAtTime(t.from, start)
  if (t.to !== undefined) osc.frequency.exponentialRampToValueAtTime(t.to, end)
  const gain = ctx.createGain()
  const peak = Math.min(MAX_PEAK, t.peak)
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.exponentialRampToValueAtTime(peak, start + Math.min(0.02, t.dur / 4))
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  let head: AudioNode = osc
  if (t.filter) {
    const f = ctx.createBiquadFilter()
    f.type = t.filter.type
    f.frequency.value = t.filter.freq
    if (t.filter.q !== undefined) f.Q.value = t.filter.q
    head.connect(f)
    head = f
  }
  head.connect(gain)
  gain.connect(ctx.destination)
  if (t.vibrato) {
    const lfo = ctx.createOscillator()
    const depth = ctx.createGain()
    lfo.frequency.value = t.vibrato.rate
    depth.gain.value = t.vibrato.depth
    lfo.connect(depth)
    depth.connect(osc.detune)
    lfo.start(start)
    lfo.stop(end + 0.05)
  }
  osc.start(start)
  osc.stop(end + 0.05)
}

/** Each sound, drawn into a context. */
export const SYNTHS: Readonly<Record<SoundName, (ctx: AudioContext) => void>> = {
  // A slow wooden creak: a low buzzy tone, band-passed, wobbling down.
  lidCreak: (ctx) =>
    tone(ctx, { type: 'sawtooth', from: 210, to: 130, dur: 0.38, peak: 0.045, filter: { type: 'bandpass', freq: 520, q: 6 }, vibrato: { rate: 18, depth: 40 } }),
  // Two high bell partials with a quick decay, like a candy tapping glass.
  glassClink: (ctx) => {
    tone(ctx, { type: 'sine', from: 2093, dur: 0.28, peak: 0.06 })
    tone(ctx, { type: 'sine', from: 3136, dur: 0.18, peak: 0.035 })
  },
  // A small upward squeak as a candy hops out onto the desk.
  squeak: (ctx) => tone(ctx, { type: 'sine', from: 880, to: 1760, dur: 0.12, peak: 0.06 }),
  // A sugar crack: a bright snap that drops in pitch, plus a tiny click.
  crack: (ctx) => {
    tone(ctx, { type: 'square', from: 1400, to: 180, dur: 0.09, peak: 0.05, filter: { type: 'highpass', freq: 700 } })
    tone(ctx, { type: 'triangle', from: 3200, to: 900, at: 0.03, dur: 0.06, peak: 0.04 })
  },
  // A warm major triad, notes one after another, for "Reached out".
  warmChime: (ctx) => {
    tone(ctx, { type: 'sine', from: 523.25, dur: 1.1, peak: 0.07 })
    tone(ctx, { type: 'sine', from: 659.25, at: 0.09, dur: 1.0, peak: 0.06 })
    tone(ctx, { type: 'sine', from: 783.99, at: 0.18, dur: 0.95, peak: 0.055 })
  },
  // A soft ghostly "woo": a gliding, wobbling, muffled tone.
  woo: (ctx) =>
    tone(ctx, { type: 'sine', from: 560, to: 360, dur: 0.65, peak: 0.05, filter: { type: 'lowpass', freq: 1200 }, vibrato: { rate: 6, depth: 25 } }),
  // The end of a focus candle: a soft two-note chime (a fifth).
  focusChime: (ctx) => {
    tone(ctx, { type: 'sine', from: 659.25, dur: 1.6, peak: 0.12 })
    tone(ctx, { type: 'sine', from: 987.77, at: 0.18, dur: 1.6, peak: 0.12 })
  },
  // A gentle pop for a change from someone else in a shared jar.
  pop: (ctx) => tone(ctx, { type: 'sine', from: 620, to: 240, dur: 0.09, peak: 0.07 }),
}
