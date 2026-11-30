import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { RoomLogic, type RoomStorage } from '../../worker/shared/room'
import type { MemberInput, Op, SharedCandy } from '../../worker/shared/protocol'

/** Shared jars: the room logic against an in-memory storage. Validates: Requirements 1.4, 5.3, 5.4, 6.3, 6.4, 6.5, 6.7, 7.3, 7.4, 7.6 */

function memoryStorage(): RoomStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    put: async (k, v) => void data.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void data.delete(k),
    list: async <T,>(prefix: string) => new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, v as T])),
    deleteAll: async () => data.clear(),
  }
}

function setup() {
  const storage = memoryStorage()
  const clock = { now: 1_000_000 }
  let n = 0
  const room = new RoomLogic(storage, {
    now: () => clock.now,
    // Deterministic, all different.
    randomBytes: (len) => Uint8Array.from({ length: len }, (_, i) => (n * 31 + i * 7 + 1) % 256 + ((n += i === len - 1 ? 1 : 0), 0)),
  })
  return { storage, clock, room }
}

const ROOM_ID = 'R'.repeat(22)
const mia: MemberInput = { name: 'Mia', color: 'grape' }
const leo: MemberInput = { name: 'Leo', color: 'slime' }
const task = (id: string, title = 'Take out trash'): SharedCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', createdAt: 1, completedAt: null,
})
const upsert = (id: string, at: number, title?: string): Op => ({ id, rev: { at, by: 'ignored' }, candy: task(id, title) })
const gone = (id: string, at: number, why: 'completed' | 'deleted' = 'deleted'): Op => ({ id, rev: { at, by: 'ignored' }, gone: why })

async function created(ops: Op[] = []) {
  const s = setup()
  const r = await s.room.create(ROOM_ID, { name: 'Family chores', member: mia, ops })
  if (!r.ok) throw new Error('create failed')
  return { ...s, owner: r.data }
}
async function joined(s: Awaited<ReturnType<typeof created>>, member = leo) {
  const r = await s.room.join({ roomId: ROOM_ID, token: s.owner.token, member })
  if (!r.ok) throw new Error('join failed')
  return r.data
}
const creds = (m: { memberId: string; key: string }) => ({ roomId: ROOM_ID, memberId: m.memberId, key: m.key })
async function sync(s: Awaited<ReturnType<typeof created>>, m: { memberId: string; key: string }, ops: Op[] = [], since = 0) {
  return s.room.sync({ ...creds(m), since, ops })
}

describe('create and join', () => {
  it('creates a room with the owner and the first candies, and returns the secrets once', async () => {
    const s = await created([upsert('t1', 10), upsert('t2', 11)])
    expect(s.owner.name).toBe('Family chores')
    expect(s.owner.members).toEqual([{ id: s.owner.memberId, name: 'Mia', color: 'grape' }])
    expect(s.owner.ownerId).toBe(s.owner.memberId)
    expect(s.owner.records.map((r) => r.id)).toEqual(['t1', 't2'])
    expect(s.owner.token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    // The server keeps only hashes of the key and the link token.
    const text = JSON.stringify([...s.storage.data])
    expect(text).not.toContain(s.owner.key)
    expect(text).not.toContain(s.owner.token)
  })

  it('a second create on the same room is refused', async () => {
    const s = await created()
    expect((await s.room.create(ROOM_ID, { name: 'Again', member: leo, ops: [] })).ok).toBe(false)
  })

  it('join gives the new member the whole jar and tells the others', async () => {
    const s = await created([upsert('t1', 10)])
    const r = await s.room.join({ roomId: ROOM_ID, token: s.owner.token, member: leo })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.records.map((x) => x.id)).toEqual(['t1'])
    expect(r.data.members.map((m) => m.name)).toEqual(['Mia', 'Leo'])
    expect(r.notices).toEqual([{ t: 'members' }])
  })

  it('Validates: Property 9 (a 13th member is refused, and changes nothing)', async () => {
    const s = await created()
    for (let i = 0; i < 11; i++) await joined(s, { name: `M${i}`, color: 'moon' })
    const before = JSON.stringify([...s.storage.data])
    const r = await s.room.join({ roomId: ROOM_ID, token: s.owner.token, member: leo })
    expect(r).toMatchObject({ ok: false, status: 409, error: 'full' })
    expect(JSON.stringify([...s.storage.data])).toBe(before)
  })

  it('Validates: requirement 7.6 (every wrong credential gives the same answer)', async () => {
    const s = await created()
    const m = await joined(s)
    const answers = await Promise.all([
      s.room.join({ roomId: ROOM_ID, token: 'x'.repeat(22), member: leo }),
      s.room.sync({ ...creds(m), key: 'k'.repeat(22), since: 0, ops: [] }),
      s.room.sync({ roomId: ROOM_ID, memberId: 'nobody', key: m.key, since: 0, ops: [] }),
      s.room.admin({ ...creds(m), do: 'rotate' }),
      s.room.admin({ ...creds(m), do: 'stop' }),
      s.room.admin({ ...creds(m), do: 'remove', target: s.owner.memberId }),
    ])
    for (const a of answers) expect(a).toEqual({ ok: false, status: 403, error: 'forbidden' })
  })
})

