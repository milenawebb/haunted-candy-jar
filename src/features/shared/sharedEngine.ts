/**
 * The sync engine for one shared jar on this device (`RoomConnection`). It
 * has no React in it: the provider passes in how to read and save things, and
 * the network comes in as a `Transport`, so tests run it against a fake room.
 *
 * Pushing always goes over HTTP (`sync`), so each push gets its own answer.
 * The WebSocket only listens: it brings other members' changes, the member
 * list and the "gone" notice. Without a socket the engine polls every 5 s.
 * When requests fail it waits 1 s, 2 s, 4 s ... up to 30 s and tries again.
 */
import { MemberRefSchema, OPS_MAX, ServerMessageSchema, type MemberRef, type SharedCandy, type SharedState } from '../../../worker/shared/protocol'
import { fingerprint } from '../../../worker/shared/merge'
import type { Candy } from '../candy/candyTypes'
import {
  GONE_HASH,
  acknowledge,
  applyRecords,
  diffJar,
  emptyTracked,
  hashOf,
  settleTracked,
  trackChanges,
  type IncomingEvent,
  type Tracked,
} from './sharedDiff'
import type { SharedEntry } from './sharedStorage'
import type { SocketLike, Transport } from './sharedApi'

export type ConnStatus = 'connecting' | 'live' | 'polling' | 'offline'
export type GoneWhy = 'removed' | 'stopped'

/** Room facts the UI shows. `online` is in memory only. */
export interface RoomMeta {
  name: string
  ownerId: string
  members: MemberRef[]
  online: string[]
}

export interface Clock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
}

export const browserClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
}

export interface ConnectionDeps {
  transport: Transport
  clock: Clock
  /** The saved entry for this jar (read fresh each time, it may change while a request is out). */
  entry(): SharedEntry | undefined
  saveEntry(entry: SharedEntry): void
  /** The candies of the jar right now. */
  local(): Candy[]
  /**
   * Puts server changes into the jar. `live` is false while catching up (the first sync after a
   * load or a reconnect), true for changes that arrive while the app is open (for the "pop").
   */
  apply(upserts: SharedCandy[], removals: string[], live: boolean): void
  onMeta(meta: RoomMeta): void
  onStatus(status: ConnStatus): void
  /** Other members' changes, as they happen (never the backlog seen while catching up). */
  onEvents(events: IncomingEvent[]): void
  /** The room said this device is out (removed, or the owner stopped sharing). Final. */
  onGone(why: GoneWhy): void
}

export const PUSH_DEBOUNCE_MS = 300
export const POLL_MS = 5_000
export const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const
export const PING_MS = 30_000
/** A server change the app state still does not show after this long is no longer overlaid (safety net). */
export const UNSEEN_MAX_MS = 10_000
/** Events older than this, when they arrive, are old news and get no toast. */
export const EVENT_FRESH_MS = 2 * 60_000

export class RoomConnection {
  private tracked: Tracked
  /** Ids just put in from the server, with the fingerprint they got (or gone), so the tracker skips them. */
  private fromServer = new Map<string, string>()
  /**
   * Server changes handed to `apply` that the app state may not show yet (React applies them on
   * its next render). Until the next `localChanged`, the engine reads the jar through this
   * overlay, so a sync in between never takes a just-added candy for deleted, or pushes back one
   * someone else just removed. `null` means removed.
   */
  private unseen = new Map<string, { candy: SharedCandy | null; at: number }>()
  private status: ConnStatus = 'connecting'
  private socket: SocketLike | null = null
  private socketLive = false
  private inFlight = false
  private again = false
  private closed = false
  private failures = 0
  private socketFailures = 0
  /** Timers by purpose, so each kind is pending at most once. */
  private timers = new Map<'push' | 'retry' | 'poll' | 'socket' | 'ping', unknown>()

  constructor(private deps: ConnectionDeps) {
    this.tracked = trackChanges(emptyTracked(), deps.local())
  }

  get currentStatus(): ConnStatus {
    return this.status
  }

  /** Starts: a first sync (pushes what changed while away, including before a reload), then the socket. */
  start(): void {
    void this.syncNow(true)
  }

  stop(): void {
    this.closed = true
    for (const id of this.timers.values()) this.deps.clock.clearTimeout(id)
    this.timers.clear()
    this.dropSocket()
  }

  /** Call after every change of the app state. Changes are tracked now and pushed shortly after. */
  localChanged(): void {
    if (this.closed) return
    const local = this.deps.local()
    // Forget overlay entries the state now shows (a state change from just before an apply may still
    // arrive after it, so nothing is dropped on trust). Old entries expire as a safety net.
    const nowMs = this.deps.clock.now()
    for (const [id, u] of this.unseen) {
      const c = local.find((x) => x.id === id)
      const shown = u.candy === null ? !c : c !== undefined && hashOf(c) === fingerprint(u.candy)
      if (shown || nowMs - u.at > UNSEEN_MAX_MS) this.unseen.delete(id)
    }
    const ignore = new Set<string>()
    for (const [id, hash] of this.fromServer) {
      const c = local.find((x) => x.id === id)
      if (hash === GONE_HASH ? !c : c && hashOf(c) === hash) ignore.add(id)
    }
    this.fromServer.clear()
    this.tracked = trackChanges(this.tracked, local, ignore)
    this.later('push', PUSH_DEBOUNCE_MS, () => void this.syncNow(false))
  }

