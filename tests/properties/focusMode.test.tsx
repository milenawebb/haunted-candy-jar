import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../src/features/audio/soundPlayer', () => ({ playSound: vi.fn(() => true) }))

import App from '../../src/App'
import { playSound } from '../../src/features/audio/soundPlayer'

/** How many times the focus chime played (other sounds, like the crack, are ignored). */
const chimes = () => vi.mocked(playSound).mock.calls.filter(([n]) => n === 'focusChime').length

import type { Candy, TaskCandy } from '../../src/features/candy/candyTypes'
import { FOCUS_SPOT, candleHeight, CANDLE_FULL_HEIGHT, CANDLE_STUB_HEIGHT } from '../../src/features/focus/focusSpot'
import fc from 'fast-check'
import { FOCUSING_CLASS } from '../../src/features/focus/FocusMode'
import { FOCUS_LINE, GESTURES } from '../../src/features/help/HowItWorks'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import { candiesOfJar, diffJar, emptyTracked, trackChanges } from '../../src/features/shared/sharedDiff'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { DATA_KEY, FOCUS_KEY } from '../../src/utils/persistence'

/** Focus mode flows in the app, with fake timers. */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const MIN = 60_000
const DAY = 86_400_000

const chore = (id: string, title: string, over: Partial<TaskCandy> = {}): TaskCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', isSample: false, createdAt: NOW - DAY, completedAt: null, jarId: 'jar-todos', ...over,
})

function seed(candies: Candy[] = [chore('t1', 'Write the essay'), chore('t2', 'Sweep')], extra: { sound?: boolean } = {}) {
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  window.localStorage.setItem('hcj_seen_intro', 'true')
  window.localStorage.setItem('hcj_active_jar', 'jar-todos')
  // Sounds is on by default, so "off" is a saved choice.
  window.localStorage.setItem('hcj_sound', extra.sound ? 'true' : 'false')
}

