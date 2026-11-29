import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { selectDesk } from '../../src/features/desk/selectDesk'
import { DEFAULT_JARS } from '../../src/features/jars/jarTypes'
import { layoutPile } from '../../src/features/jar/jarPileLayout'
import { diffZoneEvents, runQueue, type ZoneSnapshot } from '../../src/features/jar/lidQueue'

/**
 * Property 22: Zone events and lid queue.
 * Validates: Requirements 5.1, 6.7, 4.4
 */
const DAY = 86_400_000
const NOW = new Date(2025, 9, 31, 12).getTime()
const jars = DEFAULT_JARS.map((j) => ({ ...j }))

function person(i: number, contactAgoDays: number, snoozed: boolean): PersonCandy {
  return {
    kind: 'person',
    id: `p${i}`,
    monster: 'bat',
    createdAt: NOW - 400 * DAY,
    jarId: DEFAULT_JARS[i % DEFAULT_JARS.length]!.id,
    isSample: false,
    name: `Person ${i}`,
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt: NOW - contactAgoDays * DAY,
    snoozedUntil: snoozed ? NOW + DAY : null,
    history: [],
  }
}

function task(i: number, dueInDays: number | null): TaskCandy {
  return {
    kind: 'task',
    id: `t${i}`,
    title: `Task ${i}`,
    dueDate: dueInDays === null ? null : NOW + dueInDays * DAY,
    monster: 'pumpkin',
    isSample: false,
    createdAt: NOW - DAY,
    completedAt: null,
    jarId: 'jar-todos',
  }
}

/** The snapshot JarPile builds from a layout. */
function snapshotOf(candies: Candy[], deskCap: number): ZoneSnapshot {
  const sel = selectDesk(candies, jars, { deskCap }, NOW)
  return new Map(
    layoutPile(candies, sel, false)
      .filter((e) => e.reason !== 'celebration')
      .map((e) => [e.task.id, { zone: e.zone, escaped: e.escaped }] as const),
  )
}

/** A candy state: Person contact age and snooze, or Task due offset. */
const stateArb = fc.record({
  contactAgo: fc.integer({ min: 0, max: 30 }),
  snoozed: fc.boolean(),
  due: fc.option(fc.integer({ min: -5, max: 5 }), { nil: null }),
})

const worldArb = fc
  .record({
    persons: fc.integer({ min: 0, max: 10 }),
    tasks: fc.integer({ min: 0, max: 8 }),
    deskCap: fc.integer({ min: 1, max: 6 }),
  })
  .chain(({ persons, tasks, deskCap }) =>
    fc.record({
      deskCap: fc.constant(deskCap),
      before: fc.array(stateArb, { minLength: persons + tasks, maxLength: persons + tasks }),
      after: fc.array(stateArb, { minLength: persons + tasks, maxLength: persons + tasks }),
      persons: fc.constant(persons),
    }),
  )

function build(states: { contactAgo: number; snoozed: boolean; due: number | null }[], persons: number): Candy[] {
  return states.map((s, i) => (i < persons ? person(i, s.contactAgo, s.snoozed) : task(i, s.due)))
}

describe('Property 22: Zone events and lid queue', () => {
  it('Validates: Requirements 5.1, 6.7, 4.4 (escape for jar to desk as escaped, add for desk to jar no longer escaped, nothing else)', () => {
    fc.assert(
      fc.property(worldArb, ({ deskCap, before, after, persons }) => {
        const prev = snapshotOf(build(before, persons), deskCap)
        const next = snapshotOf(build(after, persons), deskCap)
        const events = diffZoneEvents(prev, next)
        for (const [id, n] of next) {
          const p = prev.get(id)!
          const escape = p.zone === 'jar' && n.zone === 'desk' && n.escaped
          const back = p.zone === 'desk' && p.escaped && n.zone === 'jar' && !n.escaped
          const kinds = events.filter((e) => e.id === id).map((e) => e.kind)
          expect(kinds).toEqual(escape ? ['escape'] : back ? ['add'] : [])
        }
        // Each event is about a candy that moved between zones, never an overflow shuffle.
        for (const e of events) expect(prev.get(e.id)!.zone).not.toBe(next.get(e.id)!.zone)
        // N events give N open and close pairs.
        const trace = runQueue(events)
        expect(trace.filter((t) => t.phase === 'opening')).toHaveLength(events.length)
        expect(trace.filter((t) => t.phase === 'closing')).toHaveLength(events.length)
      }),
      { numRuns: 150 },
    )
  })

  it('Validates: Requirement 4.4 (Reached out brings a desk Person back with one add)', () => {
    const due = person(0, 14, false)
    const prev = snapshotOf([due], 5)
    expect(prev.get('p0')).toEqual({ zone: 'desk', escaped: true })
    const next = snapshotOf([{ ...due, lastContactAt: NOW }], 5)
    expect(diffZoneEvents(prev, next)).toEqual([{ kind: 'add', id: 'p0' }])
  })

  it('Validates: Requirement 5.1 (a Person that turns due escapes once, and Not today sends it back)', () => {
    const fresh = person(0, 1, false)
    const due = person(0, 14, false)
    const snoozed = person(0, 14, true)
    expect(diffZoneEvents(snapshotOf([fresh], 5), snapshotOf([due], 5))).toEqual([{ kind: 'escape', id: 'p0' }])
    expect(diffZoneEvents(snapshotOf([due], 5), snapshotOf([snoozed], 5))).toEqual([{ kind: 'add', id: 'p0' }])
  })

  it('Validates: Requirement 6.7 (a candy that only overflows makes no event)', () => {
    // 40 old tasks fill the jar. A new one overflows, and removing an old one lets it in: both silent.
    const fill = Array.from({ length: 40 }, (_, i) => ({ ...task(i, null), createdAt: NOW - DAY - (100 - i) }))
    const extra = { ...task(99, null), createdAt: NOW - 10 }
    const full = snapshotOf([...fill, extra], 5)
    expect(full.get('t99')).toEqual({ zone: 'desk', escaped: false })
    const roomy = snapshotOf([...fill.slice(1), extra], 5)
    expect(roomy.get('t99')).toEqual({ zone: 'jar', escaped: false })
    expect(diffZoneEvents(full, roomy)).toEqual([])
  })
})
