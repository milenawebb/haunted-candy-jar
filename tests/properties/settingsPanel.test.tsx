import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { migrateV1 } from '../../src/utils/migrate'
import { saveSeenIntro } from '../../src/utils/persistence'
import { serializeTaskList } from '../../src/utils/exportImport'
import type { Task } from '../../src/features/tasks/taskTypes'
import type { DataV2 } from '../../src/features/jars/jarTypes'

const download = vi.hoisted(() => vi.fn())
vi.mock('../../src/utils/exportImport', async (orig) => ({
  ...(await orig<typeof import('../../src/utils/exportImport')>()),
  downloadJson: download,
}))

const task = (id: string, title: string): Task => ({
  id,
  title,
  dueDate: null,
  monster: 'bat',
  isSample: false,
  createdAt: Date.now() - 1000,
  completedAt: null,
})

const person = {
  kind: 'person' as const,
  id: 'p1',
  monster: 'mummy' as const,
  createdAt: Date.now() - 1000,
  jarId: 'jar-friends',
  isSample: false,
  name: 'Mina',
  phone: '',
  email: '',
  tags: [],
  notes: '',
  rhythm: { n: 2, unit: 'week' as const },
  importantDates: [],
  lastContactAt: null,
  snoozedUntil: null,
  history: [],
}

const file = (text: string) => new File([text], 'backup.json', { type: 'application/json' })
const dialog = () => screen.getByRole('dialog', { name: 'Settings' })
const candyNames = () =>
  screen.queryAllByTestId('jar-pile-candy').map((g) => g.querySelector('[aria-label]')?.getAttribute('aria-label') ?? '')

async function openPanel(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Settings' }))
}
async function upload(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.upload(screen.getByLabelText('Backup file'), file(text))
}

describe('settings panel backups', () => {
  beforeEach(() => {
    window.localStorage.clear()
    saveSeenIntro()
    download.mockClear()
  })
  afterEach(cleanup)

  it('the settings button opens the panel and Escape returns focus to it', async () => {
    const user = userEvent.setup()
    render(<App />)
    const button = screen.getByRole('button', { name: 'Settings' })
    await user.click(button)
    expect(dialog()).toBeInTheDocument()
    expect(screen.getByText('This file has your people in it. Keep it somewhere safe.')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Settings' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  it('Save a backup downloads the full v2 data with persons and tasks', async () => {
    const data: DataV2 = { ...migrateV1([task('t1', 'Boo')]), }
    data.candies.push(person)
    window.localStorage.setItem('hcj_data', JSON.stringify(data))
    const user = userEvent.setup()
    render(<App />)
    await openPanel(user)
    await user.click(screen.getByRole('button', { name: 'Save a backup' }))
    expect(download).toHaveBeenCalledTimes(1)
    const [name, payload] = download.mock.calls[0] as [string, string]
    expect(name).toMatch(/^haunted-candy-jar-\d{4}-\d{2}-\d{2}\.json$/)
    const parsed = JSON.parse(payload) as DataV2
    expect(parsed.version).toBe(2)
    expect(parsed.candies.map((c) => c.kind).sort()).toEqual(['person', 'task'])
    expect(parsed.jars.length).toBeGreaterThan(0)
  })

  it('an invalid file shows the error and changes nothing', async () => {
    window.localStorage.setItem('hcj_data', JSON.stringify(migrateV1([task('t1', 'Keep me')])))
    const user = userEvent.setup()
    render(<App />)
    await openPanel(user)
    await upload(user, '{"nope":true}')
    expect(await screen.findByRole('alert')).toHaveTextContent('That file is not a candy jar backup.')
    expect(screen.queryByText('Replace everything in your jar with this backup?')).not.toBeInTheDocument()
    expect(JSON.parse(window.localStorage.getItem('hcj_data')!).candies).toHaveLength(1)
    expect(candyNames().join('|')).toContain('Keep me')
  })

  it('cancel keeps the current data', async () => {
    window.localStorage.setItem('hcj_data', JSON.stringify(migrateV1([task('t1', 'Keep me')])))
    const user = userEvent.setup()
    render(<App />)
    await openPanel(user)
    await upload(user, serializeTaskList([task('n1', 'New one')]))
    expect(await screen.findByText('Replace everything in your jar with this backup?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(candyNames().join('|')).toContain('Keep me')
    expect(candyNames().join('|')).not.toContain('New one')
  })

  it.each([
    ['v1 array', () => serializeTaskList([task('n1', 'Old file')]), 0],
    ['v2 object', () => JSON.stringify({ ...migrateV1([task('n1', 'New file')]), candies: [...migrateV1([task('n1', 'New file')]).candies, person] }), 1],
  ])('a valid %s replaces the data after confirm, silently', async (_n, make, persons) => {
    window.localStorage.setItem('hcj_data', JSON.stringify(migrateV1([task('t1', 'Keep me')])))
    window.localStorage.setItem('hcj_sound', 'true')
    const user = userEvent.setup()
    render(<App />)
    await openPanel(user)
    await upload(user, make())
    await user.click(await screen.findByRole('button', { name: 'Replace' }))
    expect(within(dialog()).getByRole('status')).toHaveTextContent('Backup loaded')
    await user.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(candyNames().join('|')).not.toContain('Keep me'))
    expect(candyNames().join('|')).toMatch(/Old file|New file/)
    expect(screen.getByTestId('lid-animation')).toHaveAttribute('data-lid-open', 'false')
    expect(document.querySelector('.jar-pile__glow')).toBeNull()
    const stored = JSON.parse(window.localStorage.getItem('hcj_data')!) as DataV2
    expect(stored.candies.filter((c) => c.kind === 'person')).toHaveLength(persons)
    expect(window.localStorage.getItem('hcj_sound')).toBe('true')
  })
})
