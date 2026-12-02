import fc from 'fast-check'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/audio/soundPlayer', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/features/audio/soundPlayer')>()
  return { ...real, playSound: vi.fn(() => true) }
})

import App from '../../src/App'
import { getAudioContext, installAudioUnlock, resetAudioForTests, unlockAudio } from '../../src/features/audio/audioContext'
import { clearQuietForTests } from '../../src/features/audio/quietCandies'
import { playSound } from '../../src/features/audio/soundPlayer'
import { CRACK_SPAN, MAX_PEAK, SOUND_NAMES, SYNTHS, crackPlan, type CrackPlan } from '../../src/features/audio/sounds'
import { GHOST_WOO_DELAY_MS } from '../../src/features/candy/GhostCheer'
import { SOUND_GAP_MS, createSoundThrottle } from '../../src/features/audio/soundThrottle'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { SOUNDS_LINE, GESTURES } from '../../src/features/help/HowItWorks'
import { JarPile } from '../../src/features/jar/JarPile'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type DataV2 } from '../../src/features/jars/jarTypes'
import { SharedSyncProvider } from '../../src/features/shared/SharedSyncProvider'
import type { ApiResult, Transport } from '../../src/features/shared/sharedApi'
import { TaskStoreProvider, useTaskStore, type AppAction } from '../../src/features/tasks/taskStore'
import { AnnounceProvider } from '../../src/features/undo/announce'
import { DATA_KEY, SHARED_KEY, SOUND_KEY, loadSoundEnabled } from '../../src/utils/persistence'

/** The sound system: setting, throttle, silence rules, and which action plays which sound. */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000
const played = () => vi.mocked(playSound).mock.calls.map(([n]) => n)

const task = (id: string, title: string, over: Partial<TaskCandy> = {}): TaskCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', isSample: false, createdAt: NOW - DAY, completedAt: null, jarId: 'jar-todos', ...over,
})
const person = (id: string, name: string, over: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: NOW - 400 * DAY, jarId: 'jar-friends', isSample: false, name, phone: '', email: '',
  tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [], lastContactAt: NOW - DAY, snoozedUntil: null, history: [], ...over,
})
function seed(candies: Candy[], { sound = true, jar = 'jar-todos' } = {}) {
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  window.localStorage.setItem('hcj_seen_intro', 'true')
  window.localStorage.setItem('hcj_active_jar', jar)
  // On is the default now, so "off" is a saved choice.
  window.localStorage.setItem(SOUND_KEY, sound ? 'true' : 'false')
}
const tick = (ms: number) => {
  for (let t = 0; t < ms; t += 50) act(() => void vi.advanceTimersByTime(50))
}
/** Like tick, but lets network promises settle too (small steps, so every lid phase runs on time). */
const wait = async (ms: number) => {
  for (let t = 0; t < ms; t += 50) await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
}

/** A store with the jar and a handle to dispatch, for imports and jar switches. */
let dispatchRef: (a: AppAction) => void = () => undefined
function Probe() {
  const { dispatch } = useTaskStore()
  dispatchRef = dispatch
  return null
}
function jarHarness() {
  return render(
    <TaskStoreProvider>
      <AnnounceProvider>
        <Probe />
        <JarPile />
      </AnnounceProvider>
    </TaskStoreProvider>,
  )
}

