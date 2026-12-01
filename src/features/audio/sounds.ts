/**
 * Every sound of the app, synthesised with Web Audio (oscillators, noise
 * made in code, gains and filters; no audio files). Each one is short and soft. These functions only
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
  /** Seconds to reach the peak. Default: 20 ms, or a quarter of a shorter tone. */
  attack?: number
}

export const MAX_PEAK = 0.12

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
  gain.gain.exponentialRampToValueAtTime(peak, start + (t.attack ?? Math.min(0.02, t.dur / 4)))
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

/** One short burst of band-passed white noise: a snap or a crackle. */
export interface NoiseBurst {
  /** Seconds after now. */
  at: number
  /** Seconds. */
  dur: number
  /** Bandpass center (Hz). */
  freq: number
  q: number
  peak: number
}

/** Fast attack: the burst is at full strength 2 ms in, then dies away. */
const BURST_ATTACK = 0.002

function noiseBurst(ctx: AudioContext, b: NoiseBurst): void {
  const start = ctx.currentTime + 0.01 + b.at
  const end = start + b.dur
  const frames = Math.max(1, Math.ceil(ctx.sampleRate * b.dur))
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1
  const src = ctx.createBufferSource()
  src.buffer = buffer
  const band = ctx.createBiquadFilter()
  band.type = 'bandpass'
  band.frequency.value = b.freq
  band.Q.value = b.q
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.0001, start)
  gain.gain.linearRampToValueAtTime(Math.min(MAX_PEAK, b.peak), start + BURST_ATTACK)
  gain.gain.exponentialRampToValueAtTime(0.0001, end)
  src.connect(band)
  band.connect(gain)
  gain.connect(ctx.destination)
  src.start(start)
  src.stop(end + 0.01)
}

/** The low "thock" under the first snap: a quick sine that drops in pitch. */
export interface Thock {
  from: number
  to: number
  dur: number
  peak: number
}

export interface CrackPlan {
  snap: NoiseBurst
  thock: Thock
  /** 3 to 5 tiny crackles after the snap, in time order, never overlapping each other. */
  crackles: NoiseBurst[]
}

/** The crackles all end by this time (seconds after the snap). */
export const CRACK_SPAN = 0.25
/** Crackles start once the snap has died away, so the two never stack. */
const CRACKLE_FROM = 0.045

/**
 * A glazed candy shell cracking: a sharp snap with a soft low thock under it,
 * then 3 to 5 quick tiny crackles as the glaze splits. Pure: `rand` (0 to 1)
 * picks the count, timing and pitch, so every crack is a little different.
 * Loudness: snap plus thock stay at or below 0.12, and a crackle plus the
 * fading thock stay well under it.
 */
export function crackPlan(rand: () => number): CrackPlan {
  const between = (lo: number, hi: number) => lo + (hi - lo) * rand()
  const snap: NoiseBurst = { at: 0, dur: between(0.03, 0.04), freq: between(2800, 3800), q: between(0.9, 1.4), peak: 0.07 }
  const thock: Thock = { from: between(130, 165), to: between(60, 75), dur: 0.09, peak: 0.045 }
  const count = 3 + Math.min(2, Math.floor(rand() * 3))
  // One crackle per equal slot, at a random spot inside it, so they spread
  // over the span with uneven gaps but never overlap.
  const slot = (CRACK_SPAN - CRACKLE_FROM) / count
  const crackles: NoiseBurst[] = []
  for (let i = 0; i < count; i++) {
    const dur = between(0.008, 0.02)
    const at = CRACKLE_FROM + i * slot + rand() * (slot - dur)
    crackles.push({ at, dur, freq: between(2000, 5000), q: between(1.5, 3), peak: between(0.02, 0.05) })
  }
  return { snap, thock, crackles }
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
  // Biting hard candy: a sharp snap over a soft low thock, then the glaze crackles.
  crack: (ctx) => {
    const plan = crackPlan(Math.random)
    noiseBurst(ctx, plan.snap)
    const { from, to, dur, peak } = plan.thock
    tone(ctx, { type: 'sine', from, to, dur, peak, attack: 0.004, filter: { type: 'lowpass', freq: 400 } })
    for (const c of plan.crackles) noiseBurst(ctx, c)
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
