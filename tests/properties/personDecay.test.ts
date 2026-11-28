import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { addRhythm, periodOf } from '../../src/features/people/rhythm'
import {
  elapsedAndPeriod,
  personDecay,
} from '../../src/features/people/personDecay'
import { stageOf } from '../../src/features/candy/stageOf'
import { decayFunction } from '../../src/features/tasks/decayFunction'
import {
  DECAY_STAGE_ORDER,
  type DecayStage,
} from '../../src/features/tasks/taskTypes'
import type {
  PersonCandy,
  Rhythm,
} from '../../src/features/people/personTypes'
import type { TaskCandy } from '../../src/features/candy/candyTypes'

const DAY = 24 * 3_600_000
const ordinal = (s: DecayStage) => DECAY_STAGE_ORDER.indexOf(s)

function makePerson(
  rhythm: Rhythm,
  createdAt: number,
  lastContactAt: number | null,
): PersonCandy {
  return {
    kind: 'person',
    id: 'p',
    monster: 'pumpkin',
    createdAt,
    jarId: 'jar-friends',
    isSample: false,
    name: 'Mina',
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm,
    importantDates: [],
    lastContactAt,
    snoozedUntil: null,
    history: [],
  }
}

const anchorArb = fc
  .date({
    min: new Date(2000, 0, 1),
    max: new Date(2040, 11, 31),
    noInvalidDate: true,
  })
  .map((d) => d.getTime())

const rhythmArb: fc.Arbitrary<Rhythm> = fc.record({
  n: fc.integer({ min: 1, max: 365 }),
  unit: fc.constantFrom('day', 'week', 'month') as fc.Arbitrary<
    'day' | 'week' | 'month'
  >,
})

/** Independent reference using BigInt cross-multiplication. */
function referenceStage(elapsed: number, period: number): DecayStage {
  const e = BigInt(elapsed)
  const p = BigInt(period)
  if (2n * e < p) return 'Fresh'
  if (5n * e < 4n * p) return 'Dull'
  if (e < p) return 'Spooky'
  if (2n * e <= 3n * p) return 'Haunted'
  return 'Cursed'
}

describe('Property 1: Person decay thresholds', () => {
  it('matches the five integer rules for any anchor, rhythm, and now. Validates: Requirements 3.1, 3.2, 3.6', () => {
    fc.assert(
      fc.property(
        anchorArb,
        rhythmArb,
        fc.integer({ min: -400 * DAY, max: 1000 * DAY }),
        fc.boolean(),
        (anchor, rhythm, offset, hasContact) => {
          const p = hasContact
            ? makePerson(rhythm, anchor - 5 * DAY, anchor)
            : makePerson(rhythm, anchor, null)
          const now = anchor + offset
          const { elapsed, period } = elapsedAndPeriod(p, now)
          expect(elapsed).toBe(offset)
          expect(personDecay(p, now)).toBe(referenceStage(elapsed, period))
        },
      ),
      { numRuns: 200 },
    )
  })

  it('is exact at r = 0.5, 0.8, 1.0, 1.5 and one ms either side. Validates: Requirements 3.2, 3.6', () => {
    fc.assert(
      fc.property(
        anchorArb,
        fc.integer({ min: 1, max: 365 }),
        fc.constantFrom('day', 'week') as fc.Arbitrary<'day' | 'week'>,
        (anchor, n, unit) => {
          const p = makePerson({ n, unit }, anchor, null)
          const period = periodOf(anchor, p.rhythm)
          // Day and week periods are multiples of 24 h, so these are integers.
          const at = (num: number, den: number) =>
            anchor + (period * num) / den
          expect(personDecay(p, at(1, 2) - 1)).toBe('Fresh')
          expect(personDecay(p, at(1, 2))).toBe('Dull')
          expect(personDecay(p, at(4, 5) - 1)).toBe('Dull')
          expect(personDecay(p, at(4, 5))).toBe('Spooky')
          expect(personDecay(p, at(1, 1) - 1)).toBe('Spooky')
          expect(personDecay(p, at(1, 1))).toBe('Haunted')
          expect(personDecay(p, at(3, 2))).toBe('Haunted')
          expect(personDecay(p, at(3, 2) + 1)).toBe('Cursed')
        },
      ),
      { numRuns: 100 },
    )
  })

  it('counts from createdAt when no contact is logged. Validates: Requirement 3.3', () => {
    const created = new Date(2025, 0, 10).getTime()
    const p = makePerson({ n: 10, unit: 'day' }, created, null)
    expect(personDecay(p, created + 4 * DAY)).toBe('Fresh')
    expect(personDecay(p, created + 5 * DAY)).toBe('Dull')
    const contacted = makePerson({ n: 10, unit: 'day' }, created, created + 9 * DAY)
    expect(personDecay(contacted, created + 10 * DAY)).toBe('Fresh')
  })

  it('treats an anchor in the future as Fresh. Validates: Requirement 3.2', () => {
    const p = makePerson({ n: 1, unit: 'day' }, 10 * DAY, null)
    expect(personDecay(p, 0)).toBe('Fresh')
  })
})

