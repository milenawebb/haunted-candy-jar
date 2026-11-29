/**
 * Request pipeline shared by the AI endpoints. Pure apart from reading the
 * request: the bindings come in through `env`, so tests pass mocks.
 *
 * Order (design, Req 8.2, 8.3, 12.3): method is POST, Origin absent or the
 * request's own origin (no CORS headers are ever sent), JSON content type,
 * size at most 4 MB (header, then the read body), zod schema, rate limit, the
 * AI call with a 15 s timeout, then output validation. Nothing here logs a
 * body or model output.
 */
import type { z } from 'zod'
import type { Env } from './models'
import { MAX_BODY_BYTES } from './schemas'

export const AI_TIMEOUT_MS = 15_000

/** Friendly copy for each error code. */
export const MESSAGES = {
  method_not_allowed: 'Only POST works here.',
  not_found: 'Nothing haunts this path.',
  bad_origin: 'That request came from somewhere else.',
  unsupported_type: 'Send JSON, please.',
  too_large: 'That is a big one. Try a smaller picture or less text.',
  bad_request: 'That request looks a little odd.',
  limit: 'The ghosts are resting. Try again tomorrow.',
  unavailable: 'The ghosts are napping right now.',
  timeout: 'The ghosts took too long to answer.',
  bad_output: 'The ghosts mumbled something odd.',
  not_ready: 'This spell is not ready yet.',
} as const
export type ErrorCode = keyof typeof MESSAGES

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
}

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, ...extra } })
}

export function errorResponse(code: ErrorCode, status: number, extra: Record<string, string> = {}): Response {
  return json({ error: code, message: MESSAGES[code] }, status, extra)
}

/** 404 JSON for any other /api path, so the SPA fallback never answers it with HTML. */
export function notFound(): Response {
  return errorResponse('not_found', 404)
}

/** Thrown inside the pipeline to stop with a ready response. */
export class Stop extends Error {
  constructor(readonly response: Response) {
    super('stop')
  }
}

/** Races a promise against the AI timeout. */
export async function withTimeout<T>(p: Promise<T>, ms: number = AI_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Stop(errorResponse('timeout', 504))), ms)
  })
  try {
    return await Promise.race([p, timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** A daily limit check: resolves when the call may go on, or throws Stop with a 429 or 503. */
export type RateCheck = (request: Request, env: Env) => Promise<void>

/**
 * Runs the checks up to the parsed body, then the rate limit, then `run`.
 * `run` does the AI call (use withTimeout) and validates its output; it may
 * throw Stop with any error response.
 */
export async function pipeline<S extends z.ZodTypeAny>(
  request: Request,
  env: Env,
  schema: S,
  rateCheck: RateCheck,
  run: (body: z.infer<S>) => Promise<Response>,
): Promise<Response> {
  try {
    if (request.method !== 'POST') return errorResponse('method_not_allowed', 405, { Allow: 'POST' })
    const origin = request.headers.get('Origin')
    if (origin !== null && origin !== new URL(request.url).origin) return errorResponse('bad_origin', 403)
    const type = request.headers.get('Content-Type') ?? ''
    if (!/^application\/json\b/i.test(type)) return errorResponse('unsupported_type', 415)
    const declared = Number(request.headers.get('Content-Length') ?? '0')
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return errorResponse('too_large', 413)
    const text = await request.text()
    if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return errorResponse('too_large', 413)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return errorResponse('bad_request', 400)
    }
    const parsed = schema.safeParse(raw)
    if (!parsed.success) return errorResponse('bad_request', 400)
    if (!env.AI) return errorResponse('unavailable', 503)
    await rateCheck(request, env)
    return await run(parsed.data)
  } catch (err) {
    if (err instanceof Stop) return err.response
    // Never log the body or the model output; only that a call failed.
    return errorResponse('unavailable', 503)
  }
}
