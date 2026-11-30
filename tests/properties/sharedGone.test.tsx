import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { GoneNotices, goneText } from '../../src/features/shared/GoneNotice'
import { LEAVE_ALL_TIMEOUT_MS, SharedSyncProvider } from '../../src/features/shared/SharedSyncProvider'
import type { ApiResult, Transport } from '../../src/features/shared/sharedApi'
import { loadShared } from '../../src/features/shared/sharedStorage'
import { JarSwitcher } from '../../src/features/jars/JarSwitcher'
import { SettingsPanel } from '../../src/features/settings/SettingsPanel'
import { TaskStoreProvider } from '../../src/features/tasks/taskStore'
import { DATA_KEY, ME_KEY, SHARED_KEY } from '../../src/utils/persistence'

/** Shared jars: delete all, removed and stopped notices. Validates: Requirements 6.3, 6.4, 6.6 */
const ROOM_A = 'A'.repeat(22)
const ROOM_B = 'B'.repeat(22)
const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }
const person: PersonCandy = {
  kind: 'person', id: 'p1', monster: 'bat', createdAt: 1000, jarId: 'jar-mine', isSample: false, name: 'Mina', phone: '', email: '',
  tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [], lastContactAt: null, snoozedUntil: null, history: [],
  addedBy: mia,
}
const entryFor = (roomId: string, memberId: string) => ({
  roomId, memberId, memberKey: 'k'.repeat(16), seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: mia.id, joinedAt: 1,
})

/** Two shared jars: "Mine" (this device owns it) and "Theirs" (this device is a member). */
function seed() {
  window.localStorage.clear()
  const jars: Jar[] = [
    ...DEFAULT_JARS.map((j) => ({ ...j })),
    { id: 'jar-mine', name: 'Mine', defaultRhythm: null, order: 4, shared: { roomId: ROOM_A, role: 'owner' } },
    { id: 'jar-theirs', name: 'Theirs', defaultRhythm: null, order: 5, shared: { roomId: ROOM_B, role: 'member' } },
  ]
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [person], jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  window.localStorage.setItem(SHARED_KEY, JSON.stringify({ version: 1, jars: { 'jar-mine': entryFor(ROOM_A, mia.id), 'jar-theirs': entryFor(ROOM_B, leo.id) } }))
  window.localStorage.setItem(ME_KEY, JSON.stringify({ name: 'Mia', color: 'grape' }))
  window.localStorage.setItem('hcj_seen_intro', 'true')
}

function transport(over: Partial<Transport> & { online?: () => boolean } = {}) {
  const t = {
    create: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    join: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    sync: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    admin: vi.fn(async (): Promise<ApiResult<{ token?: string }>> => ({ ok: true, data: {} })),
    openSocket: () => null,
    online: () => false,
    ...over,
  }
  return t as unknown as Transport & typeof t
}

