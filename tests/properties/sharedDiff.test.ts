import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { fingerprint } from '../../worker/shared/merge'
import { RoomLogic, type RoomStorage } from '../../worker/shared/room'
import type { SharedEvent, SharedRecord } from '../../worker/shared/protocol'
import type { Candy } from '../../src/features/candy/candyTypes'
import {
  GONE_HASH,
  acknowledge,
  applyRecords,
  candiesOfJar,
  chunk,
  diffJar,
  emptyTracked,
  hashOf,
  payloadOf,
  settleTracked,
  trackChanges,
  type PendingMap,
  type SyncedMap,
} from '../../src/features/shared/sharedDiff'
import { appReducer, initialAppState, type AppAction, type AppState } from '../../src/features/tasks/taskReducer'
import type { MemberRef } from '../../src/utils/memberSchema'

/** Shared jars: the client diff and apply logic. Validates: Properties 2, 3, 4, 5, 11 and Requirements 4.1, 4.4, 4.6, 5.2, 5.3, 5.4 */
const JAR = 'jar-todos'
const ROOM = 'R'.repeat(22)
const mia: MemberRef = { id: 'm-mia', name: 'Mia', color: 'grape' }

const run = (s: AppState, ...a: AppAction[]) => a.reduce(appReducer, s)
const addTask = (s: AppState, title: string, now: number, extra: Partial<{ assignedTo: MemberRef }> = {}) =>
  run(s, { type: 'CREATE_TASK', payload: { title, dueDate: null, monster: 'bat', ...extra }, now, jarId: JAR })
const sharedBase = (): AppState => run(initialAppState, { type: 'MARK_SHARED', jarId: JAR, roomId: ROOM, by: mia })
const local = (s: AppState) => candiesOfJar(s.tasks, s.extra, JAR)
const personInput = { name: 'Wanda', phone: '', email: '', tags: [], notes: '', rhythm: { n: 7, unit: 'day' as const }, importantDates: [] }

describe('payload', () => {
  it('Validates: Property 11 (the payload never holds the jar, desk position, snooze or sample flag)', () => {
    let s = sharedBase()
    s = addTask(s, 'Trash', 10)
    s = run(s, { type: 'CREATE_PERSON', id: 'p1', jarId: JAR, now: 10, input: personInput })
    s = run(s, { type: 'SET_DESK_POS', taskId: s.tasks[0]!.id, pos: { x: 1, y: 2 } }, { type: 'SET_DESK_POS', taskId: 'p1', pos: { x: 3, y: 4 } })
    s = run(s, { type: 'SNOOZE_PERSON', id: 'p1', now: 20 })
    for (const c of local(s)) {
      const keys = Object.keys(payloadOf(c))
      for (const banned of ['jarId', 'deskPos', 'snoozedUntil', 'isSample']) expect(keys).not.toContain(banned)
    }
  })

  it('does not change when only local-only fields change (no push for a drag or a snooze)', () => {
    let s = addTask(sharedBase(), 'Trash', 10)
    const before = hashOf(local(s)[0]!)
    s = run(s, { type: 'SET_DESK_POS', taskId: s.tasks[0]!.id, pos: { x: 9, y: 9 } })
    expect(hashOf(local(s)[0]!)).toBe(before)
  })
})

