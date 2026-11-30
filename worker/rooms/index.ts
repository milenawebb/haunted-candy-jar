/**
 * The rooms Worker: it holds the `JarRoom` Durable Object class (one object
 * per shared jar). A Cloudflare Pages project cannot define a Durable Object
 * class, so this is a separate Worker that the Pages project binds to (see
 * the root wrangler.toml, binding ROOMS with script_name). The default export
 * only answers 404: the object is reached through the binding, never over
 * the public internet (workers_dev is off in worker/rooms/wrangler.toml).
 *
 * All the rules live in worker/shared/room.ts (pure, tested). This file only
 * connects them to Durable Object storage and WebSockets (Hibernation API).
 */
import { DurableObject } from 'cloudflare:workers'
import { RoomLogic, type Notice, type Result, type RoomStorage } from '../shared/room'
import {
  AdminRequestSchema,
  BODY_MAX_BYTES,
  CreateRequestSchema,
  HelloSchema,
  JoinRequestSchema,
  RoomIdSchema,
  SHARED_MESSAGES,
  SyncRequestSchema,
  WsOpsSchema,
  type ServerMessage,
} from '../shared/protocol'

interface Attachment {
  memberId: string | null
  /** Highest sequence number this socket has been sent. */
  since: number
  /** Start of the current message budget window, and the messages counted in it. */
  win: number
  n: number
}

const WS_WINDOW_MS = 10_000
const WS_MESSAGES_PER_WINDOW = 60
const HELLO_WAIT_MS = 5_000
const OPEN = 1

function adapt(s: DurableObjectStorage): RoomStorage {
  return {
    get: <T>(k: string) => s.get<T>(k),
    put: async (k, v) => {
      await s.put(k, v)
    },
    delete: async (k) => {
      await s.delete(k)
    },
    list: <T>(prefix: string) => s.list<T>({ prefix }),
    deleteAll: () => s.deleteAll(),
  }
}

const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

function answer<T>(result: Result<T>): Response {
  if (result.ok) return reply(200, result.data)
  return reply(result.status, { error: result.error, message: SHARED_MESSAGES[result.error] })
}

