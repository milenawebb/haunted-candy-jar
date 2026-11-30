/**
 * The Pages side of shared jars: a thin gate in front of the Room. It checks
 * the method, the Origin (same origin only, no CORS headers are ever sent), the
 * content type, the body size and the schema, applies the per-client daily
 * limits for create and join (a salted hash in KV, no IP is stored), then
 * forwards to the Room's Durable Object through the ROOMS binding.
 *
 * Pure apart from the bindings in `env`, so tests pass fakes.
 */
import type { z } from 'zod'
import { notFound } from '../http'
import type { Env } from '../models'
import { countCall, utcDay } from '../rateLimit'
import {
  AdminRequestSchema,
  BODY_MAX_BYTES,
  CREATE_PER_DAY,
  CreateRequestSchema,
  JOIN_PER_DAY,
  JoinRequestSchema,
  RoomIdSchema,
  SHARED_MESSAGES,
  SyncRequestSchema,
  type SharedErrorCode,
} from './protocol'
import { randomToken, sha256Hex } from './room'

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

function problem(code: SharedErrorCode, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: code, message: SHARED_MESSAGES[code] }), {
    status,
    headers: { ...BASE_HEADERS, ...extra },
  })
}

const SCHEMAS = {
  create: CreateRequestSchema,
  join: JoinRequestSchema,
  sync: SyncRequestSchema,
  admin: AdminRequestSchema,
} as const
type Action = keyof typeof SCHEMAS

const isAction = (s: string): s is Action => Object.prototype.hasOwnProperty.call(SCHEMAS, s)

/** The daily per-client limit for create and join. False when the client is over it. */
async function withinDailyLimit(env: Env, request: Request, action: 'create' | 'join', now: number): Promise<boolean | 'unavailable'> {
  if (!env.RATE || !env.RATE_SALT) return 'unavailable'
  const ip = request.headers.get('CF-Connecting-IP') ?? ''
  const hash = await sha256Hex(`${env.RATE_SALT}${ip}${action}${utcDay(now)}`)
  const limit = action === 'create' ? CREATE_PER_DAY : JOIN_PER_DAY
  return (await countCall(env.RATE, `rs:${action}:${hash}`, limit)).ok
}

function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin')
  return origin === null || origin === new URL(request.url).origin
}

export async function handleShared(request: Request, env: Env, now: () => number = Date.now): Promise<Response> {
  try {
    const url = new URL(request.url)
    const action = url.pathname.replace(/^\/api\/shared\/?/, '').replace(/\/$/, '')

    /* WebSocket: GET with an upgrade, from our own page only. */
    if (action === 'ws') {
      if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return problem('bad_request', 400)
      }
      // Browsers always send Origin on a WebSocket, so a missing one is refused too.
      if (request.headers.get('Origin') !== url.origin) return problem('forbidden', 403)
      const roomId = RoomIdSchema.safeParse(url.searchParams.get('r'))
      if (!roomId.success) return problem('forbidden', 403)
      if (!env.ROOMS) return problem('unavailable', 503)
      const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId.data))
      return await stub.fetch(new Request(`https://room/ws?r=${roomId.data}`, request))
    }

    if (!isAction(action)) return notFound()
    if (request.method !== 'POST') return problem('bad_request', 405, { Allow: 'POST' })
    if (!sameOrigin(request)) return problem('forbidden', 403)
    if (!/^application\/json\b/i.test(request.headers.get('Content-Type') ?? '')) return problem('bad_request', 415)
    const declared = Number(request.headers.get('Content-Length') ?? '0')
    if (Number.isFinite(declared) && declared > BODY_MAX_BYTES) return problem('too_big', 413)
    const text = await request.text()
    if (new TextEncoder().encode(text).length > BODY_MAX_BYTES) return problem('too_big', 413)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return problem('bad_request', 400)
    }
    const schema: z.ZodTypeAny = SCHEMAS[action]
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return problem('bad_request', 400)
    if (!env.ROOMS) return problem('unavailable', 503)

    if (action === 'create' || action === 'join') {
      const allowed = await withinDailyLimit(env, request, action, now())
      if (allowed === 'unavailable') return problem('unavailable', 503)
      if (!allowed) return problem('limit', 429)
    }

    // A new room gets a fresh random id here; every other call names its room.
    const roomId = action === 'create' ? randomToken(crypto.getRandomValues(new Uint8Array(16))) : (parsed.data as { roomId: string }).roomId
    const stub = env.ROOMS.get(env.ROOMS.idFromName(roomId))
    const answer = await stub.fetch(
      new Request(`https://room/${action}?r=${roomId}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text }),
    )
    const body = await answer.text()
    return new Response(body, { status: answer.status, headers: BASE_HEADERS })
  } catch {
    // Never log bodies. Only that a call failed.
    return problem('unavailable', 503)
  }
}
