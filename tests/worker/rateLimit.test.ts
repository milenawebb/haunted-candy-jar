// @vitest-environment node
import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { pipeline, json, MESSAGES } from '../../worker/http'
import type { Env, KvLike } from '../../worker/models'
import {
  RATE_TTL_SECONDS,
  countCall,
  dailyLimit,
  dailyRateCheck,
  rateKey,
  secondsUntilUtcMidnight,
} from '../../worker/rateLimit'
import { z } from 'zod'

/** Property 23: Rate limit. Validates: Requirement 8.3 */

function memoryKv() {
  const store = new Map<string, string>()
  const puts: { key: string; ttl?: number }[] = []
  const kv: KvLike = {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v, o) => {
      store.set(k, v)
      puts.push({ key: k, ttl: o?.expirationTtl })
    },
  }
  return { kv, store, puts }
}

const DAY = 86_400_000
const T0 = Date.UTC(2025, 9, 31, 10, 0, 0)

function call(env: Env, now: number, ip = '203.0.113.7') {
  const request = new Request('https://jar.example/api/draft', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip },
    body: '{}',
  })
  return pipeline(request, env, z.object({}), dailyRateCheck(() => now), async () => json({ ok: true }))
}

describe('Property 23: Rate limit', () => {
  it('Validates: Requirement 8.3 (up to the limit pass, then 429 with Retry-After and the resting message)', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 8 }), fc.integer({ min: 0, max: 12 }), async (limit, extra) => {
        const { kv } = memoryKv()
        const env: Env = { AI: { run: async () => ({}) }, RATE: kv, RATE_SALT: 'pepper', AI_DAILY_LIMIT: String(limit) }
        for (let i = 0; i < limit; i++) expect((await call(env, T0 + i)).status).toBe(200)
        for (let i = 0; i < extra; i++) {
          const r = await call(env, T0 + limit + i)
          expect(r.status).toBe(429)
          expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0)
          expect(await r.json()).toEqual({ error: 'limit', message: MESSAGES.limit })
        }
      }),
      { numRuns: 100 },
    )
  })

  it('Validates: Requirement 8.3 (a new UTC day, another client, or another salt starts at zero)', async () => {
    const { kv } = memoryKv()
    const env: Env = { AI: { run: async () => ({}) }, RATE: kv, RATE_SALT: 'pepper', AI_DAILY_LIMIT: '1' }
    expect((await call(env, T0)).status).toBe(200)
    expect((await call(env, T0 + 1)).status).toBe(429)
    expect((await call(env, T0 + DAY)).status).toBe(200)
    expect((await call(env, T0 + 2, '198.51.100.9')).status).toBe(200)
    expect((await call({ ...env, RATE_SALT: 'other' }, T0 + 3)).status).toBe(200)
  })

  it('the key is a salted hash (no IP stored) and counts expire after two days', async () => {
    const { kv, store, puts } = memoryKv()
    await countCall(kv, await rateKey('pepper', '203.0.113.7', T0), 5)
    const [key] = [...store.keys()]
    expect(key).toMatch(/^rl:[0-9a-f]{64}$/)
    expect(key).not.toContain('203.0.113.7')
    expect(puts[0]!.ttl).toBe(RATE_TTL_SECONDS)
    expect(await rateKey('pepper', '203.0.113.7', T0)).not.toBe(await rateKey('salt', '203.0.113.7', T0))
  })

  it('a blocked client does not keep writing', async () => {
    const { kv, puts } = memoryKv()
    const key = await rateKey('s', 'ip', T0)
    await countCall(kv, key, 1)
    await countCall(kv, key, 1)
    await countCall(kv, key, 1)
    expect(puts).toHaveLength(1)
  })

  it('fails closed without the RATE binding or the RATE_SALT secret', async () => {
    const ai = { run: async () => ({}) }
    expect((await call({ AI: ai, RATE_SALT: 'x' }, T0)).status).toBe(503)
    expect((await call({ AI: ai, RATE: memoryKv().kv }, T0)).status).toBe(503)
  })

  it('limit parsing and Retry-After', () => {
    expect(dailyLimit({})).toBe(20)
    expect(dailyLimit({ AI_DAILY_LIMIT: '5' })).toBe(5)
    expect(dailyLimit({ AI_DAILY_LIMIT: '-2' })).toBe(20)
    expect(dailyLimit({ AI_DAILY_LIMIT: 'lots' })).toBe(20)
    expect(secondsUntilUtcMidnight(Date.UTC(2025, 9, 31, 23, 59, 30))).toBe(30)
    expect(secondsUntilUtcMidnight(Date.UTC(2025, 9, 31))).toBe(86_400)
  })
})
