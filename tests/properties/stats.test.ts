import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { freshnessScore } from '../../src/features/stats/freshness'
import { clearedToday, currentStreak, dayKey, previousDayKey, recordContact } from '../../src/features/stats/streak'
import { personDecay } from '../../src/features/people/personDecay'
import { appReducer, initialAppState, type AppState } from '../../src/features/tasks/taskReducer'
import { DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'

const NUM_RUNS = 100
const DAY = 86_400_000
const T0 = new Date(2024, 0, 10, 9, 0, 0).getTime()

const personArb: fc.Arbitrary<PersonCandy> = fc
  .record({
    n: fc.integer({ min: 1, max: 60 }),
    unit: fc.constantFrom<'day' | 'week' | 'month'>('day', 'week', 'month'),
    ago: fc.option(fc.integer({ min: 0, max: 800 * DAY }), { nil: null }),
    snoozed: fc.boolean(),
  })
  .map(({ n, unit, ago, snoozed }) => ({
    kind: 'person' as const,
    id: 'p1',
    monster: 'pumpkin',
    createdAt: T0 - 900 * DAY,
    jarId: 'jar-friends',
    isSample: false,
    name: 'Mina Moonbeam',
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n, unit },
    importantDates: [],
    lastContactAt: ago === null ? null : T0 - ago,
    snoozedUntil: snoozed ? T0 + DAY : null,
    history: [],
  })) as fc.Arbitrary<PersonCandy>

describe('freshness and streak', () => {
  // Feature: haunted-contacts, Property 17: Freshness score bounds
  it('Property 17: score is null when empty, else the rounded share of Fresh, Dull and Spooky. Validates: Requirements 10.1, 10.2, 10.3', () => {
    expect(freshnessScore([], T0)).toBeNull()
    fc.assert(
      fc.property(fc.array(personArb, { minLength: 1, maxLength: 12 }), fc.integer({ min: 0, max: 400 * DAY }), (persons, delta) => {
        const now = T0 + delta
        const score = freshnessScore(persons, now)
        expect(score).not.toBeNull()
        expect(Number.isInteger(score)).toBe(true)
        expect(score).toBeGreaterThanOrEqual(0)
        expect(score).toBeLessThanOrEqual(100)
        const good = persons.filter((p) => ['Fresh', 'Dull', 'Spooky'].includes(personDecay(p, now))).length
        expect(score).toBe(Math.round((100 * good) / persons.length))
      }),
      { numRuns: NUM_RUNS },
    )
  })

  // Feature: haunted-contacts, Property 18: Streak rules
  type Ev = { kind: 'log' | 'snooze' | 'note' | 'wait'; gap: number }
  const evArb: fc.Arbitrary<Ev> = fc.record({
    kind: fc.constantFrom<Ev['kind']>('log', 'snooze', 'note', 'wait'),
    gap: fc.integer({ min: 0, max: 3 * DAY }),
  })
  const start: AppState = {
    ...initialAppState,
    extra: {
      ...initialAppState.extra,
      stats: { ...DEFAULT_STATS },
      persons: [
        {
          kind: 'person',
          id: 'p1',
          monster: 'pumpkin',
          createdAt: T0 - DAY,
          jarId: 'jar-friends',
          isSample: false,
          name: 'Mina Moonbeam',
          phone: '',
          email: '',
          tags: [],
          notes: '',
          rhythm: { n: 7, unit: 'day' },
          importantDates: [],
          lastContactAt: T0 - 30 * DAY,
          snoozedUntil: null,
          history: [],
        } as PersonCandy,
      ],
    },
  }

  it('Property 18: only LOG_CONTACT counts, days reset the streak, best is kept. Validates: Requirements 10.4, 10.5, 10.6, 10.7, 10.8', () => {
    fc.assert(
      fc.property(fc.array(evArb, { maxLength: 30 }), (events) => {
        let state = start
        let now = T0
        let i = 0
        for (const ev of events) {
          now += ev.gap
          i++
          const statsBefore = state.extra.stats
          if (ev.kind === 'log') {
            state = appReducer(state, { type: 'LOG_CONTACT', id: 'p1', entryId: `e${i}`, contactType: 'call', now })
            // Same local day twice leaves the streak alone.
            if (statsBefore.lastContactDay === dayKey(now)) expect(state.extra.stats).toEqual(statsBefore)
            else expect(state.extra.stats.lastContactDay).toBe(dayKey(now))
          } else if (ev.kind === 'snooze') {
            state = appReducer(state, { type: 'SNOOZE_PERSON', id: 'p1', now })
            expect(state.extra.stats).toEqual(statsBefore)
          } else if (ev.kind === 'note') {
            state = appReducer(state, { type: 'ADD_NOTE', id: 'p1', entryId: `e${i}`, note: 'hi', now })
            expect(state.extra.stats).toEqual(statsBefore)
          }
          const s = state.extra.stats
          expect(s.streak).toBeLessThanOrEqual(s.bestStreak)
          expect(s.bestStreak).toBeGreaterThanOrEqual(statsBefore.bestStreak)
          const shown = currentStreak(s, now, 1)
          expect(shown).toBeLessThanOrEqual(s.bestStreak)
          if (s.lastContactDay !== dayKey(now) && s.lastContactDay !== previousDayKey(now)) expect(shown).toBe(0)
          expect(currentStreak(s, now, 0)).toBe(s.streak)
          expect(clearedToday(s, now)).toBe(s.lastContactDay === dayKey(now))
        }
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('recordContact is idempotent within a local day and steps by calendar day. Validates: Requirements 10.6, 10.7', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 2000 }), fc.integer({ min: 0, max: 20 }), (days, extra) => {
        const now = T0 + days * DAY
        const once = recordContact({ ...DEFAULT_STATS }, now)
        expect(recordContact(once, now + extra * 60_000)).toEqual(once)
        const next = new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate() + 1, 8).getTime()
        const two = recordContact(once, next)
        expect(two.streak).toBe(2)
        expect(two.bestStreak).toBe(2)
      }),
      { numRuns: NUM_RUNS },
    )
  })
})
