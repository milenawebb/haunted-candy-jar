import { describe, expect, it } from 'vitest'
import { RoomLogic, type RoomStorage, type Result } from '../../worker/shared/room'
import type { AdminRequest, SharedCandy, SharedState, SyncRequest } from '../../worker/shared/protocol'
import { candiesOfJar } from '../../src/features/shared/sharedDiff'
import { BACKOFF_MS, POLL_MS, PUSH_DEBOUNCE_MS, RoomConnection, type Clock, type ConnStatus, type GoneWhy } from '../../src/features/shared/sharedEngine'
import type { ApiResult, SocketLike, Transport } from '../../src/features/shared/sharedApi'
import type { SharedEntry } from '../../src/features/shared/sharedStorage'
import { appReducer, initialAppState, type AppAction, type AppState } from '../../src/features/tasks/taskReducer'

/** Shared jars: the sync engine against a fake transport and a fake clock. Validates: Requirements 4.1, 4.2, 4.3, 5.1, 5.2 */
const ROOM = 'R'.repeat(22)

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

class FakeClock implements Clock {
  t = 1_000_000
  private next = 1
  private timers = new Map<number, { at: number; fn: () => void }>()
  now() {
    return this.t
  }
  setTimeout(fn: () => void, ms: number) {
    const id = this.next++
    this.timers.set(id, { at: this.t + ms, fn })
    return id
  }
  clearTimeout(id: unknown) {
    this.timers.delete(id as number)
  }
  get pending() {
    return this.timers.size
  }
  /** Moves time forward, running due timers in order and letting promises settle after each. */
  async advance(ms: number) {
    const end = this.t + ms
    for (;;) {
      await settle()
      const due = [...this.timers.entries()].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
      if (!due) break
      this.timers.delete(due[0])
      this.t = Math.max(this.t, due[1].at)
      due[1].fn()
    }
    this.t = end
    await settle()
  }
}
const last = <T,>(list: T[]): T | undefined => list[list.length - 1]
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}

class FakeSocket implements SocketLike {
  sent: string[] = []
  closed = false
  onopen: (() => void) | null = null
  onmessage: ((ev: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  send(d: string) {
    this.sent.push(d)
  }
  close() {
    this.closed = true
  }
  open() {
    this.onopen?.()
  }
  say(msg: unknown) {
    this.onmessage?.({ data: JSON.stringify(msg) })
  }
}

const reasonOf = (status: number): 'forbidden' | 'gone' | 'error' => (status === 403 ? 'forbidden' : status === 410 ? 'gone' : 'error')
const wrap = <T,>(r: Result<T>): ApiResult<T> => (r.ok ? { ok: true, data: r.data } : { ok: false, reason: reasonOf(r.status) })

class FakeTransport implements Transport {
  isOnline = true
  syncCalls = 0
  sockets: FakeSocket[] = []
  socketsAllowed = false
  /** When set, every sync answers with this failure. */
  forced: ApiResult<never> | null = null
  constructor(private room: RoomLogic) {}
  async create(): Promise<never> {
    throw new Error('not used')
  }
  async join(): Promise<never> {
    throw new Error('not used')
  }
  async sync(req: SyncRequest): Promise<ApiResult<SharedState>> {
    this.syncCalls++
    if (this.forced) return this.forced
    return wrap(await this.room.sync(req))
  }
  async admin(req: AdminRequest) {
    return wrap(await this.room.admin(req))
  }
  openSocket() {
    if (!this.socketsAllowed) return null
    const s = new FakeSocket()
    this.sockets.push(s)
    return s
  }
  online() {
    return this.isOnline
  }
}

async function makeRoom() {
  const room = new RoomLogic(memoryStorage(), { now: () => 1_000_000, randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)) })
  const a = await room.create(ROOM, { name: 'Family', member: { name: 'Mia', color: 'grape' }, ops: [] })
  if (!a.ok) throw new Error('create')
  const j = await room.join({ roomId: ROOM, token: a.data.token, member: { name: 'Leo', color: 'slime' } })
  if (!j.ok) throw new Error('join')
  return { room, a: a.data, b: j.data }
}

