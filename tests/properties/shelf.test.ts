import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { matchesQuery, normalize, searchCandies, searchText } from '../../src/features/shelf/searchIndex'
import {
  NO_FILTER,
  allTags,
  nextCheckInKey,
  overdueScore,
  passesFilter,
  shelfView,
  sortCandies,
  type ShelfFilter,
  type ShelfSort,
} from '../../src/features/shelf/shelfSort'

/** Properties 13 and 14: search completeness, Shelf sort and filter. Validates: Requirements 7.2, 7.3, 7.4 */

const NOW = new Date(2025, 9, 31, 12).getTime()
const DAY = 86_400_000
const JARS = ['jar-clients', 'jar-leads', 'jar-friends', 'jar-todos']

/** Words with accents and mixed case, so folding is exercised. */
const wordArb = fc.constantFrom('Zoë', 'zoe', 'MINA', 'mïna', 'Bat', 'crème', 'Ghost', 'wanda', 'Ünder', 'pumpkin', 'Owl', 'éclair')
const textArb = fc.array(wordArb, { maxLength: 3 }).map((ws) => ws.join(' '))

const personArb = (i: number): fc.Arbitrary<PersonCandy> =>
  fc
    .record({
      name: textArb.filter((s) => s.length > 0),
      tags: fc.array(fc.constantFrom('vip', 'Neighbor', 'coven', 'Café'), { maxLength: 3 }),
      notes: textArb,
      email: fc.constantFrom('', 'mina@example.com', 'zoe@crypt.io'),
      phone: fc.constantFrom('', '555-0142', '+1 (555) 0199'),
      jarId: fc.constantFrom(...JARS),
      ago: fc.integer({ min: 0, max: 60 }),
      n: fc.integer({ min: 1, max: 30 }),
    })
    .map((r) => ({
      kind: 'person' as const, id: `p${i}`, monster: 'bat' as const, createdAt: NOW - 400 * DAY, jarId: r.jarId,
      isSample: false, name: r.name, phone: r.phone, email: r.email, tags: r.tags, notes: r.notes,
      rhythm: { n: r.n, unit: 'day' as const }, importantDates: [], lastContactAt: NOW - r.ago * DAY,
      snoozedUntil: null, history: [],
    }))

const taskArb = (i: number): fc.Arbitrary<TaskCandy> =>
  fc
    .record({
      title: textArb.filter((s) => s.length > 0),
      due: fc.option(fc.integer({ min: -10, max: 10 }), { nil: null }),
      age: fc.integer({ min: 0, max: 30 }),
      jarId: fc.constantFrom(...JARS),
    })
    .map((r) => ({
      kind: 'task' as const, id: `t${i}`, title: r.title, dueDate: r.due === null ? null : NOW + r.due * DAY,
      monster: 'pumpkin' as const, isSample: false, createdAt: NOW - r.age * DAY, completedAt: null, jarId: r.jarId,
    }))

const candiesArb: fc.Arbitrary<Candy[]> = fc
  .tuple(fc.integer({ min: 0, max: 12 }), fc.integer({ min: 0, max: 12 }))
  .chain(([np, nt]) =>
    fc.tuple(
      fc.tuple(...Array.from({ length: np }, (_, i) => personArb(i))),
      fc.tuple(...Array.from({ length: nt }, (_, i) => taskArb(i))),
    ),
  )
  .map(([ps, ts]) => [...(ps as PersonCandy[]), ...(ts as TaskCandy[])])

/** The raw fields a token may come from. */
function fields(c: Candy): string[] {
  return c.kind === 'task' ? [c.title] : [c.name, ...c.tags, c.notes, c.email, c.phone, c.phone.replace(/\D/g, '')]
}

const RUNS = { numRuns: 200 }