describe('the throttle', () => {
  it('lets the same sound through at most once every 300 ms, and never blocks a different sound', () => {
    fc.assert(
      fc.property(fc.array(fc.record({ gap: fc.integer({ min: 0, max: 700 }), name: fc.constantFrom('a', 'b', 'c') }), { maxLength: 40 }), (plan) => {
        const t = createSoundThrottle()
        let now = 0
        const last = new Map<string, number>()
        for (const step of plan) {
          now += step.gap
          const prev = last.get(step.name)
          const expected = prev === undefined || now - prev >= SOUND_GAP_MS
          expect(t.allow(step.name, now)).toBe(expected)
          if (expected) last.set(step.name, now)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('the real player throttles too', async () => {
    const real = await vi.importActual<typeof import('../../src/features/audio/soundPlayer')>('../../src/features/audio/soundPlayer')
    real.resetSoundThrottleForTests()
    // No context yet: the first call is throttled-in but silent, the second inside 300 ms is throttled.
    const spy = vi.spyOn(performance, 'now')
    spy.mockReturnValue(1000)
    expect(real.playSound('pop')).toBe(false)
    installFakeAudio()
    unlockAudio()
    spy.mockReturnValue(1100)
    expect(real.playSound('pop')).toBe(false)
    spy.mockReturnValue(1301)
    expect(real.playSound('pop')).toBe(true)
    expect(real.playSound('crack')).toBe(true)
    spy.mockRestore()
    removeFakeAudio()
  })
})

/* -------------------------------------------------- a fake Web Audio */

interface FakeParam { value: number; values: number[]; setValueAtTime(v: number): void; exponentialRampToValueAtTime(v: number): void; linearRampToValueAtTime(v: number): void }
const param = (): FakeParam => {
  const p: FakeParam = {
    value: 0, values: [],
    setValueAtTime(v) { p.values.push(v) },
    exponentialRampToValueAtTime(v) { p.values.push(v) },
    linearRampToValueAtTime(v) { p.values.push(v) },
  }
  return p
}
const gains: FakeParam[] = []
const oscillators: { type: string; frequency: FakeParam }[] = []
const noise: { frames: number }[] = []
const filters: { type: string; frequency: FakeParam }[] = []
let made = 0
class FakeAudioContext {
  state = 'running'
  currentTime = 0
  sampleRate = 48_000
  destination = {}
  constructor() { made++ }
  resume() { return Promise.resolve() }
  createOscillator() {
    const o = { type: 'sine', frequency: param(), detune: param(), connect: () => undefined, start: () => undefined, stop: () => undefined }
    oscillators.push(o)
    return o
  }
  createGain() { const g = { gain: param(), connect: () => undefined }; gains.push(g.gain); return g }
  createBiquadFilter() {
    const f = { type: 'lowpass', frequency: param(), Q: param(), connect: () => undefined }
    filters.push(f)
    return f
  }
  createBuffer(_channels: number, frames: number) {
    const data = new Float32Array(frames)
    noise.push({ frames })
    return { getChannelData: () => data }
  }
  createBufferSource() { return { buffer: null, connect: () => undefined, start: () => undefined, stop: () => undefined } }
}
function installFakeAudio() {
  resetAudioForTests()
  ;(window as unknown as { AudioContext: unknown }).AudioContext = FakeAudioContext
}
function removeFakeAudio() {
  resetAudioForTests()
  delete (window as unknown as { AudioContext?: unknown }).AudioContext
}

describe('audio context and synths', () => {
  beforeEach(() => {
    made = 0
    gains.length = 0
    oscillators.length = 0
    noise.length = 0
    filters.length = 0
    installFakeAudio()
  })

  it('a new visitor (Sounds on by default) loads silently: no context until the first tap or key press', () => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    const { unmount } = render(<App />)
    expect(getAudioContext()).toBeNull()
    expect(made).toBe(0)
    window.dispatchEvent(new Event('pointerdown'))
    expect(getAudioContext()).not.toBeNull()
    expect(made).toBe(1)
    unmount()
  })

  it('the crack is a noise snap over a low sine thock, then 3 to 5 crackles, all band-passed noise', () => {
    const ctx = unlockAudio() as unknown as AudioContext
    SYNTHS.crack(ctx)
    expect(noise.length).toBeGreaterThanOrEqual(4)
    expect(noise.length).toBeLessThanOrEqual(6)
    expect(oscillators).toHaveLength(1)
    expect(oscillators[0]!.type).toBe('sine')
    expect(oscillators[0]!.frequency.values[0]).toBeLessThan(200)
    const bands = filters.filter((f) => f.type === 'bandpass')
    expect(bands).toHaveLength(noise.length)
    for (const g of gains) for (const v of g.values) expect(v).toBeLessThanOrEqual(MAX_PEAK)
  })
  afterEach(removeFakeAudio)

  it('is only created by a user gesture, and only while Sounds is on', () => {
    expect(getAudioContext()).toBeNull()
    let on = false
    const stop = installAudioUnlock(() => on)
    window.dispatchEvent(new Event('pointerdown'))
    expect(getAudioContext()).toBeNull()
    expect(made).toBe(0)
    on = true
    window.dispatchEvent(new Event('keydown'))
    expect(getAudioContext()).not.toBeNull()
    expect(made).toBe(1)
    window.dispatchEvent(new Event('pointerdown'))
    expect(made).toBe(1)
    stop()
  })

  it('fails silently without Web Audio, or when a sound throws', async () => {
    const real = await vi.importActual<typeof import('../../src/features/audio/soundPlayer')>('../../src/features/audio/soundPlayer')
    removeFakeAudio()
    expect(unlockAudio()).toBeNull()
    real.resetSoundThrottleForTests()
    expect(() => real.playSound('crack')).not.toThrow()
    installFakeAudio()
    unlockAudio()
    const ctx = getAudioContext() as unknown as FakeAudioContext
    ctx.createOscillator = () => {
      throw new Error('blocked')
    }
    real.resetSoundThrottleForTests()
    expect(real.playSound('warmChime')).toBe(false)
  })

  it('every sound is synthesised (no files), short and soft', () => {
    const ctx = unlockAudio() as unknown as AudioContext
    for (const name of SOUND_NAMES) {
      gains.length = 0
      expect(() => SYNTHS[name](ctx)).not.toThrow()
      expect(gains.length).toBeGreaterThan(0)
      for (const g of gains) for (const v of g.values) expect(v).toBeLessThanOrEqual(0.12)
    }
    expect(Object.keys(SYNTHS).sort()).toEqual([...SOUND_NAMES].sort())
  })
})

describe('the Sounds setting', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.mocked(playSound).mockClear()
  })

  it('is on by default for a new visitor, and turning it off is saved on this device', () => {
    expect(window.localStorage.getItem(SOUND_KEY)).toBeNull()
    expect(loadSoundEnabled()).toBe(true)
    window.localStorage.setItem('hcj_seen_intro', 'true')
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const toggle = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Sounds: On' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(toggle)
    expect(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Sounds: Off' })).toHaveAttribute('aria-pressed', 'false')
    expect(window.localStorage.getItem(SOUND_KEY)).toBe('false')
  })

  it('someone who turned Sounds off keeps it off on the next visit', () => {
    seed([task('t1', 'Sweep')], { sound: false })
    expect(loadSoundEnabled()).toBe(false)
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Sounds: Off' })).toHaveAttribute('aria-pressed', 'false')
    expect(window.localStorage.getItem(SOUND_KEY)).toBe('false')
  })

  it('while off, user actions play nothing', () => {
    seed([task('t1', 'Sweep')], { sound: false })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Sweep, / }))
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Complete' }))
    expect(playSound).not.toHaveBeenCalled()
  })

  it('How it works has one line about it', () => {
    expect(GESTURES.filter((l) => l.startsWith('Sounds:'))).toEqual([SOUNDS_LINE])
    expect(SOUNDS_LINE).toBe('Sounds: soft creaks, cracks and chimes. Turn them off in Settings.')
    expect(SOUNDS_LINE).not.toContain(String.fromCharCode(0x2014))
  })
})