describe('diffJar', () => {
  const base = (over: Partial<Parameters<typeof diffJar>[0]> = {}) => ({
    local: [] as Candy[], removed: new Map<string, Candy>(), events: new Map<string, SharedEvent>(), synced: {} as SyncedMap, pending: {} as PendingMap, me: 'me', now: 1000, ...over,
  })

  it('pushes a new candy, once, with the time it was first seen', () => {
    const s = addTask(sharedBase(), 'Trash', 10)
    const first = diffJar(base({ local: local(s), now: 1000 }))
    expect(first.ops).toHaveLength(1)
    expect(first.ops[0]).toMatchObject({ rev: { at: 1000, by: 'me' }, candy: { title: 'Trash' } })
    // Offline: the next look still carries the first time, so the change keeps its real time.
    const again = diffJar(base({ local: local(s), pending: first.pending, now: 5000 }))
    expect(again.ops[0]!.rev.at).toBe(1000)
  })

  it('pushes nothing for a candy the server already has', () => {
    const s = addTask(sharedBase(), 'Trash', 10)
    const c = local(s)[0]!
    const synced: SyncedMap = { [c.id]: { rev: { at: 5, by: 'x' }, hash: hashOf(c) } }
    expect(diffJar(base({ local: [c], synced })).ops).toEqual([])
  })

  it('a new change is always later than the stamp the server has, even with a slow clock', () => {
    let s = addTask(sharedBase(), 'Trash', 10)
    const c = local(s)[0]!
    const synced: SyncedMap = { [c.id]: { rev: { at: 9999, by: 'x' }, hash: 'old' } }
    s = run(s, { type: 'EDIT_TASK', taskId: c.id, payload: { title: 'Changed', dueDate: null, monster: 'bat' } })
    expect(diffJar(base({ local: local(s), synced, now: 100 })).ops[0]!.rev.at).toBe(10_000)
  })

  it('sends a Tombstone for a candy that is gone: completed when it was done, else deleted', () => {
    let s = addTask(addTask(sharedBase(), 'Done one', 10), 'Tossed one', 11)
    const [done, tossed] = local(s)
    const synced: SyncedMap = {
      [done!.id]: { rev: { at: 5, by: 'me' }, hash: hashOf(done!) },
      [tossed!.id]: { rev: { at: 5, by: 'me' }, hash: hashOf(tossed!) },
    }
    s = run(s, { type: 'COMPLETE_TASK', taskId: done!.id, now: 50 })
    // Inside the undo window: not pushed, not counted as gone.
    let tracked = trackChanges(trackChanges(emptyTracked(), [done!, tossed!]), local(s))
    const during = diffJar(base({ local: local(s), removed: tracked.removed, events: tracked.events, synced }))
    expect(during.ops).toEqual([])
    s = run(s, { type: 'UNDO_EXPIRED' })
    tracked = trackChanges(tracked, local(s))
    s = run(s, { type: 'DELETE_TASK', taskId: tossed!.id })
    tracked = trackChanges(tracked, local(s))
    const result = diffJar(base({ local: local(s), removed: tracked.removed, events: tracked.events, synced }))
    expect(result.ops.map((o) => [o.id === done!.id ? 'done' : 'tossed', 'gone' in o ? o.gone : null])).toEqual([
      ['done', 'completed'],
      ['tossed', 'deleted'],
    ])
    expect(result.ops[0]).toMatchObject({ event: { k: 'done', title: 'Done one' } })
  })

  it('an undone completion is no change at all', () => {
    let s = addTask(sharedBase(), 'Trash', 10)
    const c = local(s)[0]!
    const synced: SyncedMap = { [c.id]: { rev: { at: 5, by: 'me' }, hash: hashOf(c) } }
    s = run(s, { type: 'COMPLETE_TASK', taskId: c.id, now: 50 }, { type: 'UNDO' })
    expect(diffJar(base({ local: local(s), synced })).ops).toEqual([])
  })

  it('does not send a Tombstone again for a candy already known to be gone', () => {
    const synced: SyncedMap = { x: { rev: { at: 5, by: 'me' }, hash: GONE_HASH } }
    expect(diffJar(base({ synced })).ops).toEqual([])
  })

  it('names the person in a reach out event', () => {
    let s = run(sharedBase(), { type: 'CREATE_PERSON', id: 'p1', jarId: JAR, now: 10, input: personInput })
    const before = local(s)
    const synced: SyncedMap = { p1: { rev: { at: 5, by: 'me' }, hash: hashOf(before[0]!) } }
    s = run(s, { type: 'LOG_CONTACT', id: 'p1', entryId: 'e1', contactType: 'call', now: 99 })
    const tracked = trackChanges(trackChanges(emptyTracked(), before), local(s))
    const ops = diffJar(base({ local: local(s), removed: tracked.removed, events: tracked.events, synced })).ops
    expect(ops[0]).toMatchObject({ id: 'p1', event: { k: 'reached', name: 'Wanda' } })
  })
})