function media({ mobile = false, reduced = false } = {}) {
  window.matchMedia = ((q: string) => ({
    matches: (mobile && q.includes('max-width: 767px')) || (reduced && q.includes('prefers-reduced-motion')),
    media: q,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms))
const candyGroup = (id: string) =>
  screen.getAllByTestId('jar-pile-candy').find((g) => g.querySelector('[data-testid="candy-item"]')?.getAttribute('data-task-id') === id)!
const candy = (id: string) => candyGroup(id).querySelector('[data-testid="candy-item"]') as HTMLElement
const focusTime = () => screen.getByTestId('focus-time').textContent
const stored = () => JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { candies: Candy[] }

function startFocus(id = 't1') {
  fireEvent.click(candy(id))
  fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Focus' }))
}

describe('Focus mode', () => {
  const originalMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    vi.mocked(playSound).mockClear()
    media()
  })
  afterEach(() => {
    vi.useRealTimers()
    window.matchMedia = originalMedia
    document.documentElement.classList.remove(FOCUSING_CLASS)
  })

  it('Focus moves the task to the focus spot by the candle, dims the rest, and shows "25 min"', () => {
    seed()
    render(<App />)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('jar')
    startFocus()
    expect(screen.queryByTestId('context-menu')).toBeNull()
    const g = candyGroup('t1')
    expect(g.getAttribute('data-zone')).toBe('desk')
    expect(candy('t1').getAttribute('transform')).toBe(`translate(${FOCUS_SPOT.x} ${FOCUS_SPOT.y})`)
    expect(screen.getByTestId('candle-timer')).toBeInTheDocument()
    expect(screen.getByTestId('focus-dim')).toBeInTheDocument()
    expect(document.documentElement.classList.contains(FOCUSING_CLASS)).toBe(true)
    expect(focusTime()).toBe('25 min')
    // The focused candy is drawn above the dim layer, the other candies below it.
    const overflow = screen.getByTestId('jar-overflow')
    const order = Array.from(overflow.children)
    expect(order.indexOf(g)).toBeGreaterThan(order.indexOf(screen.getByTestId('focus-dim')))
    expect(within(screen.getByTestId('focus-mode')).getByRole('dialog', { name: 'Focus on Write the essay' })).toBeInTheDocument()
  })

  it('the lid opens and the candy hops out of its jar slot (escape event)', () => {
    seed()
    const lidOpens: string[] = []
    render(<App />)
    const lid = () => screen.getByTestId('lid-animation').getAttribute('data-lid-open')
    startFocus()
    const classes: string[] = []
    for (let i = 0; i < 10; i++) {
      tick(50)
      lidOpens.push(lid()!)
      classes.push(candyGroup('t1').getAttribute('class') ?? '')
    }
    expect(lidOpens).toContain('true')
    // It waits for the lid (hidden), then hops: never a plain fade.
    expect(classes.some((c) => c.includes('jar-pile__candy--hop'))).toBe(true)
    expect(classes.some((c) => c.includes('jar-pile__candy--fade'))).toBe(false)
  })

  it('burns down: the time text and the candle follow the clock, and Pause freezes both', () => {
    seed()
    render(<App />)
    startFocus()
    const height = () => Number(screen.getByTestId('candle-body').getAttribute('height'))
    expect(height()).toBeCloseTo(CANDLE_FULL_HEIGHT)
    tick(7 * MIN)
    expect(focusTime()).toBe('18 min')
    const h18 = height()
    expect(h18).toBeLessThan(CANDLE_FULL_HEIGHT)
    expect(h18).toBeCloseTo(candleHeight(18 / 25))
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(focusTime()).toBe('18 min (paused)')
    tick(30 * MIN)
    expect(focusTime()).toBe('18 min (paused)')
    expect(height()).toBeCloseTo(h18)
    expect(screen.queryByRole('dialog', { name: 'Done?' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    tick(MIN)
    expect(focusTime()).toBe('17 min')
  })

  it('Stop focus returns the candy to its jar slot and lifts the dim', () => {
    seed()
    render(<App />)
    const before = candy('t1').getAttribute('transform')
    startFocus()
    tick(MIN)
    fireEvent.click(screen.getByRole('button', { name: 'Stop focus' }))
    tick(2000)
    expect(screen.queryByTestId('focus-mode')).toBeNull()
    expect(screen.queryByTestId('focus-dim')).toBeNull()
    expect(screen.queryByTestId('candle-timer')).toBeNull()
    expect(document.documentElement.classList.contains(FOCUSING_CLASS)).toBe(false)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('jar')
    expect(candy('t1').getAttribute('transform')).toBe(before)
    expect(stored().candies.find((c) => c.id === 't1')).toMatchObject({ completedAt: null })
    expect(window.localStorage.getItem(FOCUS_KEY)).toBeNull()
  })

  it('Escape does the same as Stop focus', () => {
    seed()
    render(<App />)
    startFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('focus-mode')).toBeNull()
    tick(2000)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('jar')
  })

  it('a Cursed task on the desk goes back to the desk, not into the jar', () => {
    seed([chore('t1', 'Old chore', { dueDate: NOW - 5 * DAY }), chore('t2', 'Sweep')])
    render(<App />)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('desk')
    const before = candy('t1').getAttribute('transform')
    startFocus()
    expect(candy('t1').getAttribute('transform')).toBe(`translate(${FOCUS_SPOT.x} ${FOCUS_SPOT.y})`)
    fireEvent.click(screen.getByRole('button', { name: 'Stop focus' }))
    tick(2000)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('desk')
    expect(candy('t1').getAttribute('transform')).toBe(before)
  })

  it('with the desk following the shown jar, the focused candy stays on the focus spot in any view', () => {
    seed([chore('t1', 'Write the essay'), chore('t2', 'Sweep'), chore('c1', 'Client chore', { jarId: 'jar-clients' })])
    render(<App />)
    startFocus('t1')
    const tabs = within(screen.getByRole('group', { name: 'Show jar' }))
    for (const name of ['Clients', 'All jars', 'Friends']) {
      // The header is dimmed for the eye; the switch itself still works from the keyboard and tests.
      act(() => tabs.getByRole('button', { name }).click())
      expect(candyGroup('t1').getAttribute('data-zone')).toBe('desk')
      expect(candy('t1').getAttribute('transform')).toBe(`translate(${FOCUS_SPOT.x} ${FOCUS_SPOT.y})`)
      expect(screen.getByTestId('candle-timer')).toBeInTheDocument()
    }
  })

  it('one focus at a time: no other candy can be opened while focusing', () => {
    seed()
    render(<App />)
    startFocus('t1')
    fireEvent.click(candy('t2'))
    expect(screen.queryByTestId('context-menu')).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(FOCUS_KEY)!)).toMatchObject({ taskId: 't1' })
  })

  it('time up: the chime plays only with sound on, and the Done? panel offers the three choices', () => {
    seed(undefined, { sound: true })
    render(<App />)
    startFocus()
    tick(25 * MIN - 1000)
    expect(chimes()).toBe(0)
    tick(2000)
    expect(chimes()).toBe(1)
    const done = screen.getByRole('dialog', { name: 'Done?' })
    for (const name of ['Yes, crack it', '5 more minutes', 'Back in the jar']) {
      expect(within(done).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(within(done).getByRole('button', { name: 'Yes, crack it' })).toHaveFocus()
    expect(screen.getByTestId('candle-timer').getAttribute('data-lit')).toBe('false')
    tick(10 * MIN)
    expect(chimes()).toBe(1)
  })

  it('no chime with sound off (the default)', () => {
    seed()
    render(<App />)
    startFocus()
    tick(26 * MIN)
    expect(screen.getByRole('dialog', { name: 'Done?' })).toBeInTheDocument()
    // Sounds off: nothing at all reaches the player.
    expect(playSound).not.toHaveBeenCalled()
  })

  it('"Yes, crack it" completes the task with the ghost cheer and the undo toast, and Undo puts it back in the jar', () => {
    seed()
    render(<App />)
    startFocus()
    tick(26 * MIN)
    fireEvent.click(screen.getByRole('button', { name: 'Yes, crack it' }))
    expect(screen.queryByTestId('focus-mode')).toBeNull()
    expect(screen.getByTestId('undo-toast')).toBeInTheDocument()
    // The ghost cheers on the focus spot.
    expect(candy('t1').getAttribute('data-completing')).toBe('true')
    expect(candy('t1').getAttribute('transform')).toBe(`translate(${FOCUS_SPOT.x} ${FOCUS_SPOT.y})`)
    expect(within(candyGroup('t1')).getByTestId('ghost-cheer')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    tick(2000)
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('jar')
    expect(screen.queryByTestId('focus-mode')).toBeNull()
  })

  it('"5 more minutes" lights a fresh candle, and "Back in the jar" ends focus', () => {
    seed()
    render(<App />)
    startFocus()
    tick(26 * MIN)
    fireEvent.click(screen.getByRole('button', { name: '5 more minutes' }))
    expect(screen.queryByRole('dialog', { name: 'Done?' })).toBeNull()
    expect(focusTime()).toBe('5 min')
    expect(Number(screen.getByTestId('candle-body').getAttribute('height'))).toBeCloseTo(CANDLE_FULL_HEIGHT)
    tick(5 * MIN + 1000)
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Done?' })).getByRole('button', { name: 'Back in the jar' }))
    tick(2000)
    expect(screen.queryByTestId('focus-mode')).toBeNull()
    expect(candyGroup('t1').getAttribute('data-zone')).toBe('jar')
    expect(stored().candies.find((c) => c.id === 't1')).toMatchObject({ completedAt: null })
  })

  it('survives a reload, running or paused, and a reload after the time is up shows Done? without a chime', () => {
    seed(undefined, { sound: true })
    const first = render(<App />)
    startFocus()
    tick(10 * MIN)
    first.unmount()
    // Five minutes later the app opens again: the candle kept burning.
    vi.setSystemTime(Date.now() + 5 * MIN)
    const second = render(<App />)
    expect(focusTime()).toBe('10 min')
    expect(candy('t1').getAttribute('transform')).toBe(`translate(${FOCUS_SPOT.x} ${FOCUS_SPOT.y})`)
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    second.unmount()
    vi.setSystemTime(Date.now() + 60 * MIN)
    const third = render(<App />)
    expect(focusTime()).toBe('10 min (paused)')
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }))
    third.unmount()
    vi.setSystemTime(Date.now() + 30 * MIN)
    render(<App />)
    expect(screen.getByRole('dialog', { name: 'Done?' })).toBeInTheDocument()
    expect(chimes()).toBe(0)
  })

  it('a saved focus for a task that is gone or done is dropped on load', () => {
    seed([chore('t1', 'Done already', { completedAt: NOW - MIN })])
    window.localStorage.setItem(FOCUS_KEY, JSON.stringify({ taskId: 't1', durationSeconds: 1500, startedAt: NOW }))
    render(<App />)
    expect(screen.queryByTestId('focus-mode')).toBeNull()
    expect(window.localStorage.getItem(FOCUS_KEY)).toBeNull()
  })

  it('reduced motion: no hop (a fade), the flame holds still, the candle still shrinks', () => {
    media({ reduced: true })
    seed()
    render(<App />)
    startFocus()
    const g = candyGroup('t1')
    expect(g.getAttribute('class')).toContain('jar-pile__candy--fade')
    expect(g.getAttribute('class')).not.toContain('--hop')
    expect(screen.getByTestId('candle-flame').getAttribute('class')).toContain('candle-timer__flame--still')
    expect(screen.getByTestId('lid-animation').getAttribute('data-lid-open')).toBe('false')
    tick(10 * MIN)
    expect(Number(screen.getByTestId('candle-body').getAttribute('height'))).toBeCloseTo(candleHeight(15 / 25))
  })

  it('mobile: the Done? panel is a bottom sheet with the same choices', () => {
    media({ mobile: true })
    seed()
    render(<App />)
    startFocus()
    expect(screen.queryByTestId('bottom-sheet')).toBeNull()
    tick(26 * MIN)
    const sheet = screen.getByTestId('bottom-sheet')
    expect(within(sheet).getByRole('heading', { name: 'Done?' })).toBeInTheDocument()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Yes, crack it' }))
    expect(screen.getByTestId('undo-toast')).toBeInTheDocument()
  })
})