describe('silence: load, sample jar, imports, jar switches', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.mocked(playSound).mockClear()
    clearQuietForTests()
  })
  afterEach(() => vi.useRealTimers())

  it('a page load with Sounds on, Cursed tasks and due people is silent', () => {
    seed([task('t1', 'Old', { dueDate: NOW - 5 * DAY }), person('p1', 'Mina', { lastContactAt: NOW - 30 * DAY }), task('t2', 'Fresh')])
    render(<App />)
    tick(3000)
    expect(played()).toEqual([])
  })

  it('loading the sample jar on a first visit is silent', () => {
    window.localStorage.setItem(SOUND_KEY, 'true')
    window.localStorage.setItem('hcj_seen_intro', 'true')
    render(<App />)
    tick(3000)
    expect(screen.getAllByTestId('candy-item').length).toBeGreaterThan(20)
    expect(played()).toEqual([])
  })

  it('an import, and switching jars, are silent', () => {
    seed([task('t1', 'Sweep'), person('p1', 'Mina')])
    jarHarness()
    tick(1000)
    const data: DataV2 = {
      version: 2,
      jars: DEFAULT_JARS.map((j) => ({ ...j })),
      settings: DEFAULT_SETTINGS,
      stats: DEFAULT_STATS,
      candies: [task('n1', 'New one'), task('n2', 'Cursed one', { dueDate: NOW - 5 * DAY }), person('n3', 'Ozzy', { lastContactAt: NOW - 40 * DAY })],
    }
    act(() => dispatchRef({ type: 'IMPORT_DATA', data }))
    tick(3000)
    for (const id of ['jar-friends', 'jar-clients', 'all-jars', 'jar-todos']) {
      act(() => dispatchRef({ type: 'SET_ACTIVE_JAR', id }))
      tick(1500)
    }
    expect(played()).toEqual([])
  })
})