describe('trackChanges', () => {
  it('keeps a reach out event through later edits until the server takes it', () => {
    let s = run(sharedBase(), { type: 'CREATE_PERSON', id: 'p1', jarId: JAR, now: 10, input: personInput })
    let t = trackChanges(emptyTracked(), local(s))
    s = run(s, { type: 'LOG_CONTACT', id: 'p1', entryId: 'e1', contactType: 'call', now: 99 })
    t = trackChanges(t, local(s))
    s = run(s, { type: 'SET_DESK_POS', taskId: 'p1', pos: { x: 1, y: 1 } })
    t = trackChanges(t, local(s))
    expect(t.events.get('p1')).toEqual({ k: 'reached', name: 'Wanda' })
    expect(settleTracked(t, ['p1']).events.size).toBe(0)
  })

  it('remembers a completed task that left the jar before the push, so it is sent as completed', () => {
    let s = addTask(sharedBase(), 'Trash', 10)
    const c = local(s)[0]!
    const synced: SyncedMap = { [c.id]: { rev: { at: 5, by: 'me' }, hash: hashOf(c) } }
    let t = trackChanges(emptyTracked(), local(s))
    s = run(s, { type: 'COMPLETE_TASK', taskId: c.id, now: 50 })
    t = trackChanges(t, local(s))
    s = run(s, { type: 'UNDO_EXPIRED' })
    t = trackChanges(t, local(s))
    // Another unrelated change before the push does not lose the copy.
    s = addTask(s, 'Other', 60)
    t = trackChanges(t, local(s))
    const op = diffJar({ local: local(s), removed: t.removed, events: t.events, synced, pending: {}, me: 'me', now: 70 }).ops.find((o) => o.id === c.id)
    expect(op).toMatchObject({ gone: 'completed', event: { k: 'done', title: 'Trash' } })
  })

  it('records nothing for changes that came from the server', () => {
    let s = run(sharedBase(), { type: 'CREATE_PERSON', id: 'p1', jarId: JAR, now: 10, input: personInput })
    let t = trackChanges(emptyTracked(), local(s))
    s = run(s, { type: 'LOG_CONTACT', id: 'p1', entryId: 'e1', contactType: 'call', now: 99 })
    t = trackChanges(t, local(s), new Set(['p1']))
    expect(t.events.size).toBe(0)
    s = run(s, { type: 'APPLY_REMOTE', jarId: JAR, upserts: [], removals: ['p1'] })
    t = trackChanges(t, local(s), new Set(['p1']))
    expect(t.removed.size).toBe(0)
  })

  it('forgets a removal when Undo brings the candy back', () => {
    let s = addTask(sharedBase(), 'Trash', 10)
    let t = trackChanges(emptyTracked(), local(s))
    s = run(s, { type: 'DELETE_TASK', taskId: s.tasks[0]!.id })
    t = trackChanges(t, local(s))
    expect(t.removed.size).toBe(1)
    s = run(s, { type: 'UNDO' })
    t = trackChanges(t, local(s))
    expect(t.removed.size).toBe(0)
  })
})

