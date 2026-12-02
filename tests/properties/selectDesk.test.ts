import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { stageOf } from '../../src/features/candy/stageOf'
import { celebrationsOn, localDayKey } from '../../src/features/desk/celebrations'
import {
  CURSED_TASK_CAP,
  selectDesk,
  taskOverdueKey,
} from '../../src/features/desk/selectDesk'
import { DESK_PRIORITY, fitDesk, type DeskReason } from '../../src/features/desk/fitDesk'
import { JAR_CAPACITY } from '../../src/features/jar/jarGeometry'
import { DEFAULT_JARS, type Jar } from '../../src/features/jars/jarTypes'
import { overdueRatio } from '../../src/features/people/personDecay'
import type { ImportantDate, Rhythm } from '../../src/features/people/personTypes'

const DAY = 24 * 3_600_000
const NOW = new Date(2025, 9, 31, 12, 0, 0).getTime()
const JAR_IDS = DEFAULT_JARS.map((j) => j.id)
const jars: Jar[] = DEFAULT_JARS.map((j) => ({ ...j }))

const rhythmArb: fc.Arbitrary<Rhythm> = fc.record({
  n: fc.integer({ min: 1, max: 60 }),
  unit: fc.constantFrom('day', 'week', 'month') as fc.Arbitrary<'day' | 'week' | 'month'>,
})

const personArb = (i: number): fc.Arbitrary<PersonCandy> =>
  fc
    .record({
      name: fc.constantFrom('Ada', 'ada', 'Bo', 'Cy', 'Dee', 'Eli'),
      rhythm: rhythmArb,
      createdAgo: fc.integer({ min: 0, max: 400 }),
      contactAgo: fc.option(fc.integer({ min: 0, max: 400 }), { nil: null }),
      snoozeOffset: fc.option(fc.integer({ min: -3 * DAY, max: 3 * DAY }), { nil: null }),
      jarId: fc.constantFrom(...JAR_IDS),
    })
    .map(
      (r): PersonCandy => ({
        kind: 'person',
        id: `p${i}`,
        monster: 'pumpkin',
        createdAt: NOW - r.createdAgo * DAY,
        jarId: r.jarId,
        isSample: false,
        name: r.name,
        phone: '',
        email: '',
        tags: [],
        notes: '',
        rhythm: r.rhythm,
        importantDates: [],
        lastContactAt: r.contactAgo === null ? null : NOW - r.contactAgo * DAY,
        snoozedUntil: r.snoozeOffset === null ? null : NOW + r.snoozeOffset,
        history: [],
      }),
    )

const taskArb = (i: number): fc.Arbitrary<TaskCandy> =>
  fc
    .record({
      createdAgo: fc.integer({ min: 0, max: 60 }),
      due: fc.option(fc.integer({ min: -30, max: 10 }), { nil: null }),
      jarId: fc.constantFrom(...JAR_IDS),
    })
    .map(
      (r): TaskCandy => ({
        kind: 'task',
        id: `t${i}`,
        title: `Task ${i}`,
        dueDate: r.due === null ? null : NOW + r.due * DAY,
        monster: 'bat',
        isSample: false,
        createdAt: NOW - r.createdAgo * DAY,
        completedAt: null,
        jarId: r.jarId,
      }),
    )

/** Persons and Tasks with unique ids. */
const candiesArb = (maxPersons: number, maxTasks: number): fc.Arbitrary<Candy[]> =>
  fc
    .tuple(fc.integer({ min: 0, max: maxPersons }), fc.integer({ min: 0, max: maxTasks }))
    .chain(([np, nt]) =>
      fc.tuple(
        fc.tuple(...Array.from({ length: np }, (_, i) => personArb(i))),
        fc.tuple(...Array.from({ length: nt }, (_, i) => taskArb(i))),
      ),
    )
    .map(([ps, ts]) => [...(ps as PersonCandy[]), ...(ts as TaskCandy[])])

const capArb = fc.integer({ min: 1, max: 20 })
const RUNS = { numRuns: 150 }