export class JarRoom extends DurableObject {
  private logic: RoomLogic
  /** Calls run one at a time, so a read, a crypto step and a write never interleave. */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env as never)
    this.logic = new RoomLogic(adapt(ctx.storage), {
      now: () => Date.now(),
      randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
      connected: () => this.openMemberIds(),
    })
    // Keeps idle sockets alive without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => undefined)
    return run
  }

  private openMemberIds(): string[] {
    const ids: string[] = []
    for (const ws of this.ctx.getWebSockets()) {
      if (ws.readyState !== OPEN) continue
      const a = ws.deserializeAttachment() as Attachment | null
      if (a?.memberId) ids.push(a.memberId)
    }
    return ids
  }

  /* --------------------------------------------------------------- HTTP */

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const route = url.pathname.slice(1)
    if (route === 'ws') return this.openSocket(request)
    if (request.method !== 'POST') return reply(405, { error: 'bad_request', message: SHARED_MESSAGES.bad_request })
    const text = await request.text()
    if (text.length > BODY_MAX_BYTES) return reply(413, { error: 'too_big', message: SHARED_MESSAGES.too_big })
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      return reply(400, { error: 'bad_request', message: SHARED_MESSAGES.bad_request })
    }
    return this.serial(async () => {
      const bad = reply(400, { error: 'bad_request', message: SHARED_MESSAGES.bad_request })
      switch (route) {
        case 'create': {
          const roomId = RoomIdSchema.safeParse(url.searchParams.get('r'))
          const req = CreateRequestSchema.safeParse(raw)
          if (!roomId.success || !req.success) return bad
          return this.finish(await this.logic.create(roomId.data, req.data))
        }
        case 'join': {
          const req = JoinRequestSchema.safeParse(raw)
          return req.success ? this.finish(await this.logic.join(req.data)) : bad
        }
        case 'sync': {
          const req = SyncRequestSchema.safeParse(raw)
          return req.success ? this.finish(await this.logic.sync(req.data)) : bad
        }
        case 'admin': {
          const req = AdminRequestSchema.safeParse(raw)
          return req.success ? this.finish(await this.logic.admin(req.data)) : bad
        }
        default:
          return reply(404, { error: 'bad_request', message: SHARED_MESSAGES.bad_request })
      }
    })
  }

  private async finish<T>(result: Result<T>): Promise<Response> {
    if (result.ok) await this.dispatch(result.notices)
    return answer(result)
  }

  /* ---------------------------------------------------------- WebSocket */

  private openSocket(request: Request): Response {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 })
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ memberId: null, since: 0, win: Date.now(), n: 0 } satisfies Attachment)
    // A socket that never says hello is closed.
    setTimeout(() => {
      try {
        const a = server.deserializeAttachment() as Attachment | null
        if (server.readyState === OPEN && !a?.memberId) server.close(4401, 'hello')
      } catch {
        /* already closed */
      }
    }, HELLO_WAIT_MS)
    return new Response(null, { status: 101, webSocket: client })
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    try {
      ws.send(JSON.stringify(message))
    } catch {
      /* the socket is gone */
    }
  }

  private async dispatch(notices: Notice[], except?: WebSocket): Promise<void> {
    for (const notice of notices) {
      const sockets = this.ctx.getWebSockets().filter((ws) => ws.readyState === OPEN)
      if (notice.t === 'ops') {
        for (const ws of sockets) {
          const a = ws.deserializeAttachment() as Attachment | null
          if (ws === except || !a?.memberId) continue
          a.since = Math.max(a.since, notice.seq)
          ws.serializeAttachment(a)
          this.send(ws, { t: 'ops', seq: notice.seq, records: notice.records, rejected: [] })
        }
      } else if (notice.t === 'members') {
        const message = await this.logic.membersMessage()
        if (!message) continue
        for (const ws of sockets) if ((ws.deserializeAttachment() as Attachment | null)?.memberId) this.send(ws, message)
      } else if (notice.why === 'stopped') {
        for (const ws of sockets) {
          this.send(ws, { t: 'gone', why: 'stopped' })
          ws.close(1000, 'stopped')
        }
      } else {
        for (const ws of sockets) {
          if ((ws.deserializeAttachment() as Attachment | null)?.memberId !== notice.memberId) continue
          this.send(ws, { t: 'gone', why: 'removed' })
          ws.close(1000, 'removed')
        }
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    await this.serial(async () => {
      const att = (ws.deserializeAttachment() as Attachment | null) ?? { memberId: null, since: 0, win: Date.now(), n: 0 }
      if (typeof message !== 'string' || message.length > BODY_MAX_BYTES) {
        ws.close(1009, 'too big')
        return
      }
      const now = Date.now()
      if (now - att.win > WS_WINDOW_MS) {
        att.win = now
        att.n = 0
      }
      att.n += 1
      if (att.n > WS_MESSAGES_PER_WINDOW) {
        ws.close(1008, 'slow down')
        return
      }
      let data: unknown
      try {
        data = JSON.parse(message)
      } catch {
        ws.close(1003, 'bad message')
        return
      }
      if (!att.memberId) {
        const hello = HelloSchema.safeParse(data)
        if (!hello.success) {
          ws.close(1008, 'hello')
          return
        }
        const r = await this.logic.hello(hello.data.m, hello.data.k, hello.data.since)
        if (!r.ok) {
          this.send(ws, { t: 'gone', why: r.status === 410 ? 'stopped' : 'removed' })
          ws.close(1008, 'forbidden')
          return
        }
        att.memberId = hello.data.m
        att.since = r.data.seq
        ws.serializeAttachment(att)
        this.send(ws, { t: 'state', ...r.data })
        await this.dispatch([{ t: 'members' }], ws)
        return
      }
      const ops = WsOpsSchema.safeParse(data)
      if (!ops.success) {
        this.send(ws, { t: 'error', error: 'bad_request' })
        ws.serializeAttachment(att)
        return
      }
      const r = await this.logic.syncMember(att.memberId, att.since, ops.data.ops)
      if (!r.ok) {
        if (r.status === 403 || r.status === 410) {
          this.send(ws, { t: 'gone', why: r.status === 410 ? 'stopped' : 'removed' })
          ws.close(1008, 'forbidden')
        } else {
          this.send(ws, { t: 'error', error: r.error === 'too_big' ? 'too_big' : r.error === 'too_many' ? 'too_many' : 'bad_request' })
          ws.serializeAttachment(att)
        }
        return
      }
      att.since = r.data.seq
      ws.serializeAttachment(att)
      this.send(ws, { t: 'ops', seq: r.data.seq, records: r.data.records, rejected: r.data.rejected })
      await this.dispatch(r.notices, ws)
    })
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    try {
      ws.close(code, reason)
    } catch {
      /* already closed */
    }
    await this.serial(() => this.dispatch([{ t: 'members' }], ws))
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws, 1011, 'error')
  }
}

export default {
  fetch(): Response {
    return new Response('Nothing haunts this path.', { status: 404 })
  },
}