describe('applyRecords', () => {
  const rec = (id: string, at: number, by: string, title = 'T', seq = at): SharedRecord => ({
    id, seq, rev: { at, by },
    candy: { kind: 'task', id, title, dueDate: null, monster: 'bat', createdAt: 1, completedAt: null },
  })

  it('ignores a record that is not newer than what is known', () => {
    const synced: SyncedMap = { a: { rev: { at: 10, by: 'x' }, hash: 'h' } }
    for (const r of [rec('a', 10, 'x'), rec('a', 9, 'z'), rec('a', 10, 'a')]) {
      const out = applyRecords({ records: [r], local: [], synced, pending: {}, me: 'me' })
      expect(out.upserts).toEqual([])
      expect(out.synced).toEqual(synced)
    }
  })

  it('applies a newer record, and a ties goes to the larger member id', () => {
    const synced: SyncedMap = { a: { rev: { at: 10, by: 'm' }, hash: 'h' } }
    expect(applyRecords({ records: [rec('a', 10, 'z')], local: [], synced, pending: {}, me: 'me' }).upserts).toHaveLength(1)
    expect(applyRecords({ records: [rec('a', 11, 'a')], local: [], synced, pending: {}, me: 'me' }).upserts).toHaveLength(1)
  })

  it('Validates: Property 3 (a Tombstone removes only when newer, and an older edit cannot revive it)', () => {
    const gone: SharedRecord = { id: 'a', seq: 5, rev: { at: 20, by: 'x' }, gone: 'deleted' }
    let out = applyRecords({ records: [gone], local: [], synced: {}, pending: {}, me: 'me' })
    expect(out.removals).toEqual(['a'])
    out = applyRecords({ records: [rec('a', 15, 'y')], local: [], synced: out.synced, pending: {}, me: 'me' })
    expect(out.upserts).toEqual([])
    out = applyRecords({ records: [rec('a', 25, 'y')], local: [], synced: out.synced, pending: {}, me: 'me' })
    expect(out.upserts).toHaveLength(1)
  })

  it('a pending local change newer than the record wins, an older one loses', () => {
    const s = addTask(sharedBase(), 'Mine', 10)
    const mine = local(s)
    const id = mine[0]!.id
    const synced: SyncedMap = { [id]: { rev: { at: 1, by: 'x' }, hash: 'old' } }
    const newer = applyRecords({ records: [rec(id, 50, 'x', 'Theirs')], local: mine, synced, pending: { [id]: 60 }, me: 'me' })
    expect(newer.upserts).toEqual([])
    expect(newer.pending[id]).toBe(60)
    const older = applyRecords({ records: [rec(id, 50, 'x', 'Theirs')], local: mine, synced, pending: { [id]: 40 }, me: 'me' })
    expect(older.upserts).toHaveLength(1)
    expect(older.pending[id]).toBeUndefined()
  })

  it('a completed task arrives as a removal, with the event for a toast, but not for my own change', () => {
    const done: SharedRecord = { id: 't', seq: 1, rev: { at: 30, by: 'leo' }, gone: 'completed', event: { k: 'done', title: 'Trash' } }
    const mine: SharedRecord = { id: 'u', seq: 2, rev: { at: 31, by: 'me' }, gone: 'completed', event: { k: 'done', title: 'Mine' } }
    const out = applyRecords({ records: [done, mine], local: [], synced: {}, pending: {}, me: 'me' })
    expect(out.removals).toEqual(['t', 'u'])
    expect(out.events).toEqual([{ actorId: 'leo', event: { k: 'done', title: 'Trash' }, at: 30 }])
  })

  it('Validates: Property 4 (no echo: after applying records, the diff finds nothing to push)', () => {
    const records: SharedRecord[] = [
      { id: 'a', seq: 1, rev: { at: 5, by: 'leo' }, candy: { kind: 'task', id: 'a', title: 'A', dueDate: 7, monster: 'bat', createdAt: 1, completedAt: null, addedBy: mia, assignedTo: { id: 'm-leo', name: 'Leo', color: 'slime' } } },
      { id: 'p', seq: 2, rev: { at: 6, by: 'leo' }, candy: { kind: 'person', id: 'p', monster: 'spider', createdAt: 2, name: 'Zed', phone: '555-0100', email: '', tags: ['coven'], notes: 'n', rhythm: { n: 2, unit: 'week' }, importantDates: [{ id: 'd', kind: 'birthday', month: 3, day: 4 }], lastContactAt: 99, history: [{ id: 'h', at: 99, type: 'call', note: 'hi' }] } },
    ]
    const applied = applyRecords({ records, local: [], synced: {}, pending: {}, me: 'me' })
    const s = run(sharedBase(), { type: 'APPLY_REMOTE', jarId: JAR, upserts: applied.upserts, removals: applied.removals })
    expect(local(s)).toHaveLength(2)
    const out = diffJar({ local: local(s), removed: new Map(), events: new Map(), synced: applied.synced, pending: applied.pending, me: 'me', now: 500 })
    expect(out.ops).toEqual([])
  })
})

describe('acknowledge', () => {
  it('Validates: Property 5 (pushed changes become synced, so a second diff finds nothing)', () => {
    const s = addTask(addTask(sharedBase(), 'One', 10), 'Two', 11)
    const first = diffJar({ local: local(s), removed: new Map(), events: new Map(), synced: {}, pending: {}, me: 'me', now: 100 })
    expect(first.ops).toHaveLength(2)
    const acked = acknowledge({}, first.pending, first.ops, [], 'me')
    expect(Object.keys(acked.pending)).toEqual([])
    const second = diffJar({ local: local(s), removed: new Map(), events: new Map(), synced: acked.synced, pending: acked.pending, me: 'me', now: 200 })
    expect(second.ops).toEqual([])
  })

  it('leaves a refused op unsynced, so the winning record is applied instead', () => {
    const s = addTask(sharedBase(), 'One', 10)
    const first = diffJar({ local: local(s), removed: new Map(), events: new Map(), synced: {}, pending: {}, me: 'me', now: 100 })
    const id = first.ops[0]!.id
    const acked = acknowledge({}, first.pending, first.ops, [id], 'me')
    expect(acked.synced[id]).toBeUndefined()
    expect(acked.pending[id]).toBe(100)
  })

  it('never overwrites a newer stamp that arrived while the push was on its way', () => {
    const s = addTask(sharedBase(), 'One', 10)
    const first = diffJar({ local: local(s), removed: new Map(), events: new Map(), synced: {}, pending: {}, me: 'me', now: 100 })
    const id = first.ops[0]!.id
    const newer = { rev: { at: 500, by: 'other' }, hash: 'theirs' }
    const acked = acknowledge({ [id]: newer }, first.pending, first.ops, [], 'me')
    expect(acked.synced[id]).toEqual(newer)
    expect(acked.pending[id]).toBeUndefined()
  })

  it('chunk splits into rounds', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
    expect(chunk([], 3)).toEqual([])
  })
})

