/**
 * The network side of shared jars: the only module that calls `/api/shared`.
 * Every answer is checked with the same zod schemas the server uses, and no
 * call ever throws: a failure comes back as a reason. Same origin only.
 */
import type { z } from 'zod'
import {
  AdminAnswerSchema,
  CreateAnswerSchema,
  JoinAnswerSchema,
  StateSchema,
  type AdminRequest,
  type CreateRequest,
  type JoinRequest,
  type SharedState,
  type SyncRequest,
} from '../../../worker/shared/protocol'

/**
 * Why a call failed. `forbidden` (wrong link, removed member) and `gone` (the
 * owner stopped sharing) are final. `offline` and `error` are worth a retry.
 */
export type ApiFailure = 'offline' | 'error' | 'forbidden' | 'gone' | 'full' | 'limit' | 'too_many' | 'too_big' | 'unavailable'
export type ApiResult<T> = { ok: true; data: T } | { ok: false; reason: ApiFailure }

export type CreateAnswer = z.infer<typeof CreateAnswerSchema>
export type JoinAnswer = z.infer<typeof JoinAnswerSchema>
export type AdminAnswer = z.infer<typeof AdminAnswerSchema>

/** A WebSocket, as much of it as the engine needs (so tests can pass a fake). */
export interface SocketLike {
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: (() => void) | null
  onmessage: ((ev: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

/** What the sync engine needs from the network. */
export interface Transport {
  create(req: CreateRequest): Promise<ApiResult<CreateAnswer>>
  join(req: JoinRequest): Promise<ApiResult<JoinAnswer>>
  sync(req: SyncRequest): Promise<ApiResult<SharedState>>
  admin(req: AdminRequest): Promise<ApiResult<AdminAnswer>>
  /** Opens the live socket for a room, or null when WebSockets are not available. */
  openSocket(roomId: string): SocketLike | null
  /** False when the browser knows it is offline. */
  online(): boolean
}

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

const BY_STATUS: Record<number, ApiFailure> = {
  403: 'forbidden',
  410: 'gone',
  409: 'full',
  413: 'too_big',
  503: 'unavailable',
}

async function post<S extends z.ZodTypeAny>(path: string, body: unknown, schema: S): Promise<ApiResult<z.infer<S>>> {
  if (isOffline()) return { ok: false, reason: 'offline' }
  let res: Response
  try {
    res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
      cache: 'no-store',
    })
  } catch {
    return { ok: false, reason: isOffline() ? 'offline' : 'error' }
  }
  if (res.status === 429) {
    // The daily create and join limit, or the per-member budget.
    const code = await res
      .json()
      .then((b: { error?: string }) => b.error)
      .catch(() => undefined)
    return { ok: false, reason: code === 'limit' ? 'limit' : 'too_many' }
  }
  if (!res.ok) return { ok: false, reason: BY_STATUS[res.status] ?? 'error' }
  try {
    const parsed = schema.safeParse(await res.json())
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, reason: 'error' }
  } catch {
    return { ok: false, reason: 'error' }
  }
}

export const createRoom = (req: CreateRequest) => post('/api/shared/create', req, CreateAnswerSchema)
export const joinRoom = (req: JoinRequest) => post('/api/shared/join', req, JoinAnswerSchema)
export const syncRoom = (req: SyncRequest) => post('/api/shared/sync', req, StateSchema)
export const adminRoom = (req: AdminRequest) => post('/api/shared/admin', req, AdminAnswerSchema)

/** The live socket URL on the same origin (`wss` on https). */
export function socketUrl(location: { protocol: string; host: string }, roomId: string): string {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${scheme}//${location.host}/api/shared/ws?r=${encodeURIComponent(roomId)}`
}

/** The real network. */
export const browserTransport: Transport = {
  create: createRoom,
  join: joinRoom,
  sync: syncRoom,
  admin: adminRoom,
  openSocket(roomId) {
    if (typeof WebSocket === 'undefined' || typeof window === 'undefined') return null
    try {
      return new WebSocket(socketUrl(window.location, roomId)) as unknown as SocketLike
    } catch {
      return null
    }
  },
  online: () => !isOffline(),
}

/** One friendly sentence per failure, for dialogs. */
export const FAILURE_COPY: Record<ApiFailure, string> = {
  offline: 'You seem to be offline. Try again soon.',
  error: 'The ghosts dropped that one. Try again.',
  forbidden: 'That jar link did not work.',
  gone: 'That jar is not shared any more.',
  full: 'That jar already has all its friends.',
  limit: 'The ghosts are resting. Try again tomorrow.',
  too_many: 'Slow down a little, ghost.',
  too_big: 'That jar has too many candies to share.',
  unavailable: 'The sharing ghosts are napping right now.',
}
