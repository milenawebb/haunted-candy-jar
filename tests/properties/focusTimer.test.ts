import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { menuItemsFor } from '../../src/features/contextMenu/menuItems'
import {
  EXTRA_MINUTES,
  FOCUS_MINUTES,
  candleLeft,
  elapsedMs,
  extendFocus,
  isPaused,
  isTimeUp,
  minutesLabel,
  newFocusSession,
  pauseFocus,
  remainingMs,
  resumeFocus,
} from '../../src/features/focus/focusTimer'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { appReducer, initialAppState, type AppState } from '../../src/features/tasks/taskReducer'
import type { FocusSession, Task } from '../../src/features/tasks/taskTypes'
import { FOCUS_KEY, loadFocusSession, saveFocusSession, ALL_KEYS } from '../../src/utils/persistence'

/** Focus mode: the pure timer, the reducer, and the saved session. */
const MIN = 60_000
const T0 = 1_700_000_000_000
const FULL = FOCUS_MINUTES * MIN

/** A random run of pauses and resumes at increasing times. */
const steps = fc.array(fc.record({ gap: fc.integer({ min: 0, max: 10 * MIN }), pause: fc.boolean() }), { maxLength: 12 })
function play(plan: { gap: number; pause: boolean }[]): { s: FocusSession; now: number; burnt: number } {
  let s = newFocusSession('t1', T0)
  let now = T0
  let burnt = 0
  for (const step of plan) {
    if (!isPaused(s)) burnt += step.gap
    now += step.gap
    s = step.pause ? pauseFocus(s, now) : resumeFocus(s, now)
  }
  return { s, now, burnt }
}

describe('focus timer', () => {
  it('starts at 25 minutes and reads "25 min"', () => {
    const s = newFocusSession('t1', T0)
    expect(s.durationSeconds).toBe(25 * 60)
    expect(remainingMs(s, T0)).toBe(FULL)
    expect(minutesLabel(remainingMs(s, T0))).toBe('25 min')
    expect(candleLeft(s, T0)).toBe(1)
  })

  it('rounds the label up, so only a finished candle reads "0 min"', () => {
    expect(minutesLabel(18 * MIN)).toBe('18 min')
    expect(minutesLabel(17 * MIN + 1)).toBe('18 min')
    expect(minutesLabel(1)).toBe('1 min')
    expect(minutesLabel(0)).toBe('0 min')
    expect(minutesLabel(-5)).toBe('0 min')
  })

  it('remaining time never goes up while it burns, never goes below 0, and ends at exactly the duration', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 40 * MIN }), fc.integer({ min: 0, max: 40 * MIN }), (a, b) => {
        const s = newFocusSession('t1', T0)
        const [early, late] = a <= b ? [a, b] : [b, a]
        expect(remainingMs(s, T0 + late)).toBeLessThanOrEqual(remainingMs(s, T0 + early))
        expect(remainingMs(s, T0 + late)).toBeGreaterThanOrEqual(0)
        expect(candleLeft(s, T0 + late)).toBeGreaterThanOrEqual(0)
        expect(candleLeft(s, T0 + late)).toBeLessThanOrEqual(1)
        expect(isTimeUp(s, T0 + late)).toBe(late >= FULL)
      }),
      { numRuns: 200 },
    )
  })

  it('only burning time counts, whatever the pauses and resumes', () => {
    fc.assert(
      fc.property(steps, (plan) => {
        const { s, now, burnt } = play(plan)
        expect(elapsedMs(s, now)).toBe(burnt)
        expect(remainingMs(s, now)).toBe(Math.max(0, FULL - burnt))
      }),
      { numRuns: 200 },
    )
  })

  it('a paused candle stays frozen however long it waits (also across a reload)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: FULL }), fc.integer({ min: 0, max: 24 * 60 * MIN }), (at, wait) => {
        const s = pauseFocus(newFocusSession('t1', T0), T0 + at)
        expect(remainingMs(s, T0 + at + wait)).toBe(FULL - at)
        // Saved and read back (as after a reload): still frozen at the same time.
        const back = JSON.parse(JSON.stringify(s)) as FocusSession
        expect(remainingMs(back, T0 + at + wait * 2)).toBe(FULL - at)
        // Resuming carries on from there.
        const r = resumeFocus(back, T0 + at + wait)
        expect(remainingMs(r, T0 + at + wait + MIN)).toBe(Math.max(0, FULL - at - MIN))
      }),
      { numRuns: 200 },
    )
  })

  it('pause and resume are idempotent', () => {
    const s = newFocusSession('t1', T0)
    const p = pauseFocus(s, T0 + MIN)
    expect(pauseFocus(p, T0 + 5 * MIN)).toBe(p)
    const r = resumeFocus(p, T0 + 2 * MIN)
    expect(resumeFocus(r, T0 + 9 * MIN)).toBe(r)
    expect(resumeFocus(s, T0 + 3 * MIN)).toBe(s)
  })

  it('a clock that goes backwards never gives more than the full time', () => {
    const s = newFocusSession('t1', T0)
    expect(remainingMs(s, T0 - 10 * MIN)).toBe(FULL)
  })

  it('"5 more minutes" lights a fresh 5 minute candle from now, unpaused', () => {
    fc.assert(
      fc.property(steps, fc.integer({ min: 0, max: 60 * MIN }), (plan, later) => {
        const { s, now } = play(plan)
        const e = extendFocus(s, now + later)
        expect(e.taskId).toBe('t1')
        expect(isPaused(e)).toBe(false)
        expect(remainingMs(e, now + later)).toBe(EXTRA_MINUTES * MIN)
        expect(minutesLabel(remainingMs(e, now + later))).toBe('5 min')
      }),
      { numRuns: 100 },
    )
  })
})

