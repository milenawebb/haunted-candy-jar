/**
 * Pure sync logic for one shared jar on a device. No DOM, no network, no clock
 * (`now` comes in).
 *
 * The device keeps, per candy, the stamp and fingerprint of what the server
 * has (`synced`), and when a local change was first seen (`pending`). Pushing
 * is a diff of the local candies against `synced`: nothing needs to be queued
 * by hand, so changes made offline, or before a reload, are found again. Applying
 * server records updates `synced` to match, so applying never causes an echo.
 */
import type { Candy } from '../candy/candyTypes'
import { fingerprint, revNewer } from '../../../worker/shared/merge'
import type { Op, Rev, SharedCandy, SharedEvent, SharedRecord } from '../../../worker/shared/protocol'
import { joinData, type StateExtra } from '../tasks/stateData'
import type { Task } from '../tasks/taskTypes'

/** What the device knows the server has for one candy. `hash` is `'gone'` for a Tombstone. */
export type SyncedMap = Record<string, { rev: Rev; hash: string }>
export type PendingMap = Record<string, number>
export const GONE_HASH = 'gone'

/** The candies of one jar, tasks and people together. */
export function candiesOfJar(tasks: Task[], extra: StateExtra, jarId: string): Candy[] {
  return joinData(tasks, extra).candies.filter((c) => c.jarId === jarId)
}

/**
 * The shared part of a candy. Desk position, snooze, sample flag and jar id
 * are left out on purpose: they are per device.
 */
export function payloadOf(candy: Candy): SharedCandy {
  const stamps = {
    ...(candy.addedBy ? { addedBy: candy.addedBy } : {}),
    ...(candy.assignedTo ? { assignedTo: candy.assignedTo } : {}),
  }
  if (candy.kind === 'task') {
    return {
      kind: 'task',
      id: candy.id,
      title: candy.title,
      dueDate: candy.dueDate,
      monster: candy.monster,
      createdAt: candy.createdAt,
      completedAt: candy.completedAt,
      ...stamps,
    }
  }
  return {
    kind: 'person',
    id: candy.id,
    monster: candy.monster,
    createdAt: candy.createdAt,
    name: candy.name,
    phone: candy.phone,
    email: candy.email,
    tags: candy.tags,
    notes: candy.notes,
    rhythm: candy.rhythm,
    importantDates: candy.importantDates,
    lastContactAt: candy.lastContactAt,
    history: candy.history,
    ...stamps,
  }
}

export const hashOf = (candy: Candy): string => fingerprint(payloadOf(candy))

/** A task whose completion is still inside its undo window: not pushed yet, not counted as gone. */
const isCompleting = (c: Candy) => c.kind === 'task' && c.completedAt !== null

export interface DiffInput {
  /** The candies of the jar right now. */
  local: readonly Candy[]
  /** The candies of the jar at the previous diff (to tell completed from deleted, and a reach out). */
  previous: ReadonlyMap<string, Candy>
  synced: SyncedMap
  pending: PendingMap
  /** This device's member id in the room. */
  me: string
  now: number
}

export interface DiffResult {
  ops: Op[]
  pending: PendingMap
}