/* ------------------------------------------------- two devices and a room */

function memoryStorage(): RoomStorage {
  const data = new Map<string, unknown>()
  return {
    get: async <T,>(k: string) => data.get(k) as T | undefined,
    put: async (k, v) => void data.set(k, JSON.parse(JSON.stringify(v))),
    delete: async (k) => void data.delete(k),
    list: async <T,>(prefix: string) => new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, v as T])),
    deleteAll: async () => data.clear(),
  }
}

class Device {
  state: AppState
  synced: SyncedMap = {}
  pending: PendingMap = {}
  seq = 0
  tracked = emptyTracked()
  constructor(
    readonly room: RoomLogic,
    readonly creds: { memberId: string; key: string },
    state: AppState,
    /** Each device has its own local id for the shared jar. */
    readonly jarId: string = JAR,
  ) {
    this.state = state
  }
  do(...a: AppAction[]) {
    for (const action of a) {
      this.state = run(this.state, action)
      this.tracked = trackChanges(this.tracked, this.local())
    }
  }
  async sync(now: number) {
    const now_local = this.local()
    const { ops, pending } = diffJar({ local: now_local, removed: this.tracked.removed, events: this.tracked.events, synced: this.synced, pending: this.pending, me: this.creds.memberId, now })
    const res = await this.room.sync({ roomId: ROOM, ...this.creds, since: this.seq, ops: ops.slice(0, 50) })
    if (!res.ok) throw new Error(`sync failed ${res.error}`)
    const acked = acknowledge(this.synced, pending, ops.slice(0, 50), res.data.rejected, this.creds.memberId)
    const applied = applyRecords({ records: res.data.records, local: this.local(), synced: acked.synced, pending: acked.pending, me: this.creds.memberId })
    this.synced = applied.synced
    this.pending = applied.pending
    this.seq = res.data.seq
    const refused = new Set(res.data.rejected)
    this.tracked = settleTracked(this.tracked, ops.slice(0, 50).map((o) => o.id).filter((id) => !refused.has(id)))
    this.state = run(this.state, { type: 'APPLY_REMOTE', jarId: this.jarId, upserts: applied.upserts, removals: applied.removals })
    this.tracked = trackChanges(this.tracked, this.local(), new Set([...applied.upserts.map((c) => c.id), ...applied.removals]))
  }
  local() {
    return candiesOfJar(this.state.tasks, this.state.extra, this.jarId)
  }
  view() {
    return JSON.stringify(
      this.local()
        .map((c) => ({ id: c.id, p: fingerprint(payloadOf(c)) }))
        .sort((a, b) => (a.id < b.id ? -1 : 1)),
    )
  }
}

async function twoDevices() {
  const room = new RoomLogic(memoryStorage(), {
    now: () => 1_000_000,
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  })
  const a = await room.create(ROOM, { name: 'Family', member: { name: 'Mia', color: 'grape' }, ops: [] })
  if (!a.ok) throw new Error('create')
  const j = await room.join({ roomId: ROOM, token: a.data.token, member: { name: 'Leo', color: 'slime' } })
  if (!j.ok) throw new Error('join')
  const A = new Device(room, { memberId: a.data.memberId, key: a.data.key }, sharedBase())
  const B = new Device(room, { memberId: j.data.memberId, key: j.data.key }, run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'jar-b', name: 'Family', roomId: ROOM }), 'jar-b')
  return { A, B }
}