const task = (id: string, over: Partial<Task> = {}): Task => ({
  id, title: id, dueDate: null, monster: 'bat', isSample: false, createdAt: 1, completedAt: null, ...over,
})
const nana: PersonCandy = {
  kind: 'person', id: 'p1', monster: 'bat', createdAt: 1, jarId: 'jar-friends', isSample: false, name: 'Nana', phone: '555-0101',
  email: 'n@example.com', tags: [], notes: '', rhythm: { n: 7, unit: 'day' }, importantDates: [], lastContactAt: null, snoozedUntil: null, history: [],
}
const withTasks = (...tasks: Task[]): AppState => ({ ...initialAppState, tasks })

describe('focus in the reducer', () => {
  it('starts for a live task, closes the menu, and allows one focus at a time', () => {
    let s: AppState = { ...withTasks(task('a'), task('b')), selectedTaskId: 'a' }
    s = appReducer(s, { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    expect(s.focusSession).toEqual({ taskId: 'a', durationSeconds: 1500, startedAt: T0 })
    expect(s.selectedTaskId).toBeNull()
    const again = appReducer(s, { type: 'START_FOCUS', taskId: 'b', durationMinutes: 25, now: T0 + 5 })
    expect(again).toBe(s)
  })

  it('never starts for a completed task or a Person', () => {
    const s = withTasks(task('done', { completedAt: 5 }))
    expect(appReducer(s, { type: 'START_FOCUS', taskId: 'done', durationMinutes: 25, now: T0 }).focusSession).toBeNull()
    const withPerson: AppState = { ...initialAppState, extra: { ...initialAppState.extra, persons: [nana] } }
    expect(appReducer(withPerson, { type: 'START_FOCUS', taskId: 'p1', durationMinutes: 25, now: T0 }).focusSession).toBeNull()
  })

  it('pauses, resumes and extends', () => {
    let s = appReducer(withTasks(task('a')), { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    s = appReducer(s, { type: 'PAUSE_FOCUS', now: T0 + 7 * MIN })
    expect(remainingMs(s.focusSession!, T0 + 60 * MIN)).toBe(18 * MIN)
    s = appReducer(s, { type: 'RESUME_FOCUS', now: T0 + 30 * MIN })
    expect(remainingMs(s.focusSession!, T0 + 31 * MIN)).toBe(17 * MIN)
    s = appReducer(s, { type: 'EXTEND_FOCUS', minutes: 5, now: T0 + 90 * MIN })
    expect(remainingMs(s.focusSession!, T0 + 90 * MIN)).toBe(5 * MIN)
  })

  it('"Yes, crack it" completes with the undo toast, and Undo brings the candy back without the focus', () => {
    let s = appReducer(withTasks(task('a')), { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    s = appReducer(s, { type: 'END_FOCUS', markComplete: true, now: T0 + FULL })
    expect(s.focusSession).toBeNull()
    expect(s.tasks[0]!.completedAt).toBe(T0 + FULL)
    expect(s.pendingUndo).toMatchObject({ action: 'complete' })
    s = appReducer(s, { type: 'UNDO' })
    expect(s.tasks[0]!.completedAt).toBeNull()
    expect(s.focusSession).toBeNull()
  })

  it('"Back in the jar" and Stop end the focus and leave the task as it was', () => {
    const start = withTasks(task('a'))
    let s = appReducer(start, { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    s = appReducer(s, { type: 'END_FOCUS', markComplete: false })
    expect(s.focusSession).toBeNull()
    expect(s.tasks).toEqual(start.tasks)
    expect(s.pendingUndo).toBeNull()
  })

  it('completing the focused task by hand (hold or menu) ends the focus; another task does not', () => {
    let s = appReducer(withTasks(task('a'), task('b')), { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    const other = appReducer(s, { type: 'COMPLETE_TASK', taskId: 'b', now: T0 + 1 })
    expect(other.focusSession?.taskId).toBe('a')
    s = appReducer(s, { type: 'COMPLETE_TASK', taskId: 'a', now: T0 + 1 })
    expect(s.focusSession).toBeNull()
  })

  it('no candy can be selected (and so no menu opens) while focusing; deselecting still works', () => {
    let s = appReducer(withTasks(task('a'), task('b')), { type: 'START_FOCUS', taskId: 'a', durationMinutes: 25, now: T0 })
    expect(appReducer(s, { type: 'SELECT_TASK', taskId: 'b' }).selectedTaskId).toBeNull()
    s = appReducer(s, { type: 'END_FOCUS', markComplete: false })
    expect(appReducer(s, { type: 'SELECT_TASK', taskId: 'b' }).selectedTaskId).toBe('b')
  })

  it('pause, resume and extend do nothing without a session', () => {
    const s = withTasks(task('a'))
    expect(appReducer(s, { type: 'PAUSE_FOCUS', now: 1 })).toBe(s)
    expect(appReducer(s, { type: 'RESUME_FOCUS', now: 1 })).toBe(s)
    expect(appReducer(s, { type: 'EXTEND_FOCUS', minutes: 5, now: 1 })).toBe(s)
  })
})

describe('the Person menu', () => {
  it('has no Focus, in the jar or on the desk; tasks still have it', () => {
    expect(menuItemsFor(nana, false)).not.toContain('focus')
    expect(menuItemsFor(nana, true)).not.toContain('focus')
    expect(menuItemsFor(task('a'), false)).toContain('focus')
  })
})

describe('the saved session', () => {
  it('round trips, clears with null, and is wiped by "Delete all my data"', () => {
    localStorage.clear()
    const s: FocusSession = { taskId: 't1', durationSeconds: 1500, startedAt: T0, pausedAt: T0 + MIN, pausedMs: 30_000 }
    saveFocusSession(s)
    expect(loadFocusSession()).toEqual(s)
    saveFocusSession(null)
    expect(localStorage.getItem(FOCUS_KEY)).toBeNull()
    expect(ALL_KEYS).toContain(FOCUS_KEY)
  })

  it('ignores anything that is not a valid session', () => {
    for (const bad of ['nope', '{}', JSON.stringify({ taskId: '', durationSeconds: 5, startedAt: 1 }), JSON.stringify({ taskId: 'a', durationSeconds: -1, startedAt: 1 })]) {
      localStorage.setItem(FOCUS_KEY, bad)
      expect(loadFocusSession()).toBeNull()
    }
  })
})
