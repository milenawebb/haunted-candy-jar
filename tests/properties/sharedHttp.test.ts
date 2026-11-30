// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Env, KvLike } from '../../worker/models'
import { handleShared } from '../../worker/shared/http'
import { CREATE_PER_DAY, JOIN_PER_DAY } from '../../worker/shared/protocol'

/** The Pages gate for shared jars. Validates: Requirements 7.1, 7.2, 7.5, 7.7 */
const ORIGIN = 'https://jar.example'
const ROOM = 'Q'.repeat(22)
const TOKEN = 'T'.repeat(22)
const KEY = 'K'.repeat(22)

function fakeEnv(answer: () => Response = () => new Response('{"ok":true}', { status: 200 })) {
  const calls: { id: string; url: string; method: string; body: string }[] = []
  const kv = new Map<string, string>()
  const RATE: KvLike = { get: async (k) => kv.get(k) ?? null, put: async (k, v) => void kv.set(k, v) }
  const env: Env = {
    RATE,
    RATE_SALT: 'salt',
    ROOMS: {
      idFromName: (name) => name,
      get: (id) => ({
        fetch: async (req: Request) => {
          calls.push({ id: String(id), url: req.url, method: req.method, body: req.method === 'POST' ? await req.text() : '' })
          return answer()
        },
      }),
    },
  }
  return { env, calls, kv }
}

