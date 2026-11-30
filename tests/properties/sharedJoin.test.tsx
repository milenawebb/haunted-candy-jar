import fc from 'fast-check'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import { JoinHost } from '../../src/features/shared/JoinDialog'
import { SharedSyncProvider } from '../../src/features/shared/SharedSyncProvider'
import type { ApiResult, Transport } from '../../src/features/shared/sharedApi'
import { loadMe, loadShared } from '../../src/features/shared/sharedStorage'
import { inviteLink, parseInviteHash, parseInviteLink } from '../../src/features/shared/sharedTypes'
import { SharedMark } from '../../src/features/shared/SharedMark'
import { TaskStoreProvider } from '../../src/features/tasks/taskStore'
import { DATA_KEY, SHARED_KEY } from '../../src/utils/persistence'
import { JarSwitcher } from '../../src/features/jars/JarSwitcher'

/** Shared jars: the join flow. Validates: Requirements 2.1 to 2.6 */
const ROOM = 'R'.repeat(22)
const TOKEN = 'T'.repeat(22)
const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }
const answer = { memberId: leo.id, key: 'k'.repeat(16), name: 'Ghost crew', ownerId: mia.id, members: [mia, leo], online: [], seq: 0, records: [], rejected: [] }

function fakeTransport(over: Partial<Transport> = {}) {
  const t = {
    create: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    join: vi.fn(async (): Promise<ApiResult<typeof answer>> => ({ ok: true, data: answer })),
    sync: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    admin: vi.fn(async (): Promise<ApiResult<{ token?: string }>> => ({ ok: true, data: {} })),
    openSocket: () => null,
    online: () => false,
    ...over,
  }
  return t as unknown as Transport & typeof t
}
const dialog = () => within(screen.getByRole('dialog'))
function app(transport: Transport) {
  return render(
    <TaskStoreProvider>
      <SharedSyncProvider transport={transport}>
        <JarSwitcher onManage={() => undefined} />
        <JoinHost />
      </SharedSyncProvider>
    </TaskStoreProvider>,
  )
}
const open = (hash: string) => {
  window.history.replaceState(null, '', `/${hash}`)
}
const jarsSaved = () => (JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{"jars":[]}') as { jars: Jar[] }).jars

describe('invite links', () => {
  it('round trips any room and token (Requirement 2.1)', () => {
    const id = fc.stringMatching(/^[A-Za-z0-9_-]{22}$/)
    fc.assert(
      fc.property(id, id, (roomId, token) => {
        const link = inviteLink('https://haunted.example', roomId, token)
        expect(parseInviteLink(link)).toEqual({ roomId, token })
        expect(parseInviteHash(link.slice(link.indexOf('#')))).toEqual({ roomId, token })
      }),
      { numRuns: 100 },
    )
  })

  it('refuses anything that is not a well-formed invite', () => {
    for (const bad of ['', '#', '#join=', '#join=abc', `#join=${ROOM}`, `#join=${ROOM}.${TOKEN}x`, `#join=${ROOM}.short`, `#other=${ROOM}.${TOKEN}`, `#join=${ROOM}/${TOKEN}`]) {
      expect(parseInviteHash(bad)).toBeNull()
    }
  })
})

describe('JoinDialog', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    open('')
  })

  it('does nothing without an invite', () => {
    app(fakeTransport())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('Validates: Requirement 2.1 (removes the fragment from the address bar and names no secret)', async () => {
    open(`#join=${ROOM}.${TOKEN}`)
    app(fakeTransport())
    const d = await screen.findByRole('dialog', { name: 'Join a jar' })
    expect(window.location.hash).toBe('')
    expect(d.textContent).not.toContain(ROOM)
    expect(d.textContent).not.toContain(TOKEN)
  })

  it('Validates: Requirements 2.2, 2.3, 2.6 (asks once for a name and a color, joins, shows the jar with a shared icon)', async () => {
    open(`#join=${ROOM}.${TOKEN}`)
    const t = fakeTransport()
    app(t)
    await screen.findByRole('dialog', { name: 'Join a jar' })
    expect(dialog().getAllByRole('radio')).toHaveLength(8)
    // Every color has a name, so color is never the only cue.
    for (const label of ['Pumpkin', 'Grape', 'Slime', 'Moon', 'Berry', 'Mist', 'Candle', 'Ember']) {
      expect(dialog().getByRole('radio', { name: new RegExp(label) })).toBeInTheDocument()
    }
    fireEvent.click(dialog().getByRole('button', { name: 'Join jar' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent(/first name/i)
    expect(t.join).not.toHaveBeenCalled()
    fireEvent.change(dialog().getByLabelText('Your first name'), { target: { value: 'Leo' } })
    fireEvent.click(dialog().getByRole('radio', { name: /Slime/ }))
    fireEvent.click(dialog().getByRole('button', { name: 'Join jar' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(t.join).toHaveBeenCalledWith({ roomId: ROOM, token: TOKEN, member: { name: 'Leo', color: 'slime' } })
    expect(loadMe()).toEqual({ name: 'Leo', color: 'slime' })
    const saved = jarsSaved().find((j) => j.name === 'Ghost crew')
    expect(saved?.shared).toEqual({ roomId: ROOM, role: 'member' })
    expect(Object.values(loadShared())[0]).toMatchObject({ roomId: ROOM, memberId: leo.id, ownerId: mia.id })
    // Shown right away, with the shared icon and a spoken "(shared)".
    const tab = screen.getByRole('button', { name: /Ghost crew/ })
    expect(tab).toHaveAttribute('aria-pressed', 'true')
    expect(within(tab).getByTestId('shared-mark')).toBeInTheDocument()
    expect(tab).toHaveTextContent('(shared)')
  })

  it('does not ask again when the device already has an Identity', async () => {
    window.localStorage.setItem('hcj_me', JSON.stringify({ name: 'Leo', color: 'slime' }))
    open(`#join=${ROOM}.${TOKEN}`)
    const t = fakeTransport()
    app(t)
    await screen.findByRole('dialog', { name: 'Join a jar' })
    expect(screen.queryByLabelText('Your first name')).toBeNull()
    fireEvent.click(dialog().getByRole('button', { name: 'Join jar' }))
    await waitFor(() => expect(t.join).toHaveBeenCalledWith(expect.objectContaining({ member: { name: 'Leo', color: 'slime' } })))
  })

  it.each([
    ['forbidden', 'That jar link did not work.'],
    ['full', 'That jar already has all its friends.'],
    ['gone', 'That jar is not shared any more.'],
    ['offline', 'You seem to be offline. Try again soon.'],
  ] as const)('Validates: Requirement 2.4 (%s: one friendly sentence and nothing added)', async (reason, sentence) => {
    open(`#join=${ROOM}.${TOKEN}`)
    const t = fakeTransport({ join: vi.fn(async () => ({ ok: false as const, reason })) })
    app(t)
    await screen.findByRole('dialog', { name: 'Join a jar' })
    fireEvent.change(dialog().getByLabelText('Your first name'), { target: { value: 'Leo' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Join jar' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent(sentence)
    expect(loadShared()).toEqual({})
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
    // Only the sample jar is marked shared, and it has no room.
    expect(jarsSaved().filter((j) => j.shared && !j.shared.sample)).toEqual([])
    expect(loadMe()).toBeNull()
  })

  it('says so for a link that is not an invite, and offers no join', async () => {
    open('#join=nonsense')
    const t = fakeTransport()
    app(t)
    expect(await screen.findByRole('alert')).toHaveTextContent('That jar link did not work.')
    expect(dialog().queryByRole('button', { name: 'Join jar' })).toBeNull()
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(t.join).not.toHaveBeenCalled()
  })

  it('Validates: Requirement 2.5 (already a member: just shows the jar, no request)', async () => {
    const jars = [...DEFAULT_JARS.map((j) => ({ ...j })), { id: 'jar-fam', name: 'Family chores', defaultRhythm: null, order: 4, shared: { roomId: ROOM, role: 'member' as const } }]
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [], jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
    window.localStorage.setItem(
      SHARED_KEY,
      JSON.stringify({
        version: 1,
        jars: { 'jar-fam': { roomId: ROOM, memberId: leo.id, memberKey: 'k'.repeat(16), seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: mia.id, joinedAt: 1 } },
      }),
    )
    open(`#join=${ROOM}.${TOKEN}`)
    const t = fakeTransport()
    app(t)
    await waitFor(() => expect(screen.getByRole('button', { name: /Family chores/ })).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(t.join).not.toHaveBeenCalled()
    expect(Object.keys(loadShared())).toEqual(['jar-fam'])
  })

  it('Validates: a new device that opens an invite link ends with the four default jars plus the shared one, and no samples', async () => {
    open(`#join=${ROOM}.${TOKEN}`)
    const { default: App } = await import('../../src/App')
    render(<App />)
    await screen.findByRole('dialog', { name: 'Join a jar' })
    // Nothing to clear: no sample banner, no sample candies, no sample shared jar yet.
    expect(screen.queryByRole('button', { name: 'Start my own jar' })).toBeNull()
    expect(screen.queryAllByTestId('candy-item')).toHaveLength(0)
    expect(jarsSaved().map((j) => j.name)).toEqual(['Clients', 'Leads', 'Friends', 'To-dos'])
  })

  it('a normal first visit (no link) still gets the sample jars', async () => {
    const { default: App } = await import('../../src/App')
    render(<App />)
    expect(screen.getByRole('button', { name: 'Start my own jar' })).toBeInTheDocument()
    expect(jarsSaved().map((j) => j.name)).toContain('Family chores')
  })

  it('opens the join dialog alone: no intro on top of it, and the intro is not marked as seen', async () => {
    const { default: App } = await import('../../src/App')
    window.localStorage.removeItem('hcj_seen_intro')
    open(`#join=${ROOM}.${TOKEN}`)
    render(<App />)
    await screen.findByRole('dialog', { name: 'Join a jar' })
    expect(screen.queryByRole('dialog', { name: 'Welcome to the jar' })).toBeNull()
    expect(window.localStorage.getItem('hcj_seen_intro')).toBeNull()
  })

  it('shows a link opened while the app is already open', async () => {
    const t = fakeTransport()
    app(t)
    expect(screen.queryByRole('dialog')).toBeNull()
    open(`#join=${ROOM}.${TOKEN}`)
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    expect(await screen.findByRole('dialog', { name: 'Join a jar' })).toBeInTheDocument()
  })
})

describe('SharedMark', () => {
  it('is a decorative icon plus a spoken word', () => {
    const { container } = render(<SharedMark />)
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(container).toHaveTextContent('(shared)')
  })
})
