/**
 * Daily rate limit per client (Req 8.3). The KV key is `rl:` plus the hex
 * SHA-256 of RATE_SALT + client IP + the UTC day, so no IP is ever stored;
 * the value is a count that expires after two days.
 *
 * shortcut: KV counter is approximate, upgrade to a Durable Object for exact limits
 * (KV is eventually consistent, so a burst from one client across edge
 * locations can pass the limit by a few calls).
 *
 * Fails closed: with no RATE binding or no RATE_SALT secret the endpoint
 * answers 503 and the app falls back to its templates.
 */
import { errorResponse, Stop, type RateCheck } from './http'
import type { Env, KvLike } from './models'

export const DEFAULT_DAILY_LIMIT = 20
export const RATE_TTL_SECONDS = 172_800

/** Seconds until the next UTC midnight (for Retry-After). At least 1. */
export function secondsUntilUtcMidnight(now: number): number {
  const d = new Date(now)
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)
  return Math.max(1, Math.ceil((next - now) / 1000))
}

export function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function rateKey(salt: string, ip: string, now: number): Promise<string> {
  return `rl:${await sha256Hex(`${salt}${ip}${utcDay(now)}`)}`
}

/** The daily limit from AI_DAILY_LIMIT, or 20 when unset or not a positive whole number. */
export function dailyLimit(env: Env): number {
  const n = Number(env.AI_DAILY_LIMIT)
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_DAILY_LIMIT
}

/**
 * Counts one call for this client today. Resolves `{ ok: true, count }` while
 * the count stays within the limit, else `{ ok: false }` (the count is not
 * raised past the limit, so a blocked client does not keep writing).
 */
export async function countCall(
  kv: KvLike,
  key: string,
  limit: number,
): Promise<{ ok: true; count: number } | { ok: false }> {
  const current = Number((await kv.get(key)) ?? '0')
  const used = Number.isFinite(current) && current > 0 ? Math.floor(current) : 0
  if (used >= limit) return { ok: false }
  await kv.put(key, String(used + 1), { expirationTtl: RATE_TTL_SECONDS })
  return { ok: true, count: used + 1 }
}

/** The pipeline's rate check. `now` is injectable for tests. */
export function dailyRateCheck(now: () => number = Date.now): RateCheck {
  return async (request, env) => {
    if (!env.RATE || !env.RATE_SALT) throw new Stop(errorResponse('unavailable', 503))
    const ip = request.headers.get('CF-Connecting-IP') ?? ''
    const t = now()
    const result = await countCall(env.RATE, await rateKey(env.RATE_SALT, ip, t), dailyLimit(env))
    if (!result.ok) {
      throw new Stop(errorResponse('limit', 429, { 'Retry-After': String(secondsUntilUtcMidnight(t)) }))
    }
  }
}