describe('Delete all my data with shared jars', () => {
  beforeEach(seed)
  afterEach(() => vi.useRealTimers())

  const openAndDelete = () => {
    const view = (t: Transport) =>
      render(
        <TaskStoreProvider>
          <SharedSyncProvider transport={t}>
            <SettingsPanel onClose={() => undefined} />
          </SharedSyncProvider>
        </TaskStoreProvider>,
      )
    return view
  }
  const confirmDelete = () => {
    const dialog = within(screen.getByRole('dialog', { name: 'Settings' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Delete all my data' }))
    fireEvent.click(dialog.getByRole('button', { name: 'Delete it all' }))
    return dialog
  }

  it('Validates: Requirement 6.6 (an owner stops sharing and a member leaves, then the device is cleared)', async () => {
    const t = transport({ online: () => true })
    openAndDelete()(t)
    // The first sync of each room has gone out before the delete.
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
    const syncsBefore = vi.mocked(t.sync).mock.calls.length
    const dialog = confirmDelete()
    await dialog.findByText('Poof, all gone.')
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ roomId: ROOM_A, memberId: mia.id, do: 'stop' }))
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ roomId: ROOM_B, memberId: leo.id, do: 'leave' }))
    expect(t.admin).toHaveBeenCalledTimes(2)
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
    expect(window.localStorage.getItem(ME_KEY)).toBeNull()
    expect(loadShared()).toEqual({})
    // No later request sneaks out after the wipe (a stopped connection, a late leave).
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect(t.admin).toHaveBeenCalledTimes(2)
    expect(vi.mocked(t.sync).mock.calls.length).toBe(syncsBefore)
  })

  it('Validates: Requirement 6.6 (offline: no request, and the device is still cleared)', async () => {
    const t = transport({ online: () => false })
    openAndDelete()(t)
    const dialog = confirmDelete()
    await dialog.findByText('Poof, all gone.')
    expect(t.admin).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
  })

  it('Validates: Requirement 6.6 (a room that never answers does not block the wipe for long)', async () => {
    vi.useFakeTimers()
    const t = transport({ online: () => true, admin: vi.fn(() => new Promise<never>(() => undefined)) })
    openAndDelete()(t)
    const dialog = confirmDelete()
    expect(dialog.getByText(/Waving goodbye/)).toBeInTheDocument()
    expect(window.localStorage.getItem(SHARED_KEY)).not.toBeNull()
    await act(async () => void (await vi.advanceTimersByTimeAsync(LEAVE_ALL_TIMEOUT_MS + 10)))
    expect(dialog.getByText('Poof, all gone.')).toBeInTheDocument()
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
  })

  it('a failed request does not stop the wipe', async () => {
    const t = transport({ online: () => true, admin: vi.fn(async () => Promise.reject(new Error('boom'))) })
    openAndDelete()(t)
    const dialog = confirmDelete()
    await dialog.findByText('Poof, all gone.')
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
  })
})

describe('Removed and stopped notices', () => {
  beforeEach(seed)

  const app = (t: Transport) =>
    render(
      <TaskStoreProvider>
        <SharedSyncProvider transport={t}>
          <JarSwitcher onManage={() => undefined} />
          <GoneNotices />
        </SharedSyncProvider>
      </TaskStoreProvider>,
    )
  const jars = () => (JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { jars: Jar[] }).jars

  it('Validates: Requirement 6.3 (removed: the jar leaves the device and a notice says so)', async () => {
    // Both rooms refuse this device: it was removed from each.
    const t = transport({ online: () => true, sync: vi.fn(async () => ({ ok: false as const, reason: 'forbidden' as const })) })
    app(t)
    const dialog = await screen.findByRole('dialog', { name: 'Out of the jar' })
    expect(dialog).toHaveTextContent('removed you')
    await waitFor(() => expect(jars().some((j) => j.shared)).toBe(false))
    expect(loadShared()).toEqual({})
    expect(screen.queryByRole('button', { name: /Theirs/ })).toBeNull()
    // One notice at a time, each dismissed with OK.
    fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }))
    const second = await screen.findByRole('dialog', { name: 'Out of the jar' })
    fireEvent.click(within(second).getByRole('button', { name: 'OK' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('Validates: Requirement 6.4 (stopped: the jar leaves the device and a notice says so)', async () => {
    const t = transport({ online: () => true, sync: vi.fn(async () => ({ ok: false as const, reason: 'gone' as const })) })
    app(t)
    const dialog = await screen.findByRole('dialog', { name: 'Sharing stopped' })
    expect(dialog).toHaveTextContent('not shared any more')
    expect(dialog.textContent).toMatch(/Mine|Theirs/)
    await waitFor(() => expect(loadShared()).toEqual({}))
  })

  it('keeps the other jars and their candies when a shared jar goes', async () => {
    const t = transport({ online: () => true, sync: vi.fn(async () => ({ ok: false as const, reason: 'gone' as const })) })
    app(t)
    await screen.findByRole('dialog')
    await waitFor(() => expect(jars().map((j) => j.id)).toEqual(DEFAULT_JARS.map((j) => j.id)))
  })

  it('writes plain sentences without em dashes', () => {
    for (const why of ['removed', 'stopped'] as const) {
      const text = goneText({ jarName: 'Family chores', why })
      expect(text).toContain('Family chores')
      expect(text).not.toContain('\u2014')
    }
    expect(goneText({ jarName: '', why: 'removed' })).toMatch(/^A shared jar/)
  })
})
