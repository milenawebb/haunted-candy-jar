/**
 * The logic of one shared jar (one Room). Pure apart from the storage and
 * the clock and random source that are passed in, so tests run it against an
 * in-memory fake and the Durable Object runs it against its own storage.
 *
 * Storage layout: `meta`, `m:<memberId>`, `c:<candyId>`, and `gone` (a marker
 * left after "Stop sharing", so later requests get 410).
 *
 * Every failed check on credentials gives the same `forbidden` result, so a
 * caller cannot tell a wrong room from a wrong key. Nothing here logs.
 */
import { clampRev, revEqual, revNewer } from './merge'
import {
  CANDIES_MAX,
  CANDY_BYTES_MAX,
  MEMBERS_MAX,
  MEMBER_REQUESTS_PER_MINUTE,
  ONLINE_WINDOW_MS,
  TOMBSTONE_TTL_MS,
  type AdminRequest,
  type CreateRequest,
  type JoinRequest,
  type MemberInput,
  type MemberRef,
  type Op,
  type Rev,
  type ServerMessage,
  type SharedErrorCode,
  type SharedRecord,
  type SharedState,
  type SyncRequest,
} from './protocol'

/** The storage the room needs (Durable Object storage satisfies it through an adapter). */
export interface RoomStorage {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<void>
  list<T>(prefix: string): Promise<Map<string, T>>
  deleteAll(): Promise<void>
}

export interface RoomDeps {
  now: () => number
  randomBytes: (n: number) => Uint8Array
  /** Member ids that have an open WebSocket right now (the Durable Object knows this). */
  connected?: () => string[]
}

interface Meta {
  name: string
  ownerId: string
  linkHash: string
  createdAt: number
  seq: number
}
interface StoredMember {
  id: string
  name: string
  color: MemberInput['color']
  keyHash: string
  joinedAt: number
}
interface StoredRecord extends SharedRecord {
  goneAt?: number
}

/** What the Durable Object should tell open sockets after a call. */
export type Notice =
  | { t: 'ops'; seq: number; records: SharedRecord[] }
  | { t: 'members' }
  | { t: 'gone'; why: 'stopped' }
  | { t: 'gone'; why: 'removed'; memberId: string }

export type Fail = { ok: false; status: 400 | 403 | 409 | 410 | 413 | 429; error: SharedErrorCode }
export type Ok<T> = { ok: true; data: T; notices: Notice[] }
export type Result<T> = Ok<T> | Fail

const fail = (status: Fail['status'], error: SharedErrorCode): Fail => ({ ok: false, status, error })
const FORBIDDEN = fail(403, 'forbidden')
const ok = <T>(data: T, notices: Notice[] = []): Ok<T> => ({ ok: true, data, notices })