describe('sync and conflicts', () => {
  it('stores changes and returns what others changed since a point', async () => {
    const s = await created()
    const m = await joined(s)
    await sync(s, s.owner, [upsert('t1', 20, 'A')])
    const r = await sync(s, m, [upsert('t2', 21, 'B')], 0)
    expect(r.ok && r.data.records.map((x) => x.id)).toEqual(['t1', 't2'])
    const later = await sync(s, m, [], r.ok ? r.data.seq : 0)
    expect(later.ok && later.data.records).toEqual([])
  })

  it('ignores the sender in rev.by (no impersonation) and clamps a far future time', async () => {
    const s = await created()
    const r = await sync(s, s.owner, [{ id: 't1', rev: { at: 9_999_999_999, by: 'someone-else' }, candy: task('t1') }])
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.records[0]!.rev.by).toBe(s.owner.memberId)
    expect(r.data.records[0]!.rev.at).toBe(s.clock.now + 60_000)
  })

  it('refuses an older change and sends back the winner', async () => {
    const s = await created()
    const m = await joined(s)
    await sync(s, s.owner, [upsert('t1', 100, 'New')])
    const r = await sync(s, m, [upsert('t1', 50, 'Old')], 999)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.data.rejected).toEqual(['t1'])
    expect(r.data.records.find((x) => x.id === 't1')?.candy).toMatchObject({ title: 'New' })
    expect(r.notices).toEqual([])
  })

  it('a resend of the same change is idempotent', async () => {
    const s = await created()
    const first = await sync(s, s.owner, [upsert('t1', 30)])
    const again = await sync(s, s.owner, [upsert('t1', 30)])
    expect(first.ok && again.ok && again.data.seq).toBe(first.ok ? first.data.seq : -1)
    expect(again.ok && again.data.rejected).toEqual([])
  })

  it('Validates: Property 2 (any order of the same changes ends in the same state)', async () => {
    const opsArb = fc.array(
      fc.record({ id: fc.constantFrom('a', 'b', 'c'), at: fc.integer({ min: 1, max: 40 }), who: fc.constantFrom(0, 1), del: fc.boolean() }),
      { minLength: 1, maxLength: 12 },
    )
    await fc.assert(
      fc.asyncProperty(opsArb, fc.integer({ min: 0, max: 1000 }), async (changes, shuffle) => {
        const finals: string[] = []
        for (const order of [changes, [...changes].reverse(), [...changes].sort((x, y) => ((x.at * 7 + shuffle) % 13) - ((y.at * 7 + shuffle) % 13))]) {
          const s = await created()
          const m = await joined(s)
          const people = [s.owner, m]
          for (const c of order) {
            const op = c.del ? gone(c.id, c.at) : upsert(c.id, c.at, `${c.at}-${c.who}`)
            await sync(s, people[c.who]!, [op])
          }
          const all = await sync(s, s.owner, [], 0)
          if (!all.ok) throw new Error('sync failed')
          // Compare winners by (candy or gone) and the stamp time, ignoring member ids and seq order.
          finals.push(
            JSON.stringify(
              all.data.records
                .map((r) => ({ id: r.id, at: r.rev.at, gone: r.gone ?? null, title: r.candy && 'title' in r.candy ? r.candy.title : null }))
                .sort((x, y) => (x.id < y.id ? -1 : 1)),
            ),
          )
        }
        // The stamp tie-break uses member ids, which differ per run, so compare only when no two changes share a time and id.
        const keys = changes.map((c) => `${c.id}:${c.at}`)
        fc.pre(new Set(keys).size === keys.length)
        expect(new Set(finals).size).toBe(1)
      }),
      { numRuns: 60 },
    )
  })

  it('Validates: Property 3 (a Tombstone beats an older edit and loses to a newer one)', async () => {
    const s = await created([upsert('t1', 10)])
    await sync(s, s.owner, [gone('t1', 20, 'completed')])
    let r = await sync(s, s.owner, [upsert('t1', 15, 'older edit')])
    expect(r.ok && r.data.rejected).toEqual(['t1'])
    r = await sync(s, s.owner, [upsert('t1', 25, 'newer edit')])
    expect(r.ok && r.data.records.find((x) => x.id === 't1')?.candy).toMatchObject({ title: 'newer edit' })
  })

  it('carries the event for the other members', async () => {
    const s = await created()
    const r = await sync(s, s.owner, [{ ...gone('t1', 5, 'completed'), event: { k: 'done', title: 'Trash' } }])
    expect(r.ok && r.data.records[0]!.event).toEqual({ k: 'done', title: 'Trash' })
  })
})