describe('Property 9: Desk selection invariants', () => {
  it('Validates: Requirements 5.1, 5.2, 5.4, 5.16, 5.17 (persons)', () => {
    fc.assert(
      fc.property(candiesArb(30, 10), capArb, (candies, deskCap) => {
        const sel = selectDesk(candies, jars, { deskCap }, NOW)
        const persons = candies.filter((c): c is PersonCandy => c.kind === 'person')
        const eligible = persons.filter((p) => {
          const s = stageOf(p, NOW)
          return (s === 'Haunted' || s === 'Cursed') && !(p.snoozedUntil !== null && p.snoozedUntil > NOW)
        })
        expect(sel.personDesk.length).toBe(Math.min(deskCap, eligible.length))
        expect(sel.personDueCount).toBe(sel.personDesk.length)
        const ids = new Set(sel.personDesk.map((p) => p.id))
        for (const p of sel.personDesk) {
          expect(['Haunted', 'Cursed']).toContain(stageOf(p, NOW))
          expect(p.snoozedUntil === null || p.snoozedUntil <= NOW).toBe(true)
        }
        // Ratio descending, ties by name ascending.
        for (let i = 1; i < sel.personDesk.length; i++) {
          const a = sel.personDesk[i - 1]!
          const b = sel.personDesk[i]!
          const ra = overdueRatio(a, NOW)
          const rb = overdueRatio(b, NOW)
          expect(ra).toBeGreaterThanOrEqual(rb)
          if (ra === rb) expect(a.name.toLowerCase() <= b.name.toLowerCase()).toBe(true)
        }
        // Any excluded eligible Person is no more overdue than the last selected.
        const last = sel.personDesk[sel.personDesk.length - 1]
        for (const p of eligible) {
          if (!ids.has(p.id) && last) {
            expect(overdueRatio(p, NOW)).toBeLessThanOrEqual(overdueRatio(last, NOW))
          }
        }
      }),
      RUNS,
    )
  })

  it('Validates: Requirements 5.4, 5.16, 5.17 (Haunted and Cursed Tasks cap of 3, Cursed first, separate from the Desk_Cap)', () => {
    fc.assert(
      fc.property(candiesArb(15, 25), capArb, (candies, deskCap) => {
        const sel = selectDesk(candies, jars, { deskCap }, NOW)
        const eligible = candies.filter(
          (c): c is TaskCandy =>
            c.kind === 'task' && (stageOf(c, NOW) === 'Cursed' || stageOf(c, NOW) === 'Haunted'),
        )
        const cursedCount = eligible.filter((t) => stageOf(t, NOW) === 'Cursed').length
        expect(sel.cursedTasks.length).toBe(Math.min(CURSED_TASK_CAP, eligible.length))
        for (const t of sel.cursedTasks) expect(['Cursed', 'Haunted']).toContain(stageOf(t, NOW))
        // Cursed tasks sort before Haunted ones, so a Haunted one only shows when the Cursed ones fit.
        const isCursed = (t: TaskCandy) => stageOf(t, NOW) === 'Cursed'
        for (let i = 1; i < sel.cursedTasks.length; i++) {
          const prev = sel.cursedTasks[i - 1]!
          const cur = sel.cursedTasks[i]!
          expect(Number(isCursed(prev))).toBeGreaterThanOrEqual(Number(isCursed(cur)))
          if (isCursed(prev) === isCursed(cur)) {
            expect(taskOverdueKey(prev)).toBeLessThanOrEqual(taskOverdueKey(cur))
          }
        }
        expect(sel.cursedTasks.filter(isCursed).length).toBe(Math.min(CURSED_TASK_CAP, cursedCount))
        // A left-out task is never ahead of the last chosen one in its own stage.
        const chosen = new Set(sel.cursedTasks.map((t) => t.id))
        const last = sel.cursedTasks[sel.cursedTasks.length - 1]
        for (const t of eligible) {
          if (chosen.has(t.id) || !last) continue
          expect(Number(isCursed(last))).toBeGreaterThanOrEqual(Number(isCursed(t)))
          if (isCursed(last) === isCursed(t)) {
            expect(taskOverdueKey(t)).toBeGreaterThanOrEqual(taskOverdueKey(last))
          }
        }
        // The Person count never depends on the Cursed Tasks.
        const personsOnly = selectDesk(
          candies.filter((c) => c.kind === 'person'),
          jars,
          { deskCap },
          NOW,
        )
        expect(sel.personDesk.map((p) => p.id)).toEqual(personsOnly.personDesk.map((p) => p.id))
      }),
      RUNS,
    )
  })

  describe('task stages on the desk', () => {
    const task = (id: string, dueHours: number): TaskCandy => ({
      kind: 'task',
      id,
      title: id,
      dueDate: NOW + dueHours * 3_600_000,
      monster: 'bat',
      isSample: false,
      createdAt: NOW - 30 * DAY,
      completedAt: null,
      jarId: JAR_IDS[0]!,
    })
    const deskIds = (candies: TaskCandy[]) =>
      selectDesk(candies, jars, { deskCap: 5 }, NOW).cursedTasks.map((t) => t.id)
    it('Validates: Requirement 5.4 (a Haunted task is on the desk)', () => {
      const haunted = task('haunted', -1)
      expect(stageOf(haunted, NOW)).toBe('Haunted')
      expect(deskIds([haunted])).toEqual(['haunted'])
    })
    it('Validates: Requirement 5.4 (a Spooky task is not on the desk)', () => {
      const spooky = task('spooky', 10)
      expect(stageOf(spooky, NOW)).toBe('Spooky')
      expect(deskIds([spooky])).toEqual([])
    })
    it('Validates: Requirement 5.4 (Cursed tasks sort before Haunted ones, and the cap of 3 still holds)', () => {
      const candies = [task('h1', -2), task('c1', -30), task('h2', -10), task('c2', -50), task('h3', 0)]
      expect(deskIds(candies)).toEqual(['c2', 'c1', 'h2'])
    })
  })
  it('Validates: Requirements 5.5, 6.9 (no candy twice, each jar keeps at most 40)', () => {
    const manyTasks = fc
      .integer({ min: 0, max: 120 })
      .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => taskArb(i))))
    fc.assert(
      fc.property(manyTasks, capArb, (tasks, deskCap) => {
        const candies: Candy[] = [...tasks]
        const sel = selectDesk(candies, jars, { deskCap }, NOW)
        const desk = new Set([...sel.personDesk, ...sel.cursedTasks].map((c) => c.id))
        const overflowIds = Object.values(sel.overflow).flatMap((l) => l.map((c) => c.id))
        // Not in both the desk and the overflow, and not overflowed twice.
        expect(new Set(overflowIds).size).toBe(overflowIds.length)
        for (const id of overflowIds) expect(desk.has(id)).toBe(false)
        for (const jar of jars) {
          const inJarCount = candies.filter((c) => c.jarId === jar.id && !desk.has(c.id)).length
          const over = sel.overflow[jar.id] ?? []
          expect(inJarCount - over.length).toBeLessThanOrEqual(JAR_CAPACITY)
          expect(over.length).toBe(Math.max(0, inJarCount - JAR_CAPACITY))
        }
      }),
      RUNS,
    )
  })
})

