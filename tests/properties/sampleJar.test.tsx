import { fireEvent, render, screen, within } from '@testing-library/react'
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import type { Candy } from '../../src/features/candy/candyTypes'
import { stageOf } from '../../src/features/candy/stageOf'
import { celebrationsOn } from '../../src/features/desk/celebrations'
import { selectDesk } from '../../src/features/desk/selectDesk'
import { recomputeLast } from '../../src/features/people/personHistory'
import { DEFAULT_JAR_IDS } from '../../src/features/jars/jarTypes'
import { SAMPLES_CLEARED } from '../../src/features/people/StartOwnJar'
import { sampleCandies, sampleStats } from '../../src/features/people/sampleCandies'
import { sampleSharedCandies } from '../../src/features/people/sampleShared'
import { clearedToday, currentStreak, recordContact } from '../../src/features/stats/streak'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { splitData } from '../../src/features/tasks/stateData'
import { DECAY_STAGE_ORDER } from '../../src/features/tasks/taskTypes'
import { DataV2Schema } from '../../src/utils/dataSchema'
import { migrateV1 } from '../../src/utils/migrate'
import { DATA_KEY } from '../../src/utils/persistence'

/** The sample jar on a first visit. Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.6 */

describe('sampleCandies', () => {
  it('Validates: Requirements 9.1, 9.2 (fictional, every stage, a birthday today, all marked as samples, valid data)', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date(2020, 0, 1), max: new Date(2040, 11, 31), noInvalidDate: true }), (d) => {
        const now = d.getTime()
        const candies = sampleCandies(now)
        const persons = candies.filter((c): c is PersonCandy => c.kind === 'person')
        expect(persons.length).toBeGreaterThanOrEqual(6)
        expect(candies.every((c) => c.isSample)).toBe(true)
        expect(new Set(persons.map((p) => stageOf(p, now)))).toEqual(new Set(DECAY_STAGE_ORDER))
        expect(celebrationsOn(persons, now).length).toBeGreaterThanOrEqual(1)
        for (const p of persons) {
          if (p.email) expect(p.email).toMatch(/@example\.com$/)
          if (p.phone) expect(p.phone).toMatch(/^555-/)
        }
        expect(new Set(persons.map((p) => p.jarId))).toEqual(
          new Set([DEFAULT_JAR_IDS.clients, DEFAULT_JAR_IDS.leads, DEFAULT_JAR_IDS.friends]),
        )
        expect(DataV2Schema.safeParse({ ...migrateV1([]), candies }).success).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})

describe('sample polish', () => {
  const HALF_HOUR = 30 * 60 * 1000
  it('every sample due time is on the half hour, and every stage still shows', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date(2020, 0, 1), max: new Date(2040, 11, 31), noInvalidDate: true }), (d) => {
        const now = d.getTime()
        const candies = [...sampleCandies(now), ...sampleSharedCandies(now)]
        for (const c of candies) if (c.kind === 'task' && c.dueDate !== null) expect(c.dueDate % HALF_HOUR).toBe(0)
        const tasks = sampleCandies(now).filter((c) => c.kind === 'task')
        expect(new Set(tasks.map((t) => stageOf(t, now)))).toEqual(new Set(DECAY_STAGE_ORDER))
      }),
      { numRuns: 100 },
    )
  })

  it('the sample streak is current (6 days, best 14) and today is not cleared yet', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date(2020, 0, 1), max: new Date(2040, 11, 31), noInvalidDate: true }), (d) => {
        const now = d.getTime()
        const s = sampleStats(now)
        expect(currentStreak(s, now, 1)).toBe(6)
        expect(s.bestStreak).toBe(14)
        expect(clearedToday(s, now)).toBe(false)
        // Reaching out today makes it 7.
        expect(recordContact(s, now).streak).toBe(7)
      }),
      { numRuns: 100 },
    )
  })

  it('"Start my own jar" resets the sample streak', () => {
    const now = Date.now()
    const start = { ...initialAppState, ...splitData({ ...migrateV1([]), candies: sampleCandies(now), stats: sampleStats(now) }) }
    const next = appReducer(start, { type: 'CLEAR_SAMPLES' })
    expect(next.extra.stats).toEqual({ streak: 0, bestStreak: 0, lastContactDay: null })
  })

  it('a first visit shows the sample streak in the stats line', () => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    render(<App />)
    expect(screen.getByTestId('stats-line')).toHaveTextContent('Streak 6 days, best 14')
    expect(screen.getByTestId('stats-line')).not.toHaveTextContent('Cleared')
  })
})

