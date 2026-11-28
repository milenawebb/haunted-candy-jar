import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { DEFAULT_JARS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { appReducer, initialAppState, type AppState } from '../../src/features/tasks/taskReducer'
import type { Task } from '../../src/features/tasks/taskTypes'

/** Validates: Requirement 6.11 (move a Candy to another jar) */

const JAR_IDS = DEFAULT_JARS.map((j) => j.id)

const task: Task = {
  id: 't1',
  title: 'Water the ferns',
  dueDate: null,
  monster: 'mummy',
  isSample: false,
  createdAt: 1,
  completedAt: null,
}

const person: PersonCandy = {
  kind: 'person',
  id: 'p1',
  monster: 'bat',
  createdAt: 1,
  jarId: 'jar-clients',
  deskPos: { x: 10, y: 20 },
  isSample: false,
  name: 'Wanda',
  phone: '',
  email: '',
  tags: [],
  notes: '',
  rhythm: { n: 7, unit: 'day' },
  importantDates: [],
  lastContactAt: 5,
  snoozedUntil: null,
  history: [{ id: 'h', at: 5, type: 'call' }],
}

const base: AppState = {
  ...initialAppState,
  tasks: [task],
  extra: { ...initialAppState.extra, persons: [person] },
}

describe('MOVE_CANDY', () => {
  it('moves a Person and keeps everything else', () => {
    const next = appReducer(base, { type: 'MOVE_CANDY', id: 'p1', jarId: 'jar-leads' })
    expect(next.extra.persons[0]).toEqual({ ...person, jarId: 'jar-leads' })
    expect(next.tasks).toBe(base.tasks)
  })

  it('moves a Task through taskJarIds and keeps the Task itself', () => {
    const next = appReducer(base, { type: 'MOVE_CANDY', id: 't1', jarId: 'jar-friends' })
    expect(next.extra.taskJarIds).toEqual({ t1: 'jar-friends' })
    expect(next.tasks).toBe(base.tasks)
    expect(next.extra.persons).toBe(base.extra.persons)
  })

  it('rejects an unknown jar or an unknown candy', () => {
    expect(appReducer(base, { type: 'MOVE_CANDY', id: 'p1', jarId: 'nope' })).toBe(base)
    expect(appReducer(base, { type: 'MOVE_CANDY', id: 't1', jarId: 'nope' })).toBe(base)
    expect(appReducer(base, { type: 'MOVE_CANDY', id: 'ghost', jarId: 'jar-leads' })).toBe(base)
  })

  it('does not mutate the previous state (property)', () => {
    fc.assert(
      fc.property(fc.constantFrom('p1', 't1'), fc.constantFrom(...JAR_IDS), (id, jarId) => {
        const before = JSON.stringify(base)
        const next = appReducer(base, { type: 'MOVE_CANDY', id, jarId })
        expect(JSON.stringify(base)).toBe(before)
        expect(appReducer(base, { type: 'MOVE_CANDY', id, jarId })).toEqual(next)
        // Moving twice to the same jar is the same as moving once.
        expect(appReducer(next, { type: 'MOVE_CANDY', id, jarId })).toEqual(next)
      }),
      { numRuns: 100 },
    )
  })
})