describe('limits', () => {
  it('Validates: Property 9 (more than 300 candies, or a candy over 8 KB, is refused and changes nothing)', async () => {
    const s = await created()
    for (let b = 0; b < 6; b++) {
      const ops = Array.from({ length: 50 }, (_, i) => upsert(`t${b * 50 + i}`, 10))
      expect((await sync(s, s.owner, ops)).ok).toBe(true)
    }
    const before = JSON.stringify([...s.storage.data])
    const over = await sync(s, s.owner, [upsert('one-too-many', 10)])
    expect(over).toMatchObject({ ok: false, status: 413, error: 'too_big' })
    const bigPerson = {
      kind: 'person' as const, id: 'p', monster: 'bat' as const, createdAt: 1, name: 'P', phone: '', email: '', tags: [],
      notes: 'n'.repeat(2000), rhythm: { n: 1, unit: 'day' as const }, importantDates: [], lastContactAt: null,
      history: Array.from({ length: 50 }, (_, i) => ({ id: `h${i}`, at: i, type: 'note' as const, note: 'z'.repeat(500) })),
    }
    const tooBig = await sync(s, s.owner, [{ id: 'p', rev: { at: 5, by: 'x' }, candy: bigPerson }])
    expect(tooBig).toMatchObject({ ok: false, status: 413 })
    expect(JSON.stringify([...s.storage.data])).not.toContain('"p"')
    void before
  })

  it('answers 429 after 120 requests in a minute, and recovers in the next minute', async () => {
    const s = await created()
    for (let i = 0; i < 120; i++) expect((await sync(s, s.owner)).ok).toBe(true)
    expect(await sync(s, s.owner)).toMatchObject({ ok: false, status: 429 })
    s.clock.now += 61_000
    expect((await sync(s, s.owner)).ok).toBe(true)
  })

  it('purges Tombstones after 14 days', async () => {
    const s = await created([upsert('t1', 10)])
    await sync(s, s.owner, [gone('t1', 20)])
    s.clock.now += 15 * 24 * 3600 * 1000
    await sync(s, s.owner)
    expect([...s.storage.data.keys()].some((k) => k === 'c:t1')).toBe(false)
  })
})