describe('two devices through a room', () => {
  it('Validates: Property 2 (any mix of adds, edits, deletes and completions ends the same on both devices)', async () => {
    type Step = { who: 0 | 1; kind: 'add' | 'edit' | 'delete' | 'complete' | 'sync'; pick: number }
    const steps = fc.array(
      fc.record({ who: fc.constantFrom(0, 1), kind: fc.constantFrom('add', 'add', 'edit', 'edit', 'delete', 'complete', 'sync', 'sync'), pick: fc.nat(20) }),
      { minLength: 1, maxLength: 24 },
    ) as fc.Arbitrary<Step[]>
    await fc.assert(
      fc.asyncProperty(steps, async (plan) => {
        const { A, B } = await twoDevices()
        const devices = [A, B]
        let t = 1000
        let n = 0
        for (const step of plan) {
          t += 10
          const d = devices[step.who]!
          const mine = d.state.tasks
          if (step.kind === 'add') d.do({ type: 'CREATE_TASK', payload: { title: `T${n++}`, dueDate: null, monster: 'bat' }, now: t, jarId: d.jarId })
          else if (step.kind === 'sync') await d.sync(t)
          else if (mine.length > 0) {
            const target = mine[step.pick % mine.length]!
            if (step.kind === 'edit') d.do({ type: 'EDIT_TASK', taskId: target.id, payload: { title: `E${step.pick}-${t}`, dueDate: null, monster: 'bat' } })
            else if (step.kind === 'delete') d.do({ type: 'DELETE_TASK', taskId: target.id }, { type: 'UNDO_EXPIRED' })
            else d.do({ type: 'COMPLETE_TASK', taskId: target.id, now: t }, { type: 'UNDO_EXPIRED' })
          }
          // Let a pending undo window close on the other device too.
        }
        // Settle: a few rounds each way.
        for (let i = 0; i < 3; i++) {
          t += 10
          await A.sync(t)
          await B.sync(t)
        }
        expect(A.view()).toBe(B.view())
        // And nothing is left to push (no echo).
        const left = diffJar({ local: local(A.state), removed: new Map(), events: new Map(), synced: A.synced, pending: A.pending, me: A.creds.memberId, now: t + 1 })
        expect(left.ops).toEqual([])
      }),
      { numRuns: 40 },
    )
  })

  it('a reach out on one device shows on the other, with the event', async () => {
    const { A, B } = await twoDevices()
    A.do({ type: 'CREATE_PERSON', id: 'p1', jarId: JAR, now: 10, input: personInput })
    await A.sync(100)
    await B.sync(110)
    expect(B.state.extra.persons.map((p) => p.name)).toEqual(['Wanda'])
    A.do({ type: 'LOG_CONTACT', id: 'p1', entryId: 'e1', contactType: 'call', now: 200 })
    await A.sync(210)
    const before = B.seq
    await B.sync(220)
    expect(B.seq).toBeGreaterThan(before)
    expect(B.state.extra.persons[0]!.lastContactAt).toBe(200)
  })

  it('Validates: Requirement 5.2 (changes made offline are pushed after reconnecting)', async () => {
    const { A, B } = await twoDevices()
    A.do({ type: 'CREATE_TASK', payload: { title: 'Offline one', dueDate: null, monster: 'bat' }, now: 10, jarId: JAR })
    A.do({ type: 'CREATE_TASK', payload: { title: 'Offline two', dueDate: null, monster: 'bat' }, now: 11, jarId: JAR })
    // A looks at its changes while offline (the push fails), so they stay pending and keep their time.
    const look = diffJar({ local: local(A.state), removed: A.tracked.removed, events: A.tracked.events, synced: A.synced, pending: A.pending, me: A.creds.memberId, now: 100 })
    A.pending = look.pending
    await A.sync(9000)
    await B.sync(9100)
    expect(B.state.tasks.map((t) => t.title).sort()).toEqual(['Offline one', 'Offline two'])
  })

  it('Validates: Requirement 5.3 (the later change to the same candy wins, whatever order they arrive)', async () => {
    const { A, B } = await twoDevices()
    A.do({ type: 'CREATE_TASK', payload: { title: 'Shared', dueDate: null, monster: 'bat' }, now: 10, jarId: JAR })
    await A.sync(100)
    await B.sync(110)
    const id = A.state.tasks[0]!.id
    A.do({ type: 'EDIT_TASK', taskId: id, payload: { title: 'From A (earlier)', dueDate: null, monster: 'bat' } })
    await A.sync(200) // A's edit is seen at time 200
    B.do({ type: 'EDIT_TASK', taskId: id, payload: { title: 'From B (later)', dueDate: null, monster: 'bat' } })
    await B.sync(300)
    await A.sync(400)
    await B.sync(410)
    expect(A.state.tasks[0]!.title).toBe('From B (later)')
    expect(B.state.tasks[0]!.title).toBe('From B (later)')
  })
})
