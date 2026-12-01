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
import { SOUND_NAMES, SYNTHS } from '../../src/features/audio/sounds'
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
  if (sound) window.localStorage.setItem(SOUND_KEY, 'true')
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
let made = 0
class FakeAudioContext {
  state = 'running'
  currentTime = 0
  destination = {}
  constructor() { made++ }
  resume() { return Promise.resolve() }
  createOscillator() { return { type: 'sine', frequency: param(), detune: param(), connect: () => undefined, start: () => undefined, stop: () => undefined } }
  createGain() { const g = { gain: param(), connect: () => undefined }; gains.push(g.gain); return g }
  createBiquadFilter() { return { type: 'lowpass', frequency: param(), Q: param(), connect: () => undefined } }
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
    installFakeAudio()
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

  it('is off by default, saved on this device when turned on, and plays nothing while off', () => {
    expect(loadSoundEnabled()).toBe(false)
    seed([task('t1', 'Sweep')], { sound: false })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const toggle = within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Sounds: Off' })
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(toggle)
    expect(within(screen.getByRole('dialog', { name: 'Settings' })).getByRole('button', { name: 'Sounds: On' })).toHaveAttribute('aria-pressed', 'true')
    expect(window.localStorage.getItem(SOUND_KEY)).toBe('true')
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
    expect(SOUNDS_LINE).toContain('Settings')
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