describe('the richer sample jar', () => {
  const now = new Date(2025, 9, 31, 15, 30).getTime()
  const candies = sampleCandies(now)
  const persons = candies.filter((c): c is PersonCandy => c.kind === 'person')
  const tasks = candies.filter((c) => c.kind === 'task')

  it('has 30 candies: 18 people and 12 to-dos, in the four jars', () => {
    expect(candies).toHaveLength(30)
    expect(persons).toHaveLength(18)
    expect(tasks).toHaveLength(12)
    expect(tasks.every((t) => t.jarId === DEFAULT_JAR_IDS.todos)).toBe(true)
    expect(new Set(candies.map((c) => c.jarId)).size).toBe(4)
    expect(new Set(candies.map((c) => c.id)).size).toBe(30)
  })

  it('shows every stage among people and among to-dos', () => {
    expect(new Set(persons.map((p) => stageOf(p, now)))).toEqual(new Set(DECAY_STAGE_ORDER))
    expect(new Set(tasks.map((t) => stageOf(t, now)))).toEqual(new Set(DECAY_STAGE_ORDER))
  })

  it('fills the desk: 4 due people, 3 escaped tasks (2 cursed first, 1 haunted) and a birthday gift', () => {
    const jars = migrateV1([]).jars
    const sel = selectDesk(candies, jars, { deskCap: 5 }, now)
    expect(sel.personDesk).toHaveLength(4)
    expect(sel.cursedTasks.map((t) => stageOf(t, now))).toEqual(['Cursed', 'Cursed', 'Haunted'])
    expect(sel.celebrations).toHaveLength(1)
  })

  it('gives several people a history with calls, texts and notes, newest contact matching Last_Contact', () => {
    const withHistory = persons.filter((p) => p.history.length >= 2)
    expect(withHistory.length).toBeGreaterThanOrEqual(5)
    const types = new Set(persons.flatMap((p) => p.history.map((h) => h.type)))
    for (const t of ['call', 'text', 'email', 'note'] as const) expect(types).toContain(t)
    for (const p of persons) {
      expect(p.lastContactAt).toBe(recomputeLast(p.history))
      expect(p.history.every((h) => h.at <= now)).toBe(true)
    }
  })

  it('uses only fake contact details', () => {
    const text = JSON.stringify(candies)
    expect(text).not.toContain('\u2014')
    for (const p of persons) {
      if (p.email) expect(p.email).toMatch(/^[a-z]+@example\.com$/)
      if (p.phone) expect(p.phone).toMatch(/^555-\d{4}$/)
    }
  })
})

describe('CLEAR_SAMPLES', () => {
  it('Validates: Requirement 9.4 (removes every sample, keeps the user own candies)', () => {
    const now = Date.now()
    const own: Candy = {
      kind: 'person', id: 'mine', monster: 'bat', createdAt: now, jarId: 'jar-friends', isSample: false, name: 'My Friend',
      phone: '', email: '', tags: [], notes: '', rhythm: { n: 7, unit: 'day' }, importantDates: [], lastContactAt: null,
      snoozedUntil: null, history: [],
    }
    const ownTask: Candy = { kind: 'task', id: 't-mine', title: 'Mine', dueDate: null, monster: 'pumpkin', isSample: false, createdAt: now, completedAt: null, jarId: 'jar-todos' }
    const split = splitData({ ...migrateV1([]), candies: [...sampleCandies(now), own, ownTask] })
    const start = { ...initialAppState, tasks: split.tasks, extra: split.extra }
    const next = appReducer(start, { type: 'CLEAR_SAMPLES' })
    expect(next.extra.persons.map((p) => p.id)).toEqual(['mine'])
    expect(next.tasks.map((t) => t.id)).toEqual(['t-mine'])
    expect(Object.keys(next.extra.taskJarIds)).toEqual(['t-mine'])
  })
})

describe('first visit in the app', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
  })

  it('Validates: Requirements 9.1, 9.3 (a first visit shows the sample jar, labelled as samples)', () => {
    render(<App />)
    const labels = screen.getAllByTestId('candy-item').map((c) => c.getAttribute('aria-label'))
    expect(labels.length).toBeGreaterThan(0)
    expect(labels.every((l) => l!.includes(', sample'))).toBe(true)
    // The sample jar is saved, so a reload keeps it until the user clears it.
    const data = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { candies: Candy[] }
    expect(data.candies.every((c) => c.isSample)).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Shelf' }))
    const shelf = within(screen.getByRole('dialog', { name: 'The Shelf' }))
    expect(shelf.getAllByText('Sample').length).toBe(data.candies.length)
  })

  it('Validates: Requirement 9.4 (Start my own jar clears the samples, keeps what the user added, and hides itself)', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    fireEvent.change(within(screen.getByRole('dialog', { name: 'Add a candy' })).getByLabelText('Title'), {
      target: { value: 'My very own task' },
    })
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add a candy' })).getByRole('button', { name: 'Add' }))
    fireEvent.click(screen.getByRole('button', { name: 'Start my own jar' }))
    const data = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { candies: Candy[] }
    expect(data.candies.map((c) => (c.kind === 'task' ? c.title : c.name))).toEqual(['My very own task'])
    expect(screen.queryByRole('button', { name: 'Start my own jar' })).toBeNull()
    expect(screen.getByText(SAMPLES_CLEARED)).toBeInTheDocument()
  })
})