describe('focus in a shared jar', () => {
  it('is personal: nothing about it is pushed, but the completion is pushed like any other', () => {
    const jars: Jar[] = DEFAULT_JARS.map((j) => (j.id === 'jar-todos' ? { ...j, shared: { roomId: 'R'.repeat(22), role: 'owner' as const } } : { ...j }))
    let s = appReducer(initialAppState, { type: 'CREATE_TASK', payload: { title: 'Essay', dueDate: null, monster: 'bat' }, now: NOW, jarId: 'jar-todos' })
    s = { ...s, extra: { ...s.extra, jars } }
    const id = s.tasks[0]!.id
    const local = () => candiesOfJar(s.tasks, s.extra, 'jar-todos')
    let tracked = trackChanges(emptyTracked(), local())
    const first = diffJar({ local: local(), removed: tracked.removed, events: tracked.events, synced: {}, pending: {}, me: 'me', now: NOW })
    // Start, pause and extend focus: the candy's synced payload does not change.
    const payloadBefore = JSON.stringify(local())
    s = appReducer(s, { type: 'START_FOCUS', taskId: id, durationMinutes: 25, now: NOW })
    s = appReducer(s, { type: 'PAUSE_FOCUS', now: NOW + MIN })
    s = appReducer(s, { type: 'EXTEND_FOCUS', minutes: 5, now: NOW + 2 * MIN })
    expect(JSON.stringify(local())).toBe(payloadBefore)
    // "Yes, crack it", then the undo window closes: a completed Tombstone with a "done" event goes out.
    s = appReducer(s, { type: 'END_FOCUS', markComplete: true, now: NOW + 30 * MIN })
    tracked = trackChanges(tracked, local())
    s = appReducer(s, { type: 'UNDO_EXPIRED' })
    tracked = trackChanges(tracked, local())
    const acked = { [id]: { rev: first.ops[0]!.rev, hash: 'x' } }
    const out = diffJar({ local: local(), removed: tracked.removed, events: tracked.events, synced: acked, pending: {}, me: 'me', now: NOW + 31 * MIN })
    expect(out.ops).toHaveLength(1)
    expect(out.ops[0]).toMatchObject({ id, gone: 'completed', event: { k: 'done', title: 'Essay' } })
  })
})

describe('candle height', () => {
  it('goes from full to the stub, never outside, and never grows as the candle burns', () => {
    fc.assert(
      fc.property(fc.double({ min: -1, max: 2, noNaN: true }), fc.double({ min: -1, max: 2, noNaN: true }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a]
        expect(candleHeight(lo)).toBeLessThanOrEqual(candleHeight(hi))
        expect(candleHeight(lo)).toBeGreaterThanOrEqual(CANDLE_STUB_HEIGHT)
        expect(candleHeight(hi)).toBeLessThanOrEqual(CANDLE_FULL_HEIGHT)
      }),
      { numRuns: 100 },
    )
    expect(candleHeight(1)).toBe(CANDLE_FULL_HEIGHT)
    expect(candleHeight(0)).toBe(CANDLE_STUB_HEIGHT)
    expect(candleHeight(Number.NaN)).toBe(CANDLE_STUB_HEIGHT)
  })
})

describe('How it works', () => {
  it('has one line about Focus', () => {
    expect(GESTURES.filter((l) => l.startsWith('Focus:'))).toEqual([FOCUS_LINE])
    expect(FOCUS_LINE).toContain('25 minutes')
    expect(FOCUS_LINE).not.toContain(String.fromCharCode(0x2014))
  })
})
