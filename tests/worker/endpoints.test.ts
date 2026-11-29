// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleDraft, handleGroupDraft, handleImport } from '../../worker/handlers'
import { AI_TIMEOUT_MS, notFound } from '../../worker/http'
import type { AiBinding, Env, KvLike } from '../../worker/models'
import { MAX_BODY_BYTES } from '../../worker/schemas'

/** The three AI endpoints with a mocked AI binding and KV. Validates: Requirements 8.2, 8.3, 12.3 */

type Handler = (request: Request, env: Env) => Promise<Response>

const ORIGIN = 'https://jar.example'
const SECRET = 'Mina Moonbeam 555-0142 likes owls'

function memoryKv(): KvLike {
  const m = new Map<string, string>()
  return { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) }
}

function envWith(run: AiBinding['run'], limit = '20'): Env {
  return { AI: { run }, RATE: memoryKv(), RATE_SALT: 'test-salt', AI_DAILY_LIMIT: limit }
}

function post(path: string, body: unknown, init: { origin?: string; type?: string; raw?: string; method?: string } = {}) {
  const method = init.method ?? 'POST'
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      'Content-Type': init.type ?? 'application/json',
      Origin: init.origin ?? ORIGIN,
      'CF-Connecting-IP': '203.0.113.7',
    },
    body: method === 'GET' ? undefined : (init.raw ?? JSON.stringify(body)),
  })
}

const endpoints: Array<{
  name: string
  path: string
  handler: Handler
  good: unknown
  /** A good model reply and the response it should give. */
  reply: unknown
  expected: unknown
}> = [
  {
    name: 'import',
    path: '/api/import',
    handler: handleImport,
    good: { text: `${SECRET}\nBoris Batley, boris@example.com` },
    reply: { response: { contacts: [{ name: 'Mina Moonbeam', phone: '555-0142' }, { name: 'Boris Batley', email: 'boris@example.com' }] } },
    expected: { contacts: [{ name: 'Mina Moonbeam', phone: '555-0142' }, { name: 'Boris Batley', email: 'boris@example.com' }], dropped: 0 },
  },
  {
    name: 'draft',
    path: '/api/draft',
    handler: handleDraft,
    good: { firstName: 'Mina', notes: SECRET, recent: [{ type: 'call', at: 1_700_000_000_000 }], channel: 'email', tone: 'warm' },
    reply: { response: 'Subject: Owl news?\n\nHi Mina, how are the owls?' },
    expected: { subject: 'Owl news?', body: 'Hi Mina, how are the owls?' },
  },
  {
    name: 'group-draft',
    path: '/api/group-draft',
    handler: handleGroupDraft,
    good: { groupName: 'Friends', context: SECRET, channel: 'email', tone: 'playful' },
    reply: { response: 'Subject: Boo!\n\nHi all, party Friday.' },
    expected: { subject: 'Boo!', body: 'Hi all, party Friday.' },
  },
]

describe('AI endpoints', () => {
  const spies: ReturnType<typeof vi.spyOn>[] = []
  beforeEach(() => {
    for (const k of ['log', 'info', 'warn', 'error', 'debug'] as const) spies.push(vi.spyOn(console, k).mockImplementation(() => {}))
  })
  afterEach(() => {
    // Nothing is ever logged: no body, no model output, not even an error line.
    for (const s of spies) expect(s).not.toHaveBeenCalled()
    spies.splice(0).forEach((s) => s.mockRestore())
    vi.useRealTimers()
  })

  for (const ep of endpoints) {
    describe(`POST ${ep.path}`, () => {
      const ok = async () => ep.reply

      it('happy path: 200 with the validated answer and no-store', async () => {
        const r = await ep.handler(post(ep.path, ep.good), envWith(ok))
        expect(r.status).toBe(200)
        expect(await r.json()).toEqual(ep.expected)
        expect(r.headers.get('Cache-Control')).toBe('no-store')
        expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull()
      })

      it('wrong method: 405', async () => {
        const r = await ep.handler(post(ep.path, null, { method: 'GET' }), envWith(ok))
        expect(r.status).toBe(405)
        expect(r.headers.get('Allow')).toBe('POST')
      })

      it('bad Origin: 403, and the AI is never called', async () => {
        const run = vi.fn(ok)
        const r = await ep.handler(post(ep.path, ep.good, { origin: 'https://evil.example' }), envWith(run))
        expect(r.status).toBe(403)
        expect(run).not.toHaveBeenCalled()
      })

      it('oversized body: 413', async () => {
        const raw = JSON.stringify({ text: 'x'.repeat(MAX_BODY_BYTES) })
        expect((await ep.handler(post(ep.path, null, { raw }), envWith(ok))).status).toBe(413)
      })

      it('bad JSON or wrong content type: 400 or 415', async () => {
        expect((await ep.handler(post(ep.path, null, { raw: '{"oops' }), envWith(ok))).status).toBe(400)
        expect((await ep.handler(post(ep.path, ep.good, { type: 'text/plain' }), envWith(ok))).status).toBe(415)
      })

      it('schema failure: 400 with friendly JSON', async () => {
        const r = await ep.handler(post(ep.path, { nope: true }), envWith(ok))
        expect(r.status).toBe(400)
        expect(await r.json()).toEqual({ error: 'bad_request', message: 'That request looks a little odd.' })
      })

      it('over the daily limit: 429 with Retry-After', async () => {
        const env = envWith(ok, '1')
        expect((await ep.handler(post(ep.path, ep.good), env)).status).toBe(200)
        const r = await ep.handler(post(ep.path, ep.good), env)
        expect(r.status).toBe(429)
        expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0)
        expect(((await r.json()) as { message: string }).message).toBe('The ghosts are resting. Try again tomorrow.')
      })

      it('AI timeout: 504 after 15 s', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        let called: () => void = () => {}
        const reached = new Promise<void>((resolve) => (called = resolve))
        const pending = ep.handler(
          post(ep.path, ep.good),
          envWith(() => {
            called()
            return new Promise(() => {})
          }),
        )
        // The 15 s timer starts with the AI call, after the body and the rate limit.
        await reached
        await vi.advanceTimersByTimeAsync(AI_TIMEOUT_MS - 10)
        let settled = false
        void pending.then(() => (settled = true))
        await Promise.resolve()
        expect(settled).toBe(false)
        await vi.advanceTimersByTimeAsync(20)
        const r = await pending
        expect(r.status).toBe(504)
      })

      it('malformed model output: 502, never the raw text', async () => {
        const r = await ep.handler(post(ep.path, ep.good), envWith(async () => ({ response: '' })))
        expect(r.status).toBe(502)
        expect(await r.text()).not.toContain(SECRET)
      })

      it('the AI throwing (model down): 503 without details', async () => {
        const r = await ep.handler(post(ep.path, ep.good), envWith(async () => {
          throw new Error(`upstream failed for ${SECRET}`)
        }))
        expect(r.status).toBe(503)
        expect(await r.text()).not.toContain(SECRET)
      })

      it('no AI binding, or no RATE KV: 503, so the app falls back', async () => {
        expect((await ep.handler(post(ep.path, ep.good), { RATE: memoryKv(), RATE_SALT: 's' })).status).toBe(503)
        expect((await ep.handler(post(ep.path, ep.good), { AI: { run: ok }, RATE_SALT: 's' })).status).toBe(503)
      })
    })
  }

  it('any other /api path is a 404 JSON, not the SPA page', async () => {
    const r = notFound()
    expect(r.status).toBe(404)
    expect(r.headers.get('Content-Type')).toContain('application/json')
  })
})
