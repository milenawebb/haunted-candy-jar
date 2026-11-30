import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { QrCode } from '../../src/features/shared/QrCode'
import { qrMatrix, qrPath } from '../../src/features/shared/qr'
import { SharedJarPanel } from '../../src/features/shared/SharedJarPanel'
import { SharedSyncProvider } from '../../src/features/shared/SharedSyncProvider'
import type { ApiResult, Transport } from '../../src/features/shared/sharedApi'
import { loadMe, loadShared } from '../../src/features/shared/sharedStorage'
import { TaskStoreProvider } from '../../src/features/tasks/taskStore'
import { DATA_KEY, SHARED_KEY } from '../../src/utils/persistence'

/** Shared jars: the share panel and the QR code. Validates: Requirements 1.1 to 1.4, 1.6, 1.7, 6.1, 6.2, 6.5, 6.7 */
const ROOM = 'R'.repeat(22)
const TOKEN = 'T'.repeat(22)
const NEW_TOKEN = 'N'.repeat(22)
const JAR = 'jar-todos'

const person: PersonCandy = {
  kind: 'person', id: 'p1', monster: 'bat', createdAt: 1000, jarId: JAR, isSample: false,
  name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [],
  lastContactAt: null, snoozedUntil: null, history: [],
}
const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }

function seedData(jars: Jar[] = DEFAULT_JARS.map((j) => ({ ...j }))) {
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [person], jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
}
/** A jar that is already shared, seen as owner or as member. */
function seedShared(role: 'owner' | 'member') {
  const jars = DEFAULT_JARS.map((j) => (j.id === JAR ? { ...j, shared: { roomId: ROOM, role } } : { ...j }))
  seedData(jars as Jar[])
  const memberId = role === 'owner' ? mia.id : leo.id
  window.localStorage.setItem(
    SHARED_KEY,
    JSON.stringify({
      version: 1,
      jars: {
        [JAR]: {
          roomId: ROOM, memberId, memberKey: 'k'.repeat(16), ...(role === 'owner' ? { linkToken: TOKEN } : {}),
          seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: mia.id, joinedAt: 1,
        },
      },
    }),
  )
}

function fakeTransport(over: Partial<Transport> = {}) {
  const t = {
    create: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    join: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    sync: vi.fn(async (): Promise<ApiResult<never>> => ({ ok: false, reason: 'error' })),
    admin: vi.fn(async (): Promise<ApiResult<{ token?: string }>> => ({ ok: true, data: {} })),
    openSocket: () => null,
    // Offline, so the engine of a seeded shared jar makes no request of its own.
    online: () => false,
    ...over,
  }
  return t as unknown as Transport & typeof t
}

function open(transport: Transport, onClose = () => undefined) {
  return render(
    <TaskStoreProvider>
      <SharedSyncProvider transport={transport}>
        <SharedJarPanel jarId={JAR} onClose={onClose} />
      </SharedSyncProvider>
    </TaskStoreProvider>,
  )
}
const dialog = () => within(screen.getByRole('dialog'))
const createdAnswer = {
  roomId: ROOM, token: TOKEN, memberId: mia.id, key: 'k'.repeat(16), name: 'To-dos', ownerId: mia.id,
  members: [mia], online: [], seq: 0, records: [], rejected: [],
}

