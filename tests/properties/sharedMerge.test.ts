import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { clampRev, fingerprint, nextRev, revEqual, revMax, revNewer, stableStringify } from '../../worker/shared/merge'
import {
  CreateRequestSchema,
  MEMBER_COLOR_KEYS,
  MemberInputSchema,
  OpSchema,
  REV_FUTURE_MS,
  RoomIdSchema,
  SharedCandySchema,
  type Rev,
} from '../../worker/shared/protocol'

/** Shared jars: merge rules and protocol shapes. Validates: Requirements 4.6, 5.3, 5.4, 5.5, 7.4 */
const revArb = fc.record({ at: fc.integer({ min: 0, max: 1_000_000 }), by: fc.constantFrom('a', 'b', 'c', 'd') })

describe('Rev order', () => {
  it('Validates: Property 1 (total order: exactly one is newer unless equal, and it is transitive)', () => {
    fc.assert(
      fc.property(revArb, revArb, revArb, (a, b, c) => {
        if (revEqual(a, b)) {
          expect(revNewer(a, b)).toBe(false)
          expect(revNewer(b, a)).toBe(false)
        } else {
          expect(revNewer(a, b)).not.toBe(revNewer(b, a))
        }
        if (revNewer(a, b) && revNewer(b, c)) expect(revNewer(a, c)).toBe(true)
      }),
      { numRuns: 300 },
    )
  })

  it('revMax is order independent', () => {
    fc.assert(
      fc.property(revArb, revArb, (a, b) => {
        expect(revMax(a, b)).toEqual(revMax(b, a))
      }),
      { numRuns: 100 },
    )
  })

  it('Validates: Property 10 (a stamp far in the future is clamped, others are untouched)', () => {
    fc.assert(
      fc.property(revArb, fc.integer({ min: 0, max: 1_000_000 }), (rev, now) => {
        const out = clampRev(rev, now)
        expect(out.at).toBeLessThanOrEqual(now + REV_FUTURE_MS)
        expect(out.by).toBe(rev.by)
        if (rev.at <= now + REV_FUTURE_MS) expect(out).toEqual(rev)
      }),
      { numRuns: 200 },
    )
  })

  it('nextRev never goes backwards for one candy, even with a slow clock', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 1000 }), { minLength: 1, maxLength: 20 }), (clocks) => {
        let prev: Rev | undefined
        for (const now of clocks) {
          const next = nextRev(prev, 'me', now)
          if (prev) expect(next.at).toBeGreaterThan(prev.at)
          prev = next
        }
      }),
      { numRuns: 100 },
    )
  })
})

describe('stable text and fingerprint', () => {
  it('sorts keys and drops undefined, so equal data gives equal text', () => {
    expect(stableStringify({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}')
    fc.assert(
      fc.property(fc.dictionary(fc.string({ maxLength: 4 }), fc.integer()), (obj) => {
        const reversed = Object.fromEntries(Object.entries(obj).reverse())
        expect(fingerprint(reversed)).toBe(fingerprint(obj))
        expect(fingerprint(obj)).toMatch(/^[0-9a-f]{16}$/)
      }),
      { numRuns: 100 },
    )
  })

  it('changes when the data changes', () => {
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: 2 }))
    expect(fingerprint({ a: 1 })).not.toBe(fingerprint({ a: '1' }))
  })
})

describe('protocol schemas', () => {
  const task = { kind: 'task', id: 't1', title: 'Take out trash', dueDate: null, monster: 'pumpkin', createdAt: 1, completedAt: null }

  it('accepts a task payload and strips fields that must never be shared', () => {
    const parsed = SharedCandySchema.parse({ ...task, jarId: 'jar-1', deskPos: { x: 1, y: 2 }, isSample: true, snoozedUntil: 5 })
    expect(Object.keys(parsed).sort()).toEqual(['completedAt', 'createdAt', 'dueDate', 'id', 'kind', 'monster', 'title'])
  })

  it('rejects a bad color, an empty name, a long name and a bad room id', () => {
    expect(MemberInputSchema.safeParse({ name: 'Mia', color: 'grape' }).success).toBe(true)
    expect(MemberInputSchema.safeParse({ name: 'Mia', color: 'teal' }).success).toBe(false)
    expect(MemberInputSchema.safeParse({ name: '  ', color: 'grape' }).success).toBe(false)
    expect(MemberInputSchema.safeParse({ name: 'x'.repeat(21), color: 'grape' }).success).toBe(false)
    expect(RoomIdSchema.safeParse('short').success).toBe(false)
    expect(RoomIdSchema.safeParse('A'.repeat(22)).success).toBe(true)
    expect(MEMBER_COLOR_KEYS).toHaveLength(8)
  })

  it('an op is an upsert or a Tombstone, never both, and a create is capped at 50 ops', () => {
    const rev = { at: 5, by: 'm1' }
    expect(OpSchema.safeParse({ id: 't1', rev, candy: task }).success).toBe(true)
    expect(OpSchema.safeParse({ id: 't1', rev, gone: 'completed' }).success).toBe(true)
    expect(OpSchema.safeParse({ id: 't1', rev, gone: 'exploded' }).success).toBe(false)
    expect(OpSchema.safeParse({ id: 't1', rev }).success).toBe(false)
    const ops = Array.from({ length: 51 }, (_, i) => ({ id: `t${i}`, rev, gone: 'deleted' }))
    expect(CreateRequestSchema.safeParse({ name: 'Jar', member: { name: 'Mia', color: 'grape' }, ops }).success).toBe(false)
  })
})