describe('Property 10: Snooze affects only eligibility', () => {
  it('Validates: Requirements 5.13, 5.14', () => {
    fc.assert(
      fc.property(personArb(0), capArb, fc.integer({ min: 1, max: 24 * 3_600_000 }), (base, deskCap, span) => {
        const snoozedUntil = NOW + span
        const snoozed: PersonCandy = { ...base, snoozedUntil }
        const free: PersonCandy = { ...base, snoozedUntil: null }
        // The stage does not depend on the snooze.
        expect(stageOf(snoozed, NOW)).toBe(stageOf(free, NOW))
        // While snoozed it is never on the desk.
        expect(selectDesk([snoozed], jars, { deskCap }, NOW).personDesk).toHaveLength(0)
        expect(selectDesk([snoozed], jars, { deskCap }, snoozedUntil - 1).personDesk).toHaveLength(0)
        // At the snooze end it is eligible again, exactly when it would be without a snooze.
        const after = selectDesk([snoozed], jars, { deskCap }, snoozedUntil).personDesk.length
        const without = selectDesk([free], jars, { deskCap }, snoozedUntil).personDesk.length
        expect(after).toBe(without)
      }),
      RUNS,
    )
  })
})

const dateArb: fc.Arbitrary<ImportantDate> = fc
  .record({
    month: fc.integer({ min: 1, max: 12 }),
    day: fc.integer({ min: 1, max: 31 }),
    year: fc.option(fc.integer({ min: 1930, max: 2030 }), { nil: undefined }),
    kind: fc.constantFrom('birthday', 'home', 'custom') as fc.Arbitrary<'birthday' | 'home' | 'custom'>,
  })
  .filter((d) => d.month !== 2 || d.day <= 29)
  .filter((d) => [4, 6, 9, 11].includes(d.month) === false || d.day <= 30)
  .map((d): ImportantDate => {
    const { year, ...rest } = d
    return { id: 'd0', ...rest, ...(year !== undefined ? { year } : {}) }
  })

function personWithDates(dates: ImportantDate[]): PersonCandy {
  return {
    kind: 'person',
    id: 'pp',
    monster: 'bat',
    createdAt: NOW - 100 * DAY,
    jarId: 'jar-friends',
    isSample: false,
    name: 'Mina',
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n: 30, unit: 'day' },
    importantDates: dates,
    lastContactAt: NOW - 100 * DAY,
    snoozedUntil: null,
    history: [],
  }
}

const dayArb = fc
  .date({ min: new Date(2000, 0, 1), max: new Date(2040, 11, 31), noInvalidDate: true })
  .map((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 9, 30).getTime())