const post = (action: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/shared/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': '1.2.3.4', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
const member = { name: 'Mia', color: 'grape' }
const syncBody = { roomId: ROOM, memberId: 'm1', key: KEY, since: 0, ops: [] }

describe('shared gate: checks', () => {
  it('answers 405 for other methods, 404 for unknown actions, 415 for non-JSON, 400 for bad JSON or shapes', async () => {
    const { env } = fakeEnv()
    expect((await handleShared(new Request(`${ORIGIN}/api/shared/sync`), env)).status).toBe(405)
    expect((await handleShared(post('nothing', {}), env)).status).toBe(404)
    expect((await handleShared(post('__proto__', {}), env)).status).toBe(404)
    expect((await handleShared(post('sync', syncBody, { 'Content-Type': 'text/plain' }), env)).status).toBe(415)
    expect((await handleShared(post('sync', '{nope'), env)).status).toBe(400)
    expect((await handleShared(post('sync', { ...syncBody, roomId: 'short' }), env)).status).toBe(400)
    expect((await handleShared(post('create', { name: '', member, ops: [] }), env)).status).toBe(400)
    expect((await handleShared(post('join', { roomId: ROOM, token: TOKEN, member: { name: 'Mia', color: 'pink' } }), env)).status).toBe(400)
  })

  it('refuses another origin, and allows no Origin header', async () => {
    const { env } = fakeEnv()
    expect((await handleShared(post('sync', syncBody, { Origin: 'https://evil.example' }), env)).status).toBe(403)
    const noOrigin = post('sync', syncBody)
    noOrigin.headers.delete('Origin')
    expect((await handleShared(noOrigin, env)).status).toBe(200)
  })

  it('refuses bodies over 256 KB, by header and by content', async () => {
    const { env, calls } = fakeEnv()
    const big = JSON.stringify({ ...syncBody, pad: 'x'.repeat(300_000) })
    expect((await handleShared(post('sync', big), env)).status).toBe(413)
    expect((await handleShared(post('sync', big, { 'Content-Length': '999999' }), env)).status).toBe(413)
    expect(calls).toHaveLength(0)
  })

  it('answers 503 when the rooms binding or the limit store is missing', async () => {
    expect((await handleShared(post('sync', syncBody), {})).status).toBe(503)
    const { env } = fakeEnv()
    expect((await handleShared(post('create', { name: 'J', member, ops: [] }), { ROOMS: env.ROOMS })).status).toBe(503)
  })

  it('sets no-store and nosniff, and never sends CORS headers', async () => {
    const { env } = fakeEnv()
    const r = await handleShared(post('sync', syncBody), env)
    expect(r.headers.get('Cache-Control')).toBe('no-store')
    expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(r.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('shared gate: routing and limits', () => {
  it('create gets a fresh random room id, forwarded with the body', async () => {
    const { env, calls } = fakeEnv()
    await handleShared(post('create', { name: 'Chores', member, ops: [] }), env)
    await handleShared(post('create', { name: 'Chores', member, ops: [] }), env)
    expect(calls).toHaveLength(2)
    expect(calls[0]!.id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(calls[0]!.id).not.toBe(calls[1]!.id)
    expect(calls[0]!.url).toBe(`https://room/create?r=${calls[0]!.id}`)
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ name: 'Chores' })
  })

  it('other calls go to the room named in the body', async () => {
    const { env, calls } = fakeEnv()
    await handleShared(post('sync', syncBody), env)
    await handleShared(post('join', { roomId: ROOM, token: TOKEN, member }), env)
    await handleShared(post('admin', { ...syncBody, do: 'rotate' }), env)
    expect(calls.map((c) => [c.id, c.url])).toEqual([
      [ROOM, `https://room/sync?r=${ROOM}`],
      [ROOM, `https://room/join?r=${ROOM}`],
      [ROOM, `https://room/admin?r=${ROOM}`],
    ])
  })

  it('passes the room answer and status through', async () => {
    const { env } = fakeEnv(() => new Response('{"error":"gone","message":"x"}', { status: 410 }))
    const r = await handleShared(post('sync', syncBody), env)
    expect(r.status).toBe(410)
    expect(await r.json()).toMatchObject({ error: 'gone' })
  })

  it('limits creating to 10 a day and joining to 60 a day per client, with a hashed key and no IP stored', async () => {
    const { env, kv } = fakeEnv()
    for (let i = 0; i < CREATE_PER_DAY; i++) expect((await handleShared(post('create', { name: 'J', member, ops: [] }), env, () => 1)).status).toBe(200)
    expect((await handleShared(post('create', { name: 'J', member, ops: [] }), env, () => 1)).status).toBe(429)
    // Another client, and the next day, start fresh.
    expect((await handleShared(post('create', { name: 'J', member, ops: [] }, { 'CF-Connecting-IP': '9.9.9.9' }), env, () => 1)).status).toBe(200)
    expect((await handleShared(post('create', { name: 'J', member, ops: [] }), env, () => 90_000_000)).status).toBe(200)
    for (let i = 0; i < JOIN_PER_DAY; i++) expect((await handleShared(post('join', { roomId: ROOM, token: TOKEN, member }), env, () => 1)).status).toBe(200)
    expect((await handleShared(post('join', { roomId: ROOM, token: TOKEN, member }), env, () => 1)).status).toBe(429)
    for (const key of kv.keys()) {
      expect(key).toMatch(/^rs:(create|join):[0-9a-f]{64}$/)
      expect(key).not.toContain('1.2.3.4')
    }
    // Syncing is not limited here (the room has its own budget).
    for (let i = 0; i < 80; i++) expect((await handleShared(post('sync', syncBody), env)).status).toBe(200)
  })
})

describe('shared gate: WebSocket', () => {
  const upgrade = (headers: Record<string, string> = {}, q = `?r=${ROOM}`) =>
    new Request(`${ORIGIN}/api/shared/ws${q}`, { headers: { Upgrade: 'websocket', Origin: ORIGIN, ...headers } })

  it('forwards an upgrade from our own origin to the room', async () => {
    const { env, calls } = fakeEnv(() => new Response('ok'))
    const r = await handleShared(upgrade(), env)
    expect(r.status).toBe(200)
    expect(calls[0]).toMatchObject({ id: ROOM, url: `https://room/ws?r=${ROOM}`, method: 'GET' })
  })

  it('refuses a missing or foreign Origin, a bad room id, and a plain GET', async () => {
    const { env, calls } = fakeEnv()
    const noOrigin = upgrade()
    noOrigin.headers.delete('Origin')
    expect((await handleShared(noOrigin, env)).status).toBe(403)
    expect((await handleShared(upgrade({ Origin: 'https://evil.example' }), env)).status).toBe(403)
    expect((await handleShared(upgrade({}, '?r=nope'), env)).status).toBe(403)
    expect((await handleShared(new Request(`${ORIGIN}/api/shared/ws?r=${ROOM}`, { headers: { Origin: ORIGIN } }), env)).status).toBe(400)
    expect(calls).toHaveLength(0)
  })
})

describe('deploy config for shared jars', () => {
  const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

  it('the Pages config binds ROOMS to the rooms Worker, with no secret', () => {
    const toml = read('wrangler.toml')
    expect(toml).toMatch(/\[\[durable_objects\.bindings\]\]\s*\nname = "ROOMS"\s*\nclass_name = "JarRoom"\s*\nscript_name = "haunted-candy-jar-rooms"/)
    expect(toml).not.toMatch(/^\s*(secret|api[_-]?token|account_id|token)\s*=/im)
  })

  it('the rooms Worker is SQLite-backed, has no public route and exports JarRoom', () => {
    const toml = read('worker/rooms/wrangler.toml')
    expect(toml).toContain('name = "haunted-candy-jar-rooms"')
    expect(toml).toContain('workers_dev = false')
    expect(toml).toMatch(/new_sqlite_classes = \["JarRoom"\]/)
    expect(toml).not.toMatch(/^\s*(secret|api[_-]?token|account_id|token)\s*=/im)
    expect(read('worker/rooms/index.ts')).toMatch(/export class JarRoom extends DurableObject/)
  })

  it('the route file sends /api/shared to the gate', () => {
    expect(read('functions/api/shared/[[path]].ts')).toContain('handleShared')
  })
})