describe('Property 13: Search completeness', () => {
  it('Validates: Requirement 7.2 (a token from any field finds the candy; a token in no field never does)', () => {
    fc.assert(
      fc.property(candiesArb, fc.nat(), fc.nat(), fc.nat(), (candies, pick, at, len) => {
        if (candies.length === 0) return
        const target = candies[pick % candies.length]!
        const fs = fields(target).filter((f) => normalize(f).replace(/\s/g, '').length > 0)
        if (fs.length === 0) return
        const field = normalize(fs[at % fs.length]!)
        const word = field.split(/\s+/).filter(Boolean)[0]!
        const start = at % word.length
        const token = word.slice(start, start + 1 + (len % (word.length - start)))
        const found = searchCandies(candies, token)
        expect(found).toContain(target)
        for (const c of found) expect(fields(c).some((f) => normalize(f).includes(token))).toBe(true)
        for (const c of candies) {
          if (!found.includes(c)) expect(fields(c).some((f) => normalize(f).includes(token))).toBe(false)
        }
      }),
      RUNS,
    )
  })

  it('Validates: Requirement 7.2 (case and accents never change the result)', () => {
    fc.assert(
      fc.property(candiesArb, wordArb, (candies, w) => {
        const base = searchCandies(candies, normalize(w)).map((c) => c.id)
        expect(searchCandies(candies, w.toUpperCase()).map((c) => c.id)).toEqual(base)
        expect(searchCandies(candies, w.normalize('NFD')).map((c) => c.id)).toEqual(base)
        expect(searchCandies(candies, `  ${w}  `).map((c) => c.id)).toEqual(base)
      }),
      RUNS,
    )
  })

  it('several words must all match (AND), and an empty query returns everything', () => {
    fc.assert(
      fc.property(candiesArb, wordArb, wordArb, (candies, a, b) => {
        const both = searchCandies(candies, `${a} ${b}`)
        const inter = searchCandies(searchCandies(candies, a), b)
        expect(both.map((c) => c.id)).toEqual(inter.map((c) => c.id))
        expect(searchCandies(candies, '   ')).toEqual(candies)
        for (const c of candies) expect(matchesQuery(c, a)).toBe(searchCandies([c], a).length === 1)
      }),
      RUNS,
    )
  })

  it('unit: accents, phone digits, email, tags, notes', () => {
    const p = {
      kind: 'person', id: 'p', monster: 'bat', createdAt: 0, jarId: 'jar-friends', isSample: false,
      name: 'Zoë Crème', phone: '555-0142', email: 'zoe@crypt.io', tags: ['Coven'], notes: 'Likes owls',
      rhythm: { n: 1, unit: 'week' }, importantDates: [], lastContactAt: null, snoozedUntil: null, history: [],
    } as PersonCandy
    for (const q of ['zoe', 'CREME', 'zoë', '5550142', '555-01', 'crypt.io', 'coven', 'owls', 'zoe owls']) {
      expect(matchesQuery(p, q)).toBe(true)
    }
    expect(matchesQuery(p, 'zoe bats')).toBe(false)
    expect(searchText(p)).not.toMatch(/[A-Z]/)
  })
})

const sortArb = fc.constantFrom<ShelfSort>('overdue', 'name', 'nextCheckIn')
const filterArb: fc.Arbitrary<ShelfFilter> = fc.record({
  jarId: fc.option(fc.constantFrom(...JARS), { nil: null }),
  tag: fc.option(fc.constantFrom('vip', 'neighbor', 'coven', 'cafe', 'nope'), { nil: null }),
  kind: fc.constantFrom('all' as const, 'person' as const, 'task' as const),
  onDesk: fc.boolean(),
})

describe('Property 14: Shelf sort and filter', () => {
  it('Validates: Requirement 7.3 (sorting is a permutation ordered by its key)', () => {
    fc.assert(
      fc.property(candiesArb, sortArb, (candies, sort) => {
        const out = sortCandies(candies, sort, NOW)
        expect(out.map((c) => c.id).sort()).toEqual(candies.map((c) => c.id).sort())
        for (let i = 1; i < out.length; i++) {
          const a = out[i - 1]!
          const b = out[i]!
          if (sort === 'overdue') expect(overdueScore(a, NOW)).toBeGreaterThanOrEqual(overdueScore(b, NOW))
          if (sort === 'nextCheckIn') expect(nextCheckInKey(a)).toBeLessThanOrEqual(nextCheckInKey(b))
          if (sort === 'name') {
            const na = normalize(a.kind === 'person' ? a.name : a.title)
            const nb = normalize(b.kind === 'person' ? b.name : b.title)
            expect(na <= nb).toBe(true)
          }
        }
        // Deterministic whatever the input order.
        expect(sortCandies(candies.slice().reverse(), sort, NOW).map((c) => c.id)).toEqual(out.map((c) => c.id))
      }),
      RUNS,
    )
  })

  it('Validates: Requirement 7.4 (filters with search equal the intersection of each alone)', () => {
    fc.assert(
      fc.property(candiesArb, filterArb, wordArb, sortArb, fc.array(fc.nat(30), { maxLength: 6 }), (candies, filter, q, sort, deskPicks) => {
        const deskIds = new Set(deskPicks.map((i) => candies[i % Math.max(1, candies.length)]?.id).filter(Boolean) as string[])
        const view = new Set(shelfView(candies, { query: q, filter, sort }, NOW, deskIds).map((c) => c.id))
        const bySearch = new Set(searchCandies(candies, q).map((c) => c.id))
        const each = (f: Partial<ShelfFilter>) =>
          new Set(candies.filter((c) => passesFilter(c, { ...NO_FILTER, ...f }, deskIds)).map((c) => c.id))
        const sets = [
          bySearch,
          each({ jarId: filter.jarId }),
          each({ tag: filter.tag }),
          each({ kind: filter.kind }),
          each({ onDesk: filter.onDesk }),
        ]
        const inter = candies.map((c) => c.id).filter((id) => sets.every((s) => s.has(id)))
        expect([...view].sort()).toEqual(inter.sort())
      }),
      RUNS,
    )
  })

  it('tags are listed once, folded, A to Z', () => {
    fc.assert(
      fc.property(candiesArb, (candies) => {
        const tags = allTags(candies)
        expect(new Set(tags).size).toBe(tags.length)
        expect(tags.slice().sort()).toEqual(tags)
        for (const t of tags) expect(t).toBe(normalize(t))
      }),
      RUNS,
    )
  })
})