describe('each action plays its sound', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.mocked(playSound).mockClear()
    clearQuietForTests()
  })
  afterEach(() => vi.useRealTimers())

  it('adding a candy: the lid creaks open, then a glass clink as it drops in', () => {
    seed([task('t1', 'Sweep')])
    jarHarness()
    tick(500)
    act(() => dispatchRef({ type: 'CREATE_TASK', payload: { title: 'Mop', dueDate: null, monster: 'bat' }, now: NOW, jarId: 'jar-todos' }))
    tick(2000)
    expect(played()).toEqual(['lidCreak', 'glassClink'])
  })

  it('a candy escaping to the desk squeaks', () => {
    seed([task('t1', 'Sweep', { dueDate: NOW + 5 * DAY })])
    jarHarness()
    tick(500)
    act(() => dispatchRef({ type: 'EDIT_TASK', taskId: 't1', payload: { title: 'Sweep', dueDate: NOW - 5 * DAY, monster: 'pumpkin' } }))
    tick(2000)
    expect(played()).toEqual(['squeak'])
  })

  it('completing a task cracks, and the ghost cheers with a soft woo', () => {
    seed([task('t1', 'Sweep')])
    render(<App />)
    tick(500)
    fireEvent.click(screen.getByRole('button', { name: /^Sweep, / }))
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Complete' }))
    tick(1000)
    expect(played()).toEqual(['crack', 'woo'])
  })

  it('"Reached out" plays the warm chime', () => {
    seed([person('p1', 'Mina')], { jar: 'jar-friends' })
    render(<App />)
    tick(500)
    fireEvent.click(screen.getByRole('button', { name: /^Mina, Person/ }))
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Reached out' }))
    const sheet = screen.getByRole('dialog', { name: 'How did you reach out?' })
    fireEvent.click(within(sheet).getByRole('button', { name: /^Log it|^Save|^Done|^Reached out$/ }))
    tick(1000)
    expect(played()).toContain('warmChime')
    expect(played()).not.toContain('lidCreak')
  })

  it('focusing a candy is silent (no squeak for the hop to the focus spot)', () => {
    seed([task('t1', 'Sweep'), task('t2', 'Mop')])
    render(<App />)
    tick(500)
    fireEvent.click(screen.getByRole('button', { name: /^Sweep, / }))
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Focus' }))
    tick(2000)
    fireEvent.click(screen.getByRole('button', { name: 'Stop focus' }))
    tick(2000)
    expect(played()).toEqual([])
  })
})

describe('shared jar updates', () => {
  const ROOM = 'R'.repeat(22)
  const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
  const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }
  const record = (id: string, title: string, seq: number, at: number) => ({
    id, seq, rev: { at, by: leo.id },
    candy: { kind: 'task' as const, id, title, dueDate: null, monster: 'bat' as const, createdAt: at, completedAt: null, addedBy: leo },
  })

  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.mocked(playSound).mockClear()
    clearQuietForTests()
    const jars = DEFAULT_JARS.map((j) => (j.id === 'jar-todos' ? { ...j, shared: { roomId: ROOM, role: 'member' as const } } : { ...j }))
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [], jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
    window.localStorage.setItem(SHARED_KEY, JSON.stringify({
      version: 1,
      jars: { 'jar-todos': { roomId: ROOM, memberId: mia.id, memberKey: 'k'.repeat(16), seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: leo.id, joinedAt: 1 } },
    }))
    window.localStorage.setItem(SOUND_KEY, 'true')
    window.localStorage.setItem('hcj_active_jar', 'jar-todos')
  })
  afterEach(() => vi.useRealTimers())

  it('a live change from someone else pops once, with no lid creak; catching up on load is silent', async () => {
    // The first sync (catching up after the load) brings an old candy. The new one only arrives once
    // the test releases it, on a later poll while the app is open.
    let release = false
    let delivered = false
    const lidLog: string[] = []
    const transport = {
      create: vi.fn(), join: vi.fn(), admin: vi.fn(),
      sync: vi.fn(async (req: { since: number }): Promise<ApiResult<unknown>> => {
        const base = { name: 'To-dos', ownerId: leo.id, members: [mia, leo], online: [], rejected: [] }
        if (req.since === 0) return { ok: true, data: { ...base, seq: 1, records: [record('c1', 'Old chore', 1, NOW - DAY)] } }
        if (release && !delivered) {
          delivered = true
          return { ok: true, data: { ...base, seq: 2, records: [record('c2', 'New chore', 2, NOW)] } }
        }
        return { ok: true, data: { ...base, seq: delivered ? 2 : 1, records: [] } }
      }),
      openSocket: () => null,
      online: () => true,
    } as unknown as Transport
    render(
      <TaskStoreProvider>
        <AnnounceProvider>
          <SharedSyncProvider transport={transport}>
            <JarPile onLidOpen={(e) => lidLog.push(`open ${e.kind} ${e.id} @${Date.now() - NOW}`)} onLidClose={(e) => lidLog.push(`close ${e.kind} ${e.id} @${Date.now() - NOW}`)} />
          </SharedSyncProvider>
        </AnnounceProvider>
      </TaskStoreProvider>,
    )
    await wait(1000)
    const labels = () => screen.queryAllByTestId('candy-item').map((e) => e.getAttribute('aria-label')?.split(',')[0])
    expect(labels()).toEqual(['Old chore'])
    await wait(6000)
    // Catching up, and the quiet polls after it, made no sound.
    expect(played()).toEqual([])
    release = true
    await wait(6000)
    expect(labels().sort()).toEqual(['New chore', 'Old chore'])
    await wait(3000)
    // One pop, and the lid stays quiet for someone else's candies (it still opens for them).
    expect(played()).toEqual(['pop'])
    expect(lidLog.filter((l) => l.startsWith('open add'))).toHaveLength(2)
    // And this device never pushed a deletion for the candies it was sent.
    const gone = vi.mocked(transport.sync).mock.calls.flatMap(([r]) => (r as { ops: Array<{ gone?: string }> }).ops).filter((o) => o.gone)
    expect(gone).toEqual([])
  })
})

