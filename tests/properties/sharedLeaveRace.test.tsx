import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { GoneNotices } from '../../src/features/shared/GoneNotice'
import { SharedJarPanel } from '../../src/features/shared/SharedJarPanel'
import { SharedSyncProvider } from '../../src/features/shared/SharedSyncProvider'
import type { ApiResult, SocketLike, Transport } from '../../src/features/shared/sharedApi'
import { loadShared } from '../../src/features/shared/sharedStorage'
import { TaskStoreProvider } from '../../src/features/tasks/taskStore'
import { DATA_KEY, SHARED_KEY } from '../../src/utils/persistence'

/**
 * The room tells every socket "gone" when it is stopped or a member leaves, including the socket of
 * the device that asked. That device must not take it for a removal. (Found in the live two tab check.)
 * Validates: Requirements 6.4, 6.5
 */
const ROOM = 'R'.repeat(22)
const JAR = 'jar-todos'
const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }
const person: PersonCandy = {
  kind: 'person', id: 'p1', monster: 'bat', createdAt: 1000, jarId: JAR, isSample: false, name: 'Mina', phone: '', email: '',
  tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [], lastContactAt: null, snoozedUntil: null, history: [],
  addedBy: mia,
}
const state = (memberId: string) => ({
  name: 'To-dos', ownerId: mia.id, members: [mia, leo], online: [memberId], seq: 0, records: [], rejected: [],
})

function seed(role: 'owner' | 'member') {
  window.localStorage.clear()
  const jars: Jar[] = DEFAULT_JARS.map((j) => (j.id === JAR ? { ...j, shared: { roomId: ROOM, role } } : { ...j }))
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [person], jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  const memberId = role === 'owner' ? mia.id : leo.id
  window.localStorage.setItem(
    SHARED_KEY,
    JSON.stringify({
      version: 1,
      jars: { [JAR]: { roomId: ROOM, memberId, memberKey: 'k'.repeat(16), seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: mia.id, joinedAt: 1 } },
    }),
  )
}

/** A live room: sync works, a socket opens, and a stop or leave sends "gone" down every socket before it answers. */
function liveRoom(memberId: string, adminOk = true) {
  const sockets: Array<SocketLike & { say(m: unknown): void }> = []
  const t = {
    create: vi.fn(),
    join: vi.fn(),
    sync: vi.fn(async (): Promise<ApiResult<ReturnType<typeof state>>> => ({ ok: true, data: state(memberId) })),
    admin: vi.fn(async (req: { do: string }): Promise<ApiResult<{ token?: string }>> => {
      if (!adminOk) return { ok: false, reason: 'error' }
      for (const s of sockets) s.say({ t: 'gone', why: req.do === 'stop' ? 'stopped' : 'removed' })
      return { ok: true, data: {} }
    }),
    openSocket: () => {
      const s = {
        sent: [] as string[],
        onopen: null as (() => void) | null,
        onmessage: null as ((ev: { data: unknown }) => void) | null,
        onclose: null as (() => void) | null,
        onerror: null as (() => void) | null,
        send(d: string) {
          this.sent.push(d)
        },
        close() {},
        say(m: unknown) {
          this.onmessage?.({ data: JSON.stringify(m) })
        },
      }
      sockets.push(s)
      return s
    },
    online: () => true,
  }
  return { t: t as unknown as Transport & typeof t, sockets }
}

const mount = (t: Transport, onClose = () => undefined) =>
  render(
    <TaskStoreProvider>
      <SharedSyncProvider transport={t}>
        <SharedJarPanel jarId={JAR} onClose={onClose} />
        <GoneNotices />
      </SharedSyncProvider>
    </TaskStoreProvider>,
  )
const jar = () => (JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { jars: Jar[]; candies: Array<{ id: string; addedBy?: unknown }> })

describe('leaving while connected', () => {
  beforeEach(() => vi.restoreAllMocks())

  it('Validates: Requirement 6.4 (the owner who stops sharing keeps the jar and its candies, and gets no notice)', async () => {
    seed('owner')
    const { t, sockets } = liveRoom(mia.id)
    const onClose = vi.fn()
    mount(t, onClose)
    // The connection is up and listening.
    await waitFor(() => expect(sockets.length).toBe(1))
    const panel = within(screen.getByRole('dialog', { name: 'To-dos' }))
    fireEvent.click(panel.getByRole('button', { name: 'Stop sharing' }))
    fireEvent.click(within(panel.getByRole('alertdialog')).getByRole('button', { name: 'Stop sharing' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'stop' }))
    const data = jar()
    const todos = data.jars.find((j) => j.id === JAR)
    expect(todos).toBeDefined()
    expect(todos!.shared).toBeUndefined()
    expect(data.candies).toHaveLength(1)
    expect(data.candies[0]!.addedBy).toBeUndefined()
    expect(loadShared()).toEqual({})
    expect(screen.queryByText(/not shared any more/)).toBeNull()
  })

  it('Validates: Requirement 6.5 (a member who leaves drops the jar, and gets no "removed" notice)', async () => {
    seed('member')
    const { t, sockets } = liveRoom(leo.id)
    const onClose = vi.fn()
    mount(t, onClose)
    await waitFor(() => expect(sockets.length).toBe(1))
    const panel = within(screen.getByRole('dialog', { name: 'To-dos' }))
    fireEvent.click(panel.getByRole('button', { name: 'Leave this jar' }))
    fireEvent.click(within(panel.getByRole('alertdialog')).getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(jar().jars.some((j) => j.id === JAR)).toBe(false)
    expect(loadShared()).toEqual({})
    expect(screen.queryByText(/removed you/)).toBeNull()
  })

  it('listens again when the stop did not go through', async () => {
    seed('owner')
    const { t, sockets } = liveRoom(mia.id, false)
    mount(t)
    await waitFor(() => expect(sockets.length).toBe(1))
    const panel = within(screen.getByRole('dialog', { name: 'To-dos' }))
    fireEvent.click(panel.getByRole('button', { name: 'Stop sharing' }))
    fireEvent.click(within(panel.getByRole('alertdialog')).getByRole('button', { name: 'Stop sharing' }))
    expect(await panel.findByRole('alert')).toHaveTextContent('The ghosts dropped that one. Try again.')
    // Still shared, and a new connection is up.
    expect(jar().jars.find((j) => j.id === JAR)?.shared).toBeDefined()
    await waitFor(() => expect(sockets.length).toBe(2))
  })
})