describe('Property 2: Person decay is monotonic', () => {
  it('stage never goes backward as time moves forward. Validates: Requirements 3.3, 3.4, 3.5', () => {
    fc.assert(
      fc.property(
        anchorArb,
        rhythmArb,
        fc.integer({ min: -30 * DAY, max: 800 * DAY }),
        fc.integer({ min: -30 * DAY, max: 800 * DAY }),
        fc.boolean(),
        (anchor, rhythm, a, b, hasContact) => {
          const p = hasContact
            ? makePerson(rhythm, anchor - DAY, anchor)
            : makePerson(rhythm, anchor, null)
          const t1 = anchor + Math.min(a, b)
          const t2 = anchor + Math.max(a, b)
          expect(ordinal(stageOf(p, t1))).toBeLessThanOrEqual(
            ordinal(stageOf(p, t2)),
          )
        },
      ),
      { numRuns: 300 },
    )
  })

  it('holds for month-end anchors. Validates: Requirement 3.4', () => {
    const anchors = [
      new Date(2025, 0, 31, 9).getTime(),
      new Date(2024, 0, 31, 9).getTime(),
      new Date(2024, 1, 29, 9).getTime(),
      new Date(2023, 7, 31, 23, 59).getTime(),
    ]
    for (const anchor of anchors) {
      for (const n of [1, 2, 3, 12]) {
        const p = makePerson({ n, unit: 'month' }, anchor, null)
        let prev = -1
        for (let d = 0; d <= n * 50; d += 1) {
          const o = ordinal(stageOf(p, anchor + d * DAY))
          expect(o).toBeGreaterThanOrEqual(prev)
          prev = o
        }
      }
    }
  })
})

describe('Property 3: Month period is positive and calendar-correct', () => {
  it('lands n months later, clamps the day, and is after the anchor. Validates: Requirements 2.6, 3.1', () => {
    fc.assert(
      fc.property(anchorArb, fc.integer({ min: 1, max: 365 }), (anchor, n) => {
        const result = addRhythm(anchor, { n, unit: 'month' })
        expect(result).toBeGreaterThan(anchor)
        expect(periodOf(anchor, { n, unit: 'month' })).toBeGreaterThan(0)

        const a = new Date(anchor)
        const r = new Date(result)
        const monthIndex = a.getFullYear() * 12 + a.getMonth() + n
        expect(r.getFullYear() * 12 + r.getMonth()).toBe(monthIndex)
        const lastDay = new Date(
          Math.floor(monthIndex / 12),
          (monthIndex % 12) + 1,
          0,
        ).getDate()
        expect(r.getDate()).toBe(Math.min(a.getDate(), lastDay))
      }),
      { numRuns: 200 },
    )
  })

  it('clamps month-end anchors. Validates: Requirement 2.6', () => {
    const one = { n: 1, unit: 'month' } as const
    const jan31 = new Date(2025, 0, 31, 8, 30).getTime()
    expect(new Date(addRhythm(jan31, one))).toEqual(new Date(2025, 1, 28, 8, 30))
    const jan31Leap = new Date(2024, 0, 31, 8, 30).getTime()
    expect(new Date(addRhythm(jan31Leap, one))).toEqual(
      new Date(2024, 1, 29, 8, 30),
    )
    const feb29 = new Date(2024, 1, 29, 8, 30).getTime()
    expect(new Date(addRhythm(feb29, { n: 12, unit: 'month' }))).toEqual(
      new Date(2025, 1, 28, 8, 30),
    )
    expect(new Date(addRhythm(feb29, { n: 48, unit: 'month' }))).toEqual(
      new Date(2028, 1, 29, 8, 30),
    )
    const mar31 = new Date(2025, 2, 31, 8, 30).getTime()
    expect(new Date(addRhythm(mar31, one))).toEqual(new Date(2025, 3, 30, 8, 30))
  })

  it('uses fixed 24 h units for days and weeks. Validates: Requirement 3.1', () => {
    expect(addRhythm(0, { n: 3, unit: 'day' })).toBe(3 * DAY)
    expect(addRhythm(0, { n: 2, unit: 'week' })).toBe(14 * DAY)
  })
})

describe('Property 4: Task decay is unchanged', () => {
  it('stageOf equals decayFunction for any Task. Validates: Requirements 1.3, 3.8', () => {
    const taskArb: fc.Arbitrary<TaskCandy> = fc
      .record({
        dueDate: fc.option(fc.integer({ min: 0, max: 4_000_000_000_000 }), {
          nil: null,
        }),
        createdAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
      })
      .map(({ dueDate, createdAt }) => ({
        kind: 'task' as const,
        jarId: 'jar-todos',
        id: 't',
        title: 'x',
        dueDate,
        monster: 'pumpkin' as const,
        isSample: false,
        createdAt,
        completedAt: null,
      }))
    fc.assert(
      fc.property(
        taskArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        (task, now) => {
          expect(stageOf(task, now)).toBe(decayFunction(task, now))
        },
      ),
      { numRuns: 200 },
    )
  })
})