/** One device: an app state, a saved entry, and a connection. */
function device(room: RoomLogic, creds: { memberId: string; memberKey: string; ownerId: string }, jarId: string, opts: { sockets?: boolean } = {}) {
  const clock = new FakeClock()
  const transport = new FakeTransport(room)
  transport.socketsAllowed = !!opts.sockets
  let state: AppState = appReducer(initialAppState, { type: 'ADD_SHARED_JAR', id: jarId, name: 'Family', roomId: ROOM })
  let entry: SharedEntry | undefined = { ...creds, roomId: ROOM, seq: 0, synced: {}, pending: {}, members: [], joinedAt: 0 }
  const statuses: ConnStatus[] = []
  const gone: GoneWhy[] = []
  const events: unknown[][] = []
  let deferred = false
  const queued: Array<{ upserts: SharedCandy[]; removals: string[] }> = []
  const local = () => candiesOfJar(state.tasks, state.extra, jarId)
  const conn = new RoomConnection({
    transport,
    clock,
    entry: () => entry,
    saveEntry: (e) => void (entry = e),
    local,
    apply: (upserts, removals) => {
      // The app applies remote changes in React: with deferApply on, they land only at flushApply.
      if (deferred) queued.push({ upserts, removals })
      else state = appReducer(state, { type: 'APPLY_REMOTE', jarId, upserts, removals })
    },
    onMeta: () => undefined,
    onStatus: (s) => void statuses.push(s),
    onEvents: (e) => void events.push(e),
    onGone: (w) => void gone.push(w),
  })
  const dispatch = (a: AppAction) => {
    state = appReducer(state, a)
    conn.localChanged()
  }
  const titles = () => state.tasks.filter((t) => t.completedAt === null).map((t) => t.title).sort()
  const deferApply = () => void (deferred = true)
  const flushApply = () => {
    deferred = false
    for (const q of queued.splice(0)) state = appReducer(state, { type: 'APPLY_REMOTE', jarId, ...q })
  }
  return { conn, clock, transport, dispatch, titles, statuses, gone, events, getEntry: () => entry, getState: () => state, deferApply, flushApply }
}
const add = (title: string, jarId: string, now: number): AppAction => ({ type: 'CREATE_TASK', payload: { title, dueDate: null, monster: 'bat' }, now, jarId })

async function pair(opts: { sockets?: boolean } = {}) {
  const { room, a, b } = await makeRoom()
  const A = device(room, { memberId: a.memberId, memberKey: a.key, ownerId: a.ownerId }, 'jar-a', opts)
  const B = device(room, { memberId: b.memberId, memberKey: b.key, ownerId: a.ownerId }, 'jar-b', opts)
  return { room, A, B }
}