export async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** n random bytes as base64url (16 bytes give 22 characters). */
export function randomToken(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Compares two hex strings without stopping at the first difference. */
function sameHash(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const PURGE_EVERY_MS = 60 * 60 * 1000

export class RoomLogic {
  private seen = new Map<string, number>()
  private budget = new Map<string, { start: number; count: number }>()
  private lastPurge = 0

  constructor(
    private storage: RoomStorage,
    private deps: RoomDeps,
  ) {}

  /* ------------------------------------------------------------ helpers */

  private token = () => randomToken(this.deps.randomBytes(16))

  private async isStopped(): Promise<boolean> {
    return (await this.storage.get<number>('gone')) !== undefined
  }

  private async members(): Promise<StoredMember[]> {
    const map = await this.storage.list<StoredMember>('m:')
    return [...map.values()].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : 1))
  }

  private refs(members: StoredMember[], ownerId: string): MemberRef[] {
    const refs = members.map((m) => ({ id: m.id, name: m.name, color: m.color }))
    return refs.sort((a, b) => Number(b.id === ownerId) - Number(a.id === ownerId))
  }

  /** Counts a request against the member's budget. */
  private spend(memberId: string): boolean {
    const now = this.deps.now()
    const b = this.budget.get(memberId)
    if (!b || now - b.start >= 60_000) {
      this.budget.set(memberId, { start: now, count: 1 })
      return true
    }
    b.count += 1
    return b.count <= MEMBER_REQUESTS_PER_MINUTE
  }

  /** Checks credentials. Gives the same failure for every kind of mistake. */
  private async authenticate(
    memberId: string,
    key: string | null,
  ): Promise<{ meta: Meta; member: StoredMember } | Fail> {
    if (await this.isStopped()) return fail(410, 'gone')
    const meta = await this.storage.get<Meta>('meta')
    const member = await this.storage.get<StoredMember>(`m:${memberId}`)
    // A null key is for a WebSocket that already proved its key in `hello`: the member must still exist.
    const keyHash = key === null ? null : await sha256Hex(key)
    if (!meta || !member || (keyHash !== null && !sameHash(member.keyHash, keyHash))) return FORBIDDEN
    if (!this.spend(memberId)) return fail(429, 'too_many')
    this.seen.set(memberId, this.deps.now())
    return { meta, member }
  }

  /** Records stored with a sequence number above `since`. */
  private async recordsSince(since: number): Promise<SharedRecord[]> {
    const all = await this.storage.list<StoredRecord>('c:')
    const out: SharedRecord[] = []
    for (const r of all.values()) {
      if (r.seq > since) out.push(this.publicRecord(r))
    }
    return out.sort((a, b) => a.seq - b.seq)
  }

  private publicRecord(r: StoredRecord): SharedRecord {
    const { goneAt: _goneAt, ...rest } = r
    void _goneAt
    return rest
  }

  private onlineIds(memberIds: string[]): string[] {
    const now = this.deps.now()
    const live = new Set(this.deps.connected?.() ?? [])
    return memberIds.filter((id) => live.has(id) || now - (this.seen.get(id) ?? -Infinity) <= ONLINE_WINDOW_MS)
  }

  private async stateFor(meta: Meta, since: number, rejected: string[], extra: SharedRecord[] = []): Promise<SharedState> {
    const members = await this.members()
    const records = await this.recordsSince(since)
    const have = new Set(records.map((r) => r.id))
    for (const r of extra) if (!have.has(r.id)) records.push(r)
    return {
      name: meta.name,
      ownerId: meta.ownerId,
      members: this.refs(members, meta.ownerId),
      online: this.onlineIds(members.map((m) => m.id)),
      seq: meta.seq,
      records,
      rejected,
    }
  }

  /** The members message the Durable Object sends to sockets after a change. */
  async membersMessage(): Promise<ServerMessage | null> {
    const meta = await this.storage.get<Meta>('meta')
    if (!meta) return null
    const members = await this.members()
    return {
      t: 'members',
      members: this.refs(members, meta.ownerId),
      online: this.onlineIds(members.map((m) => m.id)),
      ownerId: meta.ownerId,
      name: meta.name,
    }
  }

  /** Marks a member as seen (the Durable Object calls this for WebSocket traffic). */
  touch(memberId: string): void {
    this.seen.set(memberId, this.deps.now())
  }

  /* ---------------------------------------------------------------- ops */

  /**
   * Applies ops. All or nothing: a size or count problem refuses the whole
   * request and changes nothing. Returns the accepted and the refused ops.
   */
  private async applyOps(
    meta: Meta,
    memberId: string,
    ops: Op[],
  ): Promise<{ accepted: SharedRecord[]; rejected: string[]; winners: SharedRecord[] } | Fail> {
    const now = this.deps.now()
    const existing = await this.storage.list<StoredRecord>('c:')
    const byId = new Map<string, StoredRecord>()
    for (const r of existing.values()) byId.set(r.id, r)

    // Size and count checks first, on the whole batch.
    let live = [...byId.values()].filter((r) => r.candy !== undefined).length
    for (const op of ops) {
      if ('candy' in op) {
        if (JSON.stringify(op.candy).length > CANDY_BYTES_MAX) return fail(413, 'too_big')
        if (byId.get(op.id)?.candy === undefined) live += 1
      }
    }
    if (live > CANDIES_MAX) return fail(413, 'too_big')

    const accepted: SharedRecord[] = []
    const rejected: string[] = []
    const winners: SharedRecord[] = []
    let seq = meta.seq
    for (const op of ops) {
      const rev: Rev = clampRev({ at: op.rev.at, by: memberId }, now)
      const prior = byId.get(op.id)
      if (prior && revEqual(prior.rev, rev)) continue // a resend of what is stored
      if (prior && !revNewer(rev, prior.rev)) {
        rejected.push(op.id)
        winners.push(this.publicRecord(prior))
        continue
      }
      seq += 1
      const record: StoredRecord = {
        id: op.id,
        rev,
        seq,
        ...('candy' in op ? { candy: op.candy } : { gone: op.gone, goneAt: now }),
        ...(op.event ? { event: op.event } : {}),
      }
      byId.set(op.id, record)
      await this.storage.put(`c:${op.id}`, record)
      accepted.push(this.publicRecord(record))
    }
    if (seq !== meta.seq) {
      meta.seq = seq
      await this.storage.put('meta', meta)
    }
    return { accepted, rejected, winners }
  }

  private async purge(): Promise<void> {
    const now = this.deps.now()
    if (now - this.lastPurge < PURGE_EVERY_MS) return
    this.lastPurge = now
    const all = await this.storage.list<StoredRecord>('c:')
    for (const r of all.values()) {
      if (r.gone && (r.goneAt ?? 0) < now - TOMBSTONE_TTL_MS) await this.storage.delete(`c:${r.id}`)
    }
  }

  /* -------------------------------------------------------------- calls */

  /** Creates the room for `roomId` (chosen by the caller, random). The creator becomes the owner. */
  async create(roomId: string, req: CreateRequest): Promise<Result<SharedState & { roomId: string; token: string; memberId: string; key: string }>> {
    void roomId
    if ((await this.isStopped()) || (await this.storage.get<Meta>('meta'))) return FORBIDDEN
    const now = this.deps.now()
    const token = this.token()
    const memberId = randomToken(this.deps.randomBytes(8))
    const key = this.token()
    const meta: Meta = { name: req.name, ownerId: memberId, linkHash: await sha256Hex(token), createdAt: now, seq: 0 }
    const member: StoredMember = { id: memberId, name: req.member.name, color: req.member.color, keyHash: await sha256Hex(key), joinedAt: now }
    await this.storage.put('meta', meta)
    await this.storage.put(`m:${memberId}`, member)
    this.seen.set(memberId, now)
    const applied = await this.applyOps(meta, memberId, req.ops)
    if ('ok' in applied) {
      await this.storage.deleteAll()
      return applied
    }
    const state = await this.stateFor(meta, 0, applied.rejected)
    return ok({ ...state, roomId, token, memberId, key })
  }

  async join(req: JoinRequest): Promise<Result<SharedState & { memberId: string; key: string }>> {
    if (await this.isStopped()) return fail(410, 'gone')
    const meta = await this.storage.get<Meta>('meta')
    if (!meta || !sameHash(meta.linkHash, await sha256Hex(req.token))) return FORBIDDEN
    const members = await this.members()
    if (members.length >= MEMBERS_MAX) return fail(409, 'full')
    const now = this.deps.now()
    const memberId = randomToken(this.deps.randomBytes(8))
    const key = this.token()
    const member: StoredMember = { id: memberId, name: req.member.name, color: req.member.color, keyHash: await sha256Hex(key), joinedAt: now }
    await this.storage.put(`m:${memberId}`, member)
    this.seen.set(memberId, now)
    const state = await this.stateFor(meta, 0, [])
    return ok({ ...state, memberId, key }, [{ t: 'members' }])
  }

  /** Pushes ops and returns what changed since `since`. Also the polling call. */
  async sync(req: SyncRequest): Promise<Result<SharedState>> {
    return this.syncCore(req.memberId, req.key, req.since, req.ops)
  }

  /** The same sync for a WebSocket that already sent a valid hello (no key to check again). */
  async syncMember(memberId: string, since: number, ops: Op[]): Promise<Result<SharedState>> {
    return this.syncCore(memberId, null, since, ops)
  }

  /** Checks a WebSocket hello and answers with the state since `since`. */
  async hello(memberId: string, key: string, since: number): Promise<Result<SharedState>> {
    return this.syncCore(memberId, key, since, [])
  }

  private async syncCore(memberId: string, key: string | null, since: number, ops: Op[]): Promise<Result<SharedState>> {
    const auth = await this.authenticate(memberId, key)
    if ('ok' in auth) return auth
    const { meta } = auth
    const applied = await this.applyOps(meta, memberId, ops)
    if ('ok' in applied) return applied
    await this.purge()
    const state = await this.stateFor(meta, since, applied.rejected, applied.winners)
    const notices: Notice[] = applied.accepted.length > 0 ? [{ t: 'ops', seq: meta.seq, records: applied.accepted }] : []
    return ok(state, notices)
  }

  async admin(req: AdminRequest): Promise<Result<{ token?: string }>> {
    const auth = await this.authenticate(req.memberId, req.key)
    if ('ok' in auth) return auth
    const { meta, member } = auth
    const isOwner = member.id === meta.ownerId
    switch (req.do) {
      case 'rotate': {
        if (!isOwner) return FORBIDDEN
        const token = this.token()
        meta.linkHash = await sha256Hex(token)
        await this.storage.put('meta', meta)
        return ok({ token })
      }
      case 'rename': {
        if (!isOwner) return FORBIDDEN
        meta.name = req.name
        await this.storage.put('meta', meta)
        return ok({}, [{ t: 'members' }])
      }
      case 'remove': {
        if (!isOwner || req.target === meta.ownerId) return FORBIDDEN
        const target = await this.storage.get<StoredMember>(`m:${req.target}`)
        if (!target) return FORBIDDEN
        await this.storage.delete(`m:${req.target}`)
        this.seen.delete(req.target)
        return ok({}, [{ t: 'gone', why: 'removed', memberId: req.target }, { t: 'members' }])
      }
      case 'leave': {
        if (isOwner) return FORBIDDEN
        await this.storage.delete(`m:${member.id}`)
        this.seen.delete(member.id)
        return ok({}, [{ t: 'members' }])
      }
      case 'stop': {
        if (!isOwner) return FORBIDDEN
        await this.storage.deleteAll()
        await this.storage.put('gone', this.deps.now())
        this.seen.clear()
        return ok({}, [{ t: 'gone', why: 'stopped' }])
      }
    }
  }
}