describe('Property 11: Celebrations', () => {
  it('Validates: Requirements 2.8, 2.9, 5.6, 5.7 (present exactly on the matching local day)', () => {
    fc.assert(
      fc.property(dateArb, dayArb, (date, now) => {
        const today = new Date(now)
        const nonLeap = new Date(today.getFullYear(), 1, 29).getMonth() !== 1
        const expected =
          date.month === 2 && date.day === 29 && nonLeap
            ? today.getMonth() === 1 && today.getDate() === 28
            : date.month === today.getMonth() + 1 && date.day === today.getDate()
        const out = celebrationsOn([personWithDates([date])], now)
        expect(out.length).toBe(expected ? 1 : 0)
        if (expected) {
          expect(out[0]!.id).toBe(`celebration:pp:${date.id}:${localDayKey(now)}`)
          expect(out[0]!.age).toBe(
            date.year !== undefined && today.getFullYear() - date.year >= 0
              ? today.getFullYear() - date.year
              : null,
          )
        }
      }),
      RUNS,
    )
  })

  it('Validates: Requirement 2.9 (Feb 29 in leap and non-leap years)', () => {
    const leapDay = { id: 'd', kind: 'birthday' as const, month: 2, day: 29 }
    const person = personWithDates([leapDay])
    const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime()
    // Leap year: only Feb 29.
    expect(celebrationsOn([person], at(2024, 2, 29))).toHaveLength(1)
    expect(celebrationsOn([person], at(2024, 2, 28))).toHaveLength(0)
    expect(celebrationsOn([person], at(2024, 3, 1))).toHaveLength(0)
    // Non-leap year: Feb 28 stands in.
    expect(celebrationsOn([person], at(2025, 2, 28))).toHaveLength(1)
    expect(celebrationsOn([person], at(2025, 3, 1))).toHaveLength(0)
    // 1900 and 2100 are not leap years, 2000 is.
    expect(celebrationsOn([person], at(2100, 2, 28))).toHaveLength(1)
    expect(celebrationsOn([person], at(2000, 2, 28))).toHaveLength(0)
    expect(celebrationsOn([person], at(2000, 2, 29))).toHaveLength(1)
  })

  it('Validates: Requirements 5.6, 5.7 (celebrations never change the desk or the count)', () => {
    fc.assert(
      fc.property(candiesArb(20, 6), capArb, (candies, deskCap) => {
        const today = new Date(NOW)
        const withDates = candies.map((c): Candy =>
          c.kind === 'person'
            ? {
                ...c,
                importantDates: [
                  { id: 'today', kind: 'birthday', month: today.getMonth() + 1, day: today.getDate() },
                ],
              }
            : c,
        )
        const a = selectDesk(candies, jars, { deskCap }, NOW)
        const b = selectDesk(withDates, jars, { deskCap }, NOW)
        expect(b.personDesk.map((p) => p.id)).toEqual(a.personDesk.map((p) => p.id))
        expect(b.personDueCount).toBe(a.personDueCount)
        expect(a.celebrations).toHaveLength(0)
        expect(b.celebrations).toHaveLength(candies.filter((c) => c.kind === 'person').length)
      }),
      RUNS,
    )
  })
})

describe('Property 12: Crowding keeps priority and counts', () => {
  const reasonArb = fc.constantFrom<DeskReason>('celebration', 'person', 'cursed', 'overflow')
  it('Validates: Requirements 5.2, 5.5, 5.18', () => {
    fc.assert(
      fc.property(
        fc.array(reasonArb, { maxLength: 40 }),
        fc.integer({ min: 0, max: 12 }),
        (reasons, slots) => {
          const entries = reasons.map((reason, i) => ({ reason, i }))
          const fit = fitDesk(entries, slots)
          expect(fit.visible.length).toBeLessThanOrEqual(slots)
          expect(fit.visible.length + fit.hidden).toBe(entries.length)
          expect(fit.showChip).toBe(fit.hidden > 0 && slots >= 1)
          // The chip takes a slot, so a crowded desk shows one item fewer.
          if (fit.showChip) expect(fit.visible.length).toBe(slots - 1)
          // No higher priority item hidden while a lower one shows.
          const rank = (e: { reason: DeskReason }) => DESK_PRIORITY.indexOf(e.reason)
          const shown = new Set(fit.visible)
          const worstShown = Math.max(...fit.visible.map(rank), -1)
          for (const e of entries) if (!shown.has(e)) expect(rank(e)).toBeGreaterThanOrEqual(worstShown)
          // Input order is kept within one priority.
          for (let i = 1; i < fit.visible.length; i++) {
            const a = fit.visible[i - 1]!
            const b = fit.visible[i]!
            expect(rank(a)).toBeLessThanOrEqual(rank(b))
            if (rank(a) === rank(b)) expect(a.i).toBeLessThan(b.i)
          }
        },
      ),
      RUNS,
    )
  })

  it('shows everything with no chip when it fits', () => {
    const entries = [{ reason: 'person' as const }, { reason: 'cursed' as const }]
    expect(fitDesk(entries, 2)).toEqual({ visible: entries, hidden: 0, showChip: false })
  })
})