  /** The browser came back online or the tab became visible: try now. */
  wake(): void {
    if (this.closed) return
    this.failures = 0
    void this.syncNow(false)
    if (!this.socket) this.openSocket()
  }

  /* ----------------------------------------------------------- helpers */

  /** The jar as it is after every server change handed to the app, shown or not. */
  private localView(): Candy[] {
    const base = this.deps.local()
    if (this.unseen.size === 0) return base
    const out: Candy[] = []
    const seen = new Set<string>()
    for (const c of base) {
      seen.add(c.id)
      const u = this.unseen.get(c.id)
      if (u && u.candy === null) continue // removed by someone else, not gone from the state yet
      // The payload is what the diff compares; local-only fields (jar, desk spot) stay the local ones.
      out.push(u?.candy ? ({ ...c, ...u.candy } as Candy) : c)
    }
    for (const [id, u] of this.unseen) if (u.candy && !seen.has(id)) out.push(u.candy as Candy)
    return out
  }

  private later(kind: 'push' | 'retry' | 'poll' | 'socket' | 'ping', ms: number, fn: () => void): void {
    const old = this.timers.get(kind)
    if (old !== undefined) this.deps.clock.clearTimeout(old)
    this.timers.set(
      kind,
      this.deps.clock.setTimeout(() => {
        this.timers.delete(kind)
        if (!this.closed) fn()
      }, ms),
    )
  }

  private cancel(kind: 'push' | 'retry' | 'poll' | 'socket' | 'ping'): void {
    const id = this.timers.get(kind)
    if (id !== undefined) this.deps.clock.clearTimeout(id)
    this.timers.delete(kind)
  }

  private setStatus(s: ConnStatus): void {
    if (this.status === s) return
    this.status = s
    this.deps.onStatus(s)
  }

  private gone(why: GoneWhy): void {
    if (this.closed) return
    this.stop()
    this.deps.onGone(why)
  }

  /* -------------------------------------------------------------- sync */

  private async syncNow(catchUp: boolean): Promise<void> {
    if (this.closed) return
    if (this.inFlight) {
      this.again = true
      return
    }
    this.inFlight = true
    this.cancel('push')
    try {
      let first = true
      do {
        this.again = false
        const ok = await this.round(catchUp && first)
        first = false
        if (!ok) return
      } while (this.again && !this.closed)
      this.failures = 0
      if (!this.socketLive) {
        this.setStatus('polling')
        this.later('poll', POLL_MS, () => void this.syncNow(false))
        if (!this.socket && !this.timers.has('socket')) this.openSocket()
      }
    } finally {
      this.inFlight = false
    }
  }

  /** One push and pull. False when it failed (a retry is scheduled, or the jar is gone). */
  private async round(catchUp: boolean): Promise<boolean> {
    const entry = this.deps.entry()
    if (!entry) {
      this.stop()
      return false
    }
    const now = this.deps.clock.now()
    const diff = diffJar({
      local: this.localView(),
      removed: this.tracked.removed,
      events: this.tracked.events,
      synced: entry.synced,
      pending: entry.pending,
      me: entry.memberId,
      now,
    })
    // Saved before sending, so a change keeps its first-seen time across a reload.
    this.deps.saveEntry({ ...entry, pending: diff.pending })
    const batch = diff.ops.slice(0, OPS_MAX)
    if (!this.deps.transport.online()) return this.failed()
    const res = await this.deps.transport.sync({
      roomId: entry.roomId,
      memberId: entry.memberId,
      key: entry.memberKey,
      since: entry.seq,
      ops: batch,
    })
    if (this.closed) return false
    if (!res.ok) {
      if (res.reason === 'forbidden') this.gone('removed')
      else if (res.reason === 'gone') this.gone('stopped')
      else return this.failed()
      return false
    }
    const cur = this.deps.entry()
    if (!cur) return false
    const acked = acknowledge(cur.synced, cur.pending, batch, res.data.rejected, cur.memberId)
    const refused = new Set(res.data.rejected)
    this.tracked = settleTracked(this.tracked, batch.map((o) => o.id).filter((id) => !refused.has(id)))
    this.receive({ ...cur, ...acked }, res.data, catchUp)
    if (diff.ops.length > batch.length) this.again = true
    return true
  }