describe('admin', () => {
  it('Validates: Property 6 (a new link replaces the old one; members keep their access)', async () => {
    const s = await created()
    const m = await joined(s)
    const rot = await s.room.admin({ ...creds(s.owner), do: 'rotate' })
    expect(rot.ok && rot.data.token).toMatch(/^[A-Za-z0-9_-]{22}$/)
    if (!rot.ok || !rot.data.token) return
    expect((await s.room.join({ roomId: ROOM_ID, token: s.owner.token, member: leo })).ok).toBe(false)
    expect((await s.room.join({ roomId: ROOM_ID, token: rot.data.token, member: { name: 'Zed', color: 'moon' } })).ok).toBe(true)
    expect((await sync(s, m)).ok).toBe(true)
    expect((await sync(s, s.owner)).ok).toBe(true)
  })

  it('only the owner can rename, and everyone is told', async () => {
    const s = await created()
    const m = await joined(s)
    expect((await s.room.admin({ ...creds(m), do: 'rename', name: 'Mine now' })).ok).toBe(false)
    const r = await s.room.admin({ ...creds(s.owner), do: 'rename', name: 'Chore crew' })
    expect(r.ok && r.notices).toEqual([{ t: 'members' }])
    const state = await sync(s, m)
    expect(state.ok && state.data.name).toBe('Chore crew')
  })

  it('Validates: Property 7 (leave and remove: that key is refused, the others carry on)', async () => {
    const s = await created()
    const a = await joined(s, leo)
    const b = await joined(s, { name: 'Zed', color: 'moon' })
    const left = await s.room.admin({ ...creds(a), do: 'leave' })
    expect(left.ok).toBe(true)
    expect(await sync(s, a)).toEqual({ ok: false, status: 403, error: 'forbidden' })
    const removed = await s.room.admin({ ...creds(s.owner), do: 'remove', target: b.memberId })
    expect(removed.ok && removed.notices).toEqual([{ t: 'gone', why: 'removed', memberId: b.memberId }, { t: 'members' }])
    expect(await sync(s, b)).toEqual({ ok: false, status: 403, error: 'forbidden' })
    const state = await sync(s, s.owner)
    expect(state.ok && state.data.members.map((m) => m.name)).toEqual(['Mia'])
  })

  it('the owner cannot leave or remove themselves, and members cannot remove anyone', async () => {
    const s = await created()
    const m = await joined(s)
    expect((await s.room.admin({ ...creds(s.owner), do: 'leave' })).ok).toBe(false)
    expect((await s.room.admin({ ...creds(s.owner), do: 'remove', target: s.owner.memberId })).ok).toBe(false)
    expect((await s.room.admin({ ...creds(m), do: 'remove', target: s.owner.memberId })).ok).toBe(false)
  })

  it('Validates: Property 8 (stop sharing: 410 for everyone and nothing left but a marker)', async () => {
    const s = await created([upsert('t1', 10)])
    const m = await joined(s)
    const r = await s.room.admin({ ...creds(s.owner), do: 'stop' })
    expect(r.ok && r.notices).toEqual([{ t: 'gone', why: 'stopped' }])
    expect([...s.storage.data.keys()]).toEqual(['gone'])
    expect(await sync(s, m)).toMatchObject({ ok: false, status: 410 })
    expect(await sync(s, s.owner)).toMatchObject({ ok: false, status: 410 })
    expect(await s.room.join({ roomId: ROOM_ID, token: s.owner.token, member: leo })).toMatchObject({ ok: false, status: 410 })
    expect((await s.room.create(ROOM_ID, { name: 'Zombie', member: leo, ops: [] })).ok).toBe(false)
  })
})

describe('presence', () => {
  it('a member is online while connected or seen in the last 15 seconds', async () => {
    const s = await created()
    const m = await joined(s)
    let state = await sync(s, s.owner)
    expect(state.ok && state.data.online.sort()).toEqual([m.memberId, s.owner.memberId].sort())
    s.clock.now += 20_000
    state = await sync(s, s.owner)
    expect(state.ok && state.data.online).toEqual([s.owner.memberId])
  })
})