/* -------------------------------------------------- the glazed candy crack */

/** A rand() that replays a fast-check list of numbers in [0, 1). */
const randFrom = (xs: number[]) => {
  let i = 0
  return () => xs[i++ % xs.length]!
}
const unit = fc.array(fc.double({ min: 0, max: 1, maxExcluded: true, noNaN: true }), { minLength: 1, maxLength: 40 })

/** Loudest moment of a plan: the largest sum of peaks of everything sounding at once. */
function loudest(plan: CrackPlan): number {
  const parts = [
    { from: plan.snap.at, to: plan.snap.at + plan.snap.dur, peak: plan.snap.peak },
    { from: 0, to: plan.thock.dur, peak: plan.thock.peak },
    ...plan.crackles.map((c) => ({ from: c.at, to: c.at + c.dur, peak: c.peak })),
  ]
  return Math.max(...parts.map((p) => parts.filter((q) => q.from <= p.from && p.from < q.to).reduce((sum, q) => sum + q.peak, 0)))
}

describe('crackPlan (the glazed candy crack)', () => {
  it('a sharp snap with a low thock under it, then 3 to 5 tiny crackles over about 250 ms', () => {
    fc.assert(
      fc.property(unit, (xs) => {
        const plan = crackPlan(randFrom(xs))
        expect(plan.snap.at).toBe(0)
        expect(plan.snap.dur).toBeLessThanOrEqual(0.04)
        expect(plan.thock.from).toBeLessThan(200)
        expect(plan.thock.to).toBeLessThan(plan.thock.from)
        expect(plan.crackles.length).toBeGreaterThanOrEqual(3)
        expect(plan.crackles.length).toBeLessThanOrEqual(5)
        let prevEnd = plan.snap.at + plan.snap.dur
        for (const c of plan.crackles) {
          // In time order, after the snap, never overlapping, tiny, all within the span.
          // A tiny tolerance: the previous end is a sum of floats and can round just above c.at.
          expect(c.at).toBeGreaterThanOrEqual(prevEnd - 1e-9)
          expect(c.dur).toBeLessThanOrEqual(0.02)
          expect(c.peak).toBeLessThan(plan.snap.peak)
          prevEnd = c.at + c.dur
        }
        expect(prevEnd).toBeLessThanOrEqual(CRACK_SPAN + 1e-9)
      }),
      { numRuns: 200 },
    )
  })

  it('every burst is band-passed noise between 2 and 5 kHz', () => {
    fc.assert(
      fc.property(unit, (xs) => {
        const plan = crackPlan(randFrom(xs))
        for (const b of [plan.snap, ...plan.crackles]) {
          expect(b.freq).toBeGreaterThanOrEqual(2000)
          expect(b.freq).toBeLessThanOrEqual(5000)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('the loudest moment, everything sounding at once, stays at or below 0.12', () => {
    fc.assert(fc.property(unit, (xs) => loudest(crackPlan(randFrom(xs))) <= MAX_PEAK + 1e-9), { numRuns: 300 })
  })

  it('timing and pitch change from one crack to the next', () => {
    const a = crackPlan(randFrom([0.1, 0.9, 0.3, 0.7, 0.5]))
    const b = crackPlan(randFrom([0.8, 0.2, 0.6, 0.4, 0.95]))
    expect(a.snap.freq).not.toBe(b.snap.freq)
    expect(a.crackles.map((c) => c.at)).not.toEqual(b.crackles.map((c) => c.at))
  })

  it('the ghost "woo" waits until the crack is over', () => {
    expect(GHOST_WOO_DELAY_MS).toBeGreaterThan(CRACK_SPAN * 1000)
  })
})
