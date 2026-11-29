// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { json, notFound, pipeline, withTimeout, Stop, MESSAGES } from '../../worker/http'
import type { Env } from '../../worker/models'
import { MAX_BODY_BYTES } from '../../worker/schemas'

/** The request pipeline order. Validates: Requirements 8.2, 12.3 */
const URL_ = 'https://jar.example/api/test'
const env: Env = { AI: { run: async () => ({}) } }
const pass = async () => {}
const schema = z.object({ a: z.number() }).strict()

function req(init: { method?: string; origin?: string | null; type?: string; body?: string; length?: string } = {}) {
  const headers = new Headers()
  if (init.origin !== null) headers.set('Origin', init.origin ?? 'https://jar.example')
  headers.set('Content-Type', init.type ?? 'application/json')
  if (init.length) headers.set('Content-Length', init.length)
  const method = init.method ?? 'POST'
  return new Request(URL_, { method, headers, body: method === 'GET' ? undefined : (init.body ?? '{"a":1}') })
}
const run = (r: Request, e: Env = env) => pipeline(r, e, schema, pass, async (b) => json({ got: b.a }))
const code = async (r: Response) => ((await r.json()) as { error?: string }).error

describe('pipeline', () => {
  it('a good request reaches run, with no-store and nosniff headers', async () => {
    const r = await run(req())
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ got: 1 })
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
  it('no Origin header is fine (same-origin navigations and some browsers)', async () => {
    expect((await run(req({ origin: null }))).status).toBe(200)
  })
  it('checks in order: method, Origin, type, size, JSON, schema, AI binding', async () => {
    const get = await run(req({ method: 'GET' }))
    expect([get.status, await code(get), get.headers.get('Allow')]).toEqual([405, 'method_not_allowed', 'POST'])
    expect((await run(req({ origin: 'https://evil.example' }))).status).toBe(403)
    expect((await run(req({ type: 'text/plain' }))).status).toBe(415)
    expect((await run(req({ length: String(MAX_BODY_BYTES + 1) }))).status).toBe(413)
    expect((await run(req({ body: 'x'.repeat(MAX_BODY_BYTES + 1) }))).status).toBe(413)
    expect((await run(req({ body: '{not json' }))).status).toBe(400)
    expect((await run(req({ body: '{"a":"one"}' }))).status).toBe(400)
    expect((await run(req({ body: '{"a":1,"b":2}' }))).status).toBe(400)
    expect((await run(req(), {})).status).toBe(503)
  })
  it('friendly JSON errors, and the 404 for unknown paths', async () => {
    const r = notFound()
    expect(r.status).toBe(404)
    expect(await r.json()).toEqual({ error: 'not_found', message: MESSAGES.not_found })
  })
  it('a thrown Stop becomes its response; anything else is a 503 without details', async () => {
    const stop = await pipeline(req(), env, schema, pass, async () => {
      throw new Stop(json({ error: 'x', message: 'y' }, 418))
    })
    expect(stop.status).toBe(418)
    const boom = await pipeline(req(), env, schema, pass, async () => {
      throw new Error('secret detail')
    })
    expect(boom.status).toBe(503)
    expect(await boom.text()).not.toContain('secret')
  })
  it('withTimeout rejects with a 504 Stop', async () => {
    await expect(withTimeout(new Promise(() => {}), 10)).rejects.toBeInstanceOf(Stop)
    await expect(withTimeout(Promise.resolve(3), 10)).resolves.toBe(3)
  })
})