  private failed(): false {
    this.setStatus('offline')
    const wait = BACKOFF_MS[Math.min(this.failures, BACKOFF_MS.length - 1)]!
    this.failures += 1
    this.cancel('poll')
    this.later('retry', wait, () => void this.syncNow(false))
    return false
  }

  /** Applies a state or a batch of records to the jar and saves where this device is. */
  private receive(entry: SharedEntry, state: Partial<SharedState> & Pick<SharedState, 'seq' | 'records'>, catchUp: boolean): void {
    const records = state.records
    const applied = applyRecords({ records, local: this.localView(), synced: entry.synced, pending: entry.pending, me: entry.memberId })
    const meta =
      state.members && state.ownerId !== undefined
        ? { members: state.members.filter((m) => MemberRefSchema.safeParse(m).success), ownerId: state.ownerId }
        : {}
    this.deps.saveEntry({ ...entry, ...meta, synced: applied.synced, pending: applied.pending, seq: Math.max(entry.seq, state.seq) })
    if (applied.upserts.length > 0 || applied.removals.length > 0) {
      // After applying, the local candy's payload equals the record (Property 4), so the fingerprints match.
      const at = this.deps.clock.now()
      for (const c of applied.upserts) {
        this.fromServer.set(c.id, fingerprint(c))
        this.unseen.set(c.id, { candy: c, at })
      }
      for (const id of applied.removals) {
        this.fromServer.set(id, GONE_HASH)
        this.unseen.set(id, { candy: null, at })
      }
      this.deps.apply(applied.upserts, applied.removals, !catchUp)
    }
    if (state.members && state.ownerId !== undefined && state.name !== undefined) {
      this.deps.onMeta({ name: state.name, ownerId: state.ownerId, members: state.members, online: state.online ?? [] })
    }
    if (!catchUp) {
      const fresh = applied.events.filter((e) => this.deps.clock.now() - e.at <= EVENT_FRESH_MS)
      if (fresh.length > 0) this.deps.onEvents(fresh)
    }
  }

  /* ------------------------------------------------------------ socket */

  private openSocket(): void {
    if (this.closed || this.socket) return
    const entry = this.deps.entry()
    if (!entry) return
    const ws = this.deps.transport.openSocket(entry.roomId)
    if (!ws) return
    this.socket = ws
    ws.onopen = () => {
      const e = this.deps.entry()
      if (!e) return
      ws.send(JSON.stringify({ t: 'hello', m: e.memberId, k: e.memberKey, since: e.seq }))
    }
    ws.onmessage = (ev) => this.onSocketMessage(ws, ev.data)
    ws.onerror = () => undefined
    ws.onclose = () => this.onSocketClosed(ws)
  }

  private onSocketMessage(ws: SocketLike, data: unknown): void {
    if (this.closed || ws !== this.socket || typeof data !== 'string' || data === 'pong') return
    let raw: unknown
    try {
      raw = JSON.parse(data)
    } catch {
      return
    }
    const parsed = ServerMessageSchema.safeParse(raw)
    if (!parsed.success) return
    const msg = parsed.data
    const entry = this.deps.entry()
    if (!entry) return
    switch (msg.t) {
      case 'state': {
        this.socketLive = true
        this.socketFailures = 0
        this.cancel('poll')
        this.setStatus('live')
        this.receive(entry, msg, true)
        this.ping()
        break
      }
      case 'ops': {
        // This device's own changes come back in the answer to its push, so they are skipped here.
        const records = msg.records.filter((r) => r.rev.by !== entry.memberId)
        this.receive(entry, { seq: msg.seq, records }, false)
        break
      }
      case 'members':
        this.saveMembers(entry, msg.members, msg.ownerId)
        this.deps.onMeta({ name: msg.name, ownerId: msg.ownerId, members: msg.members, online: msg.online })
        break
      case 'gone':
        this.gone(msg.why)
        break
      case 'error':
        break
    }
  }

  private saveMembers(entry: SharedEntry, members: MemberRef[], ownerId: string): void {
    this.deps.saveEntry({ ...entry, members, ownerId })
  }

  private ping(): void {
    this.later('ping', PING_MS, () => {
      if (!this.socket || !this.socketLive) return
      try {
        this.socket.send('ping')
      } catch {
        /* the close handler takes over */
      }
      this.ping()
    })
  }

  private dropSocket(): void {
    const ws = this.socket
    this.socket = null
    this.socketLive = false
    this.cancel('ping')
    if (!ws) return
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null
    try {
      ws.close(1000, 'bye')
    } catch {
      /* already closed */
    }
  }

  private onSocketClosed(ws: SocketLike): void {
    if (ws !== this.socket) return
    this.dropSocket()
    if (this.closed) return
    // Keep the jar fresh by polling, and try the socket again after a wait.
    const wait = BACKOFF_MS[Math.min(this.socketFailures, BACKOFF_MS.length - 1)]!
    this.socketFailures += 1
    void this.syncNow(false)
    this.later('socket', wait, () => this.openSocket())
  }
}