describe('SharedJarPanel: sharing a personal jar', () => {
  beforeEach(() => {
    window.localStorage.clear()
    seedData()
  })

  it('asks for a first name and a color when the device has no Identity, and refuses an empty name', async () => {
    const t = fakeTransport()
    open(t)
    expect(dialog().getByRole('heading', { name: 'Share To-dos' })).toBeInTheDocument()
    expect(dialog().getByLabelText('Your first name')).toBeInTheDocument()
    expect(dialog().getAllByRole('radio')).toHaveLength(8)
    fireEvent.click(dialog().getByRole('button', { name: 'Share this jar' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent(/first name/i)
    expect(t.create).not.toHaveBeenCalled()
  })

  it('creates the room, saves the Identity and the credentials, and shows the link, QR code and Copy', async () => {
    const t = fakeTransport({ create: vi.fn(async () => ({ ok: true as const, data: createdAnswer })) })
    const writeText = vi.fn(async () => undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    open(t)
    fireEvent.change(dialog().getByLabelText('Your first name'), { target: { value: 'Mia' } })
    fireEvent.click(dialog().getByRole('radio', { name: /Grape/ }))
    fireEvent.click(dialog().getByRole('button', { name: 'Share this jar' }))
    const link = (await dialog().findByLabelText('Invite link')) as HTMLInputElement
    expect(link.value).toBe(`${window.location.origin}/#join=${ROOM}.${TOKEN}`)
    expect(t.create).toHaveBeenCalledWith({ name: 'To-dos', member: { name: 'Mia', color: 'grape' }, ops: [] })
    expect(dialog().getByRole('img', { name: 'QR code for the invite link' })).toBeInTheDocument()
    expect(loadMe()).toEqual({ name: 'Mia', color: 'grape' })
    const entry = loadShared()[JAR]!
    expect(entry).toMatchObject({ roomId: ROOM, memberId: mia.id, linkToken: TOKEN })
    const saved = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { jars: Jar[] }
    expect(saved.jars.find((j) => j.id === JAR)?.shared).toMatchObject({ roomId: ROOM, role: 'owner' })
    fireEvent.click(dialog().getByRole('button', { name: 'Copy' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(link.value))
    expect(await dialog().findByText('Link copied.')).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'Make a new link' })).toBeInTheDocument()
  })

  it('Validates: Requirement 1.6 (a failed upload leaves the jar personal and says so in one sentence)', async () => {
    const t = fakeTransport({ create: vi.fn(async () => ({ ok: false as const, reason: 'offline' as const })) })
    open(t)
    fireEvent.change(dialog().getByLabelText('Your first name'), { target: { value: 'Mia' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Share this jar' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent('You seem to be offline. Try again soon.')
    expect(loadShared()).toEqual({})
    const saved = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{"jars":[]}') as { jars: Jar[] }
    expect(saved.jars.find((j) => j.id === JAR)?.shared).toBeUndefined()
    // It can be tried again.
    expect(dialog().getByRole('button', { name: 'Share this jar' })).toBeEnabled()
  })

  it('Validates: Requirement 6.1 (who is online is written as text, not only shown by color)', async () => {
    const t = fakeTransport({ create: vi.fn(async () => ({ ok: true as const, data: { ...createdAnswer, members: [mia, leo], online: [mia.id] } })) })
    open(t)
    fireEvent.change(dialog().getByLabelText('Your first name'), { target: { value: 'Mia' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Share this jar' }))
    const items = await dialog().findAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Mia')
    expect(items[0]).toHaveTextContent('online')
    expect(items[1]).toHaveTextContent('Leo')
    expect(items[1]).not.toHaveTextContent('online')
  })

  it('skips the Identity fields when the device already has one', () => {
    window.localStorage.setItem('hcj_me', JSON.stringify({ name: 'Mia', color: 'grape' }))
    open(fakeTransport())
    expect(screen.queryByLabelText('Your first name')).toBeNull()
    expect(dialog().getByText(/You will be/)).toHaveTextContent('Mia')
  })
})

describe('SharedJarPanel: a shared jar', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  it('Validates: Requirements 1.4, 6.2 (the owner sees every control, and a new link replaces the old one)', async () => {
    seedShared('owner')
    const t = fakeTransport({ admin: vi.fn(async () => ({ ok: true as const, data: { token: NEW_TOKEN } })) })
    open(t)
    for (const name of ['Copy', 'Make a new link', 'Rename', 'Stop sharing', 'Remove Leo']) {
      expect(dialog().getByRole('button', { name })).toBeInTheDocument()
    }
    expect(dialog().queryByRole('button', { name: 'Leave this jar' })).toBeNull()
    expect(dialog().queryByRole('button', { name: 'Remove Mia' })).toBeNull()
    fireEvent.click(dialog().getByRole('button', { name: 'Make a new link' }))
    await waitFor(() => expect((dialog().getByLabelText('Invite link') as HTMLInputElement).value).toContain(NEW_TOKEN))
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'rotate', roomId: ROOM, memberId: mia.id }))
    expect(loadShared()[JAR]?.linkToken).toBe(NEW_TOKEN)
  })

  it('Validates: Requirement 6.7 (a member sees no owner controls and no link, only Leave)', () => {
    seedShared('member')
    open(fakeTransport())
    for (const name of ['Copy', 'Make a new link', 'Rename', 'Stop sharing', 'Remove Mia', 'Remove Leo']) {
      expect(dialog().queryByRole('button', { name })).toBeNull()
    }
    expect(dialog().queryByLabelText('Invite link')).toBeNull()
    expect(dialog().getByRole('button', { name: 'Leave this jar' })).toBeInTheDocument()
  })

  it('Validates: Requirement 6.1 (members are listed with name, color name, and initial)', () => {
    seedShared('owner')
    open(fakeTransport())
    const list = dialog().getByRole('list')
    expect(within(list).getAllByRole('listitem')).toHaveLength(2)
    expect(list).toHaveTextContent('Mia')
    expect(list).toHaveTextContent('(Grape)')
    expect(list).toHaveTextContent('you')
    expect(list).toHaveTextContent('owner')
    expect(list).toHaveTextContent('Leo')
    expect(list).toHaveTextContent('(Slime)')
    expect(within(list).getAllByTestId('bubble').map((b) => b.textContent)).toEqual(['M', 'L'])
  })

  it('asks before removing a member, then removes them', async () => {
    seedShared('owner')
    const t = fakeTransport()
    open(t)
    fireEvent.click(dialog().getByRole('button', { name: 'Remove Leo' }))
    expect(t.admin).not.toHaveBeenCalled()
    expect(dialog().getByRole('alertdialog')).toHaveTextContent('Remove Leo?')
    fireEvent.click(within(dialog().getByRole('alertdialog')).getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'remove', target: leo.id })))
    await waitFor(() => expect(dialog().queryByRole('button', { name: 'Remove Leo' })).toBeNull())
  })

  it('renames for everyone', async () => {
    seedShared('owner')
    const t = fakeTransport()
    open(t)
    fireEvent.change(dialog().getByLabelText('Jar name'), { target: { value: 'Family chores' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'rename', name: 'Family chores' })))
    expect(await dialog().findByText('Renamed.')).toBeInTheDocument()
  })

  it('Validates: Requirement 6.4 (stopping sharing asks first, then turns the jar personal and keeps the candies)', async () => {
    seedShared('owner')
    const t = fakeTransport()
    const onClose = vi.fn()
    open(t, onClose)
    fireEvent.click(dialog().getByRole('button', { name: 'Stop sharing' }))
    expect(t.admin).not.toHaveBeenCalled()
    fireEvent.click(within(dialog().getByRole('alertdialog')).getByRole('button', { name: 'Stop sharing' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'stop' }))
    expect(loadShared()).toEqual({})
    const saved = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { jars: Jar[]; candies: unknown[] }
    expect(saved.jars.find((j) => j.id === JAR)?.shared).toBeUndefined()
    expect(saved.candies).toHaveLength(1)
  })

  it('Validates: Requirement 6.5 (a member who leaves drops the jar from the device)', async () => {
    seedShared('member')
    const t = fakeTransport()
    const onClose = vi.fn()
    open(t, onClose)
    fireEvent.click(dialog().getByRole('button', { name: 'Leave this jar' }))
    fireEvent.click(within(dialog().getByRole('alertdialog')).getByRole('button', { name: 'Leave' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(t.admin).toHaveBeenCalledWith(expect.objectContaining({ do: 'leave', memberId: leo.id }))
    expect(loadShared()).toEqual({})
  })

  it('keeps the owner in the jar when stopping fails', async () => {
    seedShared('owner')
    const t = fakeTransport({ admin: vi.fn(async () => ({ ok: false as const, reason: 'error' as const })) })
    const onClose = vi.fn()
    open(t, onClose)
    fireEvent.click(dialog().getByRole('button', { name: 'Stop sharing' }))
    fireEvent.click(within(dialog().getByRole('alertdialog')).getByRole('button', { name: 'Stop sharing' }))
    expect(await dialog().findByRole('alert')).toHaveTextContent('The ghosts dropped that one. Try again.')
    expect(onClose).not.toHaveBeenCalled()
    expect(loadShared()[JAR]).toBeDefined()
  })
})

describe('entry points', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    seedData()
  })

  it('Validates: Requirement 1.1 (Jar options in the switcher and Share this jar in Manage jars)', async () => {
    const { default: App } = await import('../../src/App')
    render(<App />)
    const group = () => within(screen.getByRole('group', { name: 'Show jar' }))
    // No jar is shown on "All jars", so there is nothing to configure.
    expect(group().queryByRole('button', { name: 'Jar options' })).toBeNull()
    fireEvent.click(group().getByRole('button', { name: 'Friends' }))
    fireEvent.click(group().getByRole('button', { name: 'Jar options' }))
    expect(screen.getByRole('dialog', { name: 'Share Friends' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
    fireEvent.click(group().getByRole('button', { name: 'Manage jars' }))
    fireEvent.click(screen.getByRole('button', { name: 'Share Clients' }))
    expect(screen.getByRole('dialog', { name: 'Share Clients' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Manage jars' })).toBeNull()
  })
})

describe('QR code', () => {
  it('Validates: Requirement 1.7 (drawn as SVG with an accessible name, from the link alone)', () => {
    const link = `https://example.com/#join=${ROOM}.${TOKEN}`
    const m = qrMatrix(link)
    expect(m.length).toBeGreaterThanOrEqual(21)
    expect(m.every((row) => row.length === m.length)).toBe(true)
    // The three finder squares are always there.
    expect(m[0]![0]).toBe(true)
    expect(m[0]![m.length - 1]).toBe(true)
    expect(m[m.length - 1]![0]).toBe(true)
    expect(qrPath(m).startsWith('M')).toBe(true)
    const { container } = render(<QrCode text={link} />)
    const svg = container.querySelector('svg')!
    expect(svg).toHaveAttribute('role', 'img')
    expect(svg).toHaveAttribute('aria-label', 'QR code for the invite link')
    expect(container.querySelector('image')).toBeNull()
  })

  it('is the same for the same text, and differs for another', () => {
    expect(qrMatrix('abc')).toEqual(qrMatrix('abc'))
    expect(qrMatrix('abc')).not.toEqual(qrMatrix('abd'))
  })
})