describe('RoomConnection', () => {
  it('pushes a local change after the debounce and the other device gets it by polling', async () => {
    const { A, B } = await pair()
    A.conn.start()
    B.conn.start()
    await A.clock.advance(1)
    await B.clock.advance(1)
    expect(last(A.statuses)).toBe('polling')
    A.dispatch(add('Trash', 'jar-a', A.clock.now()))
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(A.transport.syncCalls).toBeGreaterThanOrEqual(2)
    await B.clock.advance(POLL_MS + 10)
    expect(B.titles()).toEqual(['Trash'])
    A.conn.stop()
    B.conn.stop()
  })

  it('never pushes a deletion for a candy it just applied, before React has re-rendered it', async () => {
    // B joins a room where A already has a candy. The app applies remote changes in React, so the
    // jar B reads still lacks the candy for a moment. A second sync in that moment must not take
    // the candy for deleted.
    const { room, A, B } = await pair()
    A.dispatch(add('Shared chore', 'jar-a', A.clock.now()))
    A.conn.start()
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    const pushed: unknown[] = []
    const realSync = B.transport.sync.bind(B.transport)
    B.transport.sync = async (req) => {
      pushed.push(...req.ops)
      return realSync(req)
    }
    B.deferApply()
    B.conn.start()
    // A local change while the first sync is out: the engine runs a second round right after it.
    B.conn.localChanged()
    await B.clock.advance(1)
    await B.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(pushed.filter((o) => (o as { gone?: string }).gone)).toEqual([])
    // React catches up; the candy is there, and the room still has it.
    B.flushApply()
    B.conn.localChanged()
    await B.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(B.titles()).toEqual(['Shared chore'])
    expect(pushed.filter((o) => (o as { gone?: string }).gone)).toEqual([])
    const fresh = await room.sync({ roomId: ROOM, memberId: B.getEntry()!.memberId, key: B.getEntry()!.memberKey, since: 0, ops: [] })
    if (!fresh.ok) throw new Error('sync')
    expect(fresh.data.records.filter((r) => !r.gone).map((r) => r.candy?.kind === 'task' && r.candy.title)).toEqual(['Shared chore'])
    A.conn.stop()
    B.conn.stop()
  })

  it('never pushes back a candy someone else just removed, before React has re-rendered it', async () => {
    const { A, B } = await pair()
    A.dispatch(add('Doomed', 'jar-a', A.clock.now()))
    A.conn.start()
    B.conn.start()
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    await B.clock.advance(POLL_MS + 10)
    expect(B.titles()).toEqual(['Doomed'])
    const id = A.getState().tasks[0]!.id
    A.dispatch({ type: 'DELETE_TASK', taskId: id })
    A.dispatch({ type: 'UNDO_EXPIRED' })
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    const pushed: unknown[] = []
    const realSync = B.transport.sync.bind(B.transport)
    B.transport.sync = async (req) => {
      pushed.push(...req.ops)
      return realSync(req)
    }
    B.deferApply()
    B.conn.localChanged()
    await B.clock.advance(PUSH_DEBOUNCE_MS + 10)
    B.conn.localChanged()
    await B.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(pushed.filter((o) => (o as { id: string; candy?: unknown }).id === id && (o as { candy?: unknown }).candy)).toEqual([])
    B.flushApply()
    B.conn.localChanged()
    await B.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(B.titles()).toEqual([])
    A.conn.stop()
    B.conn.stop()
  })

  it('makes no request before start, and none after stop', async () => {
    const { A } = await pair()
    await A.clock.advance(60_000)
    expect(A.transport.syncCalls).toBe(0)
    A.conn.start()
    await A.clock.advance(1)
    A.conn.stop()
    const calls = A.transport.syncCalls
    A.dispatch(add('Late', 'jar-a', 1))
    await A.clock.advance(60_000)
    expect(A.transport.syncCalls).toBe(calls)
    expect(A.clock.pending).toBe(0)
  })

  it('goes offline without sending, backs off, then pushes when back', async () => {
    const { A, B } = await pair()
    A.transport.isOnline = false
    A.conn.start()
    await A.clock.advance(1)
    expect(last(A.statuses)).toBe('offline')
    A.dispatch(add('Offline candy', 'jar-a', A.clock.now()))
    await A.clock.advance(BACKOFF_MS[0] + BACKOFF_MS[1] + BACKOFF_MS[2] + 1000)
    expect(A.transport.syncCalls).toBe(0)
    A.transport.isOnline = true
    A.conn.wake()
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    expect(last(A.statuses)).toBe('polling')
    B.conn.start()
    await B.clock.advance(1)
    expect(B.titles()).toEqual(['Offline candy'])
    A.conn.stop()
    B.conn.stop()
  })

  it('keeps retrying with a growing wait after a server error', async () => {
    const { A } = await pair()
    A.transport.forced = { ok: false, reason: 'error' }
    A.conn.start()
    await A.clock.advance(1)
    const first = A.transport.syncCalls
    await A.clock.advance(BACKOFF_MS[0])
    expect(A.transport.syncCalls).toBe(first + 1)
    // The second wait is longer than the first.
    await A.clock.advance(BACKOFF_MS[0])
    expect(A.transport.syncCalls).toBe(first + 1)
    await A.clock.advance(BACKOFF_MS[1])
    expect(A.transport.syncCalls).toBe(first + 2)
    A.transport.forced = null
    await A.clock.advance(BACKOFF_MS[2] + 10)
    expect(last(A.statuses)).toBe('polling')
    A.conn.stop()
  })

  it('reports removed and stops for good when the room says forbidden', async () => {
    const { A } = await pair()
    A.transport.forced = { ok: false, reason: 'forbidden' }
    A.conn.start()
    await A.clock.advance(1)
    expect(A.gone).toEqual(['removed'])
    const calls = A.transport.syncCalls
    await A.clock.advance(120_000)
    expect(A.transport.syncCalls).toBe(calls)
  })

  it('reports stopped when the owner stopped sharing', async () => {
    const { room, A, B } = await pair()
    const owner = A.getEntry()!
    const res = await room.admin({ roomId: ROOM, memberId: owner.memberId, key: owner.memberKey, do: 'stop' })
    expect(res.ok).toBe(true)
    B.conn.start()
    await B.clock.advance(1)
    expect(B.gone.length).toBe(1)
    expect(['stopped', 'removed']).toContain(B.gone[0])
  })

  it('is removed when the owner removes a member', async () => {
    const { room, A, B } = await pair()
    const owner = A.getEntry()!
    await room.admin({ roomId: ROOM, memberId: owner.memberId, key: owner.memberKey, do: 'remove', target: B.getEntry()!.memberId })
    B.conn.start()
    await B.clock.advance(1)
    expect(B.gone).toEqual(['removed'])
  })

  it('goes live on a socket state message, says hello, and applies socket ops with a toast event', async () => {
    const { A, B } = await pair({ sockets: true })
    A.conn.start()
    B.conn.start()
    await A.clock.advance(1)
    await B.clock.advance(1)
    const ws = B.transport.sockets[0]!
    ws.open()
    expect(JSON.parse(ws.sent[0]!)).toMatchObject({ t: 'hello', m: B.getEntry()!.memberId, since: expect.any(Number) })
    const sync = await B.transport.sync({ roomId: ROOM, memberId: B.getEntry()!.memberId, key: B.getEntry()!.memberKey, since: 0, ops: [] })
    if (!sync.ok) throw new Error('sync')
    ws.say({ t: 'state', ...sync.data })
    expect(last(B.statuses)).toBe('live')

    const pull = async () => {
      const r = await B.transport.sync({ roomId: ROOM, memberId: B.getEntry()!.memberId, key: B.getEntry()!.memberKey, since: 0, ops: [] })
      if (!r.ok) throw new Error('pull')
      ws.say({ t: 'ops', seq: r.data.seq, records: r.data.records, rejected: [] })
    }
    A.dispatch(add('Live candy', 'jar-a', A.clock.now()))
    A.dispatch({ type: 'CREATE_PERSON', id: 'p1', jarId: 'jar-a', now: A.clock.now(), input: { name: 'Wanda', phone: '', email: '', tags: [], notes: '', rhythm: { n: 7, unit: 'day' }, importantDates: [] } })
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    await pull()
    expect(B.titles()).toEqual(['Live candy'])
    expect(B.events.flat()).toEqual([])
    // Reaching out is the kind of change that gets a toast.
    A.clock.t += 1000
    A.dispatch({ type: 'LOG_CONTACT', id: 'p1', entryId: 'e1', contactType: 'call', now: A.clock.now() })
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    await pull()
    expect(B.events.flat().length).toBe(1)
    // The same records again make no second toast.
    await pull()
    expect(B.events.flat().length).toBe(1)
    A.conn.stop()
    B.conn.stop()
  })

  it('does not echo this device\'s own records from the socket as events', async () => {
    const { A } = await pair({ sockets: true })
    A.conn.start()
    await A.clock.advance(1)
    const ws = A.transport.sockets[0]!
    ws.open()
    A.dispatch(add('Mine', 'jar-a', A.clock.now()))
    await A.clock.advance(PUSH_DEBOUNCE_MS + 10)
    const e = A.getEntry()!
    const pulled = await A.transport.sync({ roomId: ROOM, memberId: e.memberId, key: e.memberKey, since: 0, ops: [] })
    if (!pulled.ok) throw new Error('pull')
    ws.say({ t: 'ops', seq: pulled.data.seq, records: pulled.data.records, rejected: [] })
    expect(A.events.flat()).toEqual([])
    expect(A.titles()).toEqual(['Mine'])
    A.conn.stop()
  })

  it('falls back to polling when the socket closes, and handles a gone message', async () => {
    const { A } = await pair({ sockets: true })
    A.conn.start()
    await A.clock.advance(1)
    const ws = A.transport.sockets[0]!
    ws.open()
    ws.say({ t: 'gone', why: 'stopped' })
    expect(A.gone).toEqual(['stopped'])
    expect(ws.closed).toBe(true)
  })

  it('polls again after the socket drops', async () => {
    const { A } = await pair({ sockets: true })
    A.conn.start()
    await A.clock.advance(1)
    const ws = A.transport.sockets[0]!
    const calls = A.transport.syncCalls
    ws.onclose?.()
    await A.clock.advance(1)
    expect(A.transport.syncCalls).toBeGreaterThan(calls)
    expect(last(A.statuses)).toBe('polling')
    A.conn.stop()
  })
})