/** Finds what to push: new and changed candies, and Tombstones for candies that are gone. */
export function diffJar({ local, previous, synced, pending, me, now }: DiffInput): DiffResult {
  const ops: Op[] = []
  const nextPending: PendingMap = {}
  const present = new Set<string>()

  for (const c of local) {
    present.add(c.id)
    if (isCompleting(c)) {
      // Waiting out the undo window. Keep any pending mark so a restore is still seen as a change.
      if (pending[c.id] !== undefined) nextPending[c.id] = pending[c.id]!
      continue
    }
    const payload = payloadOf(c)
    const known = synced[c.id]
    if (known && known.hash === fingerprint(payload)) continue
    const firstSeen = pending[c.id] ?? now
    nextPending[c.id] = firstSeen
    const at = Math.max(firstSeen, known ? known.rev.at + 1 : 0)
    const op: Op = { id: c.id, rev: { at, by: me }, candy: payload }
    const before = previous.get(c.id)
    if (c.kind === 'person' && before?.kind === 'person' && (c.lastContactAt ?? 0) > (before.lastContactAt ?? 0)) {
      op.event = { k: 'reached', name: c.name }
    }
    ops.push(op)
  }

  for (const [id, known] of Object.entries(synced)) {
    if (present.has(id) || known.hash === GONE_HASH) continue
    const before = previous.get(id)
    const completed = before?.kind === 'task' && before.completedAt !== null
    const firstSeen = pending[id] ?? now
    nextPending[id] = firstSeen
    const op: Op = {
      id,
      rev: { at: Math.max(firstSeen, known.rev.at + 1), by: me },
      gone: completed ? 'completed' : 'deleted',
    }
    if (completed && before?.kind === 'task') op.event = { k: 'done', title: before.title }
    ops.push(op)
  }

  return { ops, pending: nextPending }
}

/**
 * Records that the server took (or refused) the pushed ops. Taken ops become
 * the synced state. Refused ops are left alone: the winning record comes back in
 * the same answer and is applied with `applyRecords`.
 */
export function acknowledge(
  synced: SyncedMap,
  pending: PendingMap,
  ops: readonly Op[],
  rejected: readonly string[],
  me: string,
): { synced: SyncedMap; pending: PendingMap } {
  const nextSynced = { ...synced }
  const nextPending = { ...pending }
  const refused = new Set(rejected)
  for (const op of ops) {
    if (refused.has(op.id)) continue
    nextSynced[op.id] = { rev: { at: op.rev.at, by: me }, hash: 'candy' in op ? fingerprint(op.candy) : GONE_HASH }
    delete nextPending[op.id]
  }
  return { synced: nextSynced, pending: nextPending }
}

export interface IncomingEvent {
  actorId: string
  event: SharedEvent
  /** When it happened (the change stamp time), so old backlog is not announced as news. */
  at: number
}

export interface ApplyInput {
  records: readonly SharedRecord[]
  /** The candies of the jar right now. */
  local: readonly Candy[]
  synced: SyncedMap
  pending: PendingMap
  me: string
}

export interface ApplyResult {
  upserts: SharedCandy[]
  removals: string[]
  synced: SyncedMap
  pending: PendingMap
  events: IncomingEvent[]
}

/**
 * Decides what to do with server records. A record that is not newer than
 * what is known is ignored. A record older than a pending local change loses
 * to it (the local change will be pushed and the server decides). Anything
 * else replaces the local candy, or removes it for a Tombstone.
 */
export function applyRecords({ records, local, synced, pending, me }: ApplyInput): ApplyResult {
  const nextSynced = { ...synced }
  const nextPending = { ...pending }
  const upserts: SharedCandy[] = []
  const removals: string[] = []
  const events: IncomingEvent[] = []
  const here = new Map(local.map((c) => [c.id, c]))

  for (const r of [...records].sort((a, b) => a.seq - b.seq)) {
    const known = nextSynced[r.id]
    if (known && !revNewer(r.rev, known.rev)) continue
    const changedAt = nextPending[r.id]
    if (changedAt !== undefined && here.has(r.id) && revNewer({ at: changedAt, by: me }, r.rev)) continue
    delete nextPending[r.id]
    if (r.candy && !(r.candy.kind === 'task' && r.candy.completedAt !== null)) {
      nextSynced[r.id] = { rev: r.rev, hash: fingerprint(r.candy) }
      upserts.push(r.candy)
    } else {
      nextSynced[r.id] = { rev: r.rev, hash: GONE_HASH }
      removals.push(r.id)
    }
    if (r.event && r.rev.by !== me) events.push({ actorId: r.rev.by, event: r.event, at: r.rev.at })
  }
  return { upserts, removals, synced: nextSynced, pending: nextPending, events }
}

/** Splits ops into rounds the server accepts (at most `size` each). */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
