import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'
import { storedTasks } from './storedTasks'

/**
 * Edit form for Persons (and the Jar select for Tasks).
 * Validates: Requirements 1.5, 2.10, 2.11, 6.11
 */

const LAST = Date.now() - 60_000

function makePerson(overrides: Partial<PersonCandy> = {}): PersonCandy {
  return {
    kind: 'person',
    id: 'person-wanda',
    monster: 'bat',
    createdAt: LAST - 1000,
    jarId: 'jar-clients',
    isSample: false,
    name: 'Wanda Witch',
    phone: '555 0100',
    email: 'wanda@example.com',
    tags: ['coven', 'cauldron'],
    notes: 'Likes tea',
    rhythm: { n: 3, unit: 'week' },
    importantDates: [{ id: 'd1', kind: 'birthday', month: 10, day: 31 }],
    lastContactAt: LAST,
    snoozedUntil: null,
    history: [{ id: 'h1', at: LAST, type: 'call', note: 'Chatted' }],
    ...overrides,
  }
}

function seedPerson(person: PersonCandy) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({
      version: 2,
      candies: [person],
      jars: DEFAULT_JARS,
      settings: DEFAULT_SETTINGS,
      stats: DEFAULT_STATS,
    }),
  )
}

function storedPerson(): PersonCandy {
  const data = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as { candies: Array<{ kind: string }> }
  return data.candies.find((c) => c.kind === 'person') as unknown as PersonCandy
}

function mockMedia() {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

type User = ReturnType<typeof userEvent.setup>

async function openEditForm(user: User) {
  await user.click(await screen.findByRole('button', { name: /^Wanda Witch, Person,/ }, { timeout: 3000 }))
  await user.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
  return screen.getByRole('dialog', { name: 'Edit candy' })
}

describe('Person edit form', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    mockMedia()
    seedPerson(makePerson())
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('opens from the Person menu with every field pre-filled and no kind control', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openEditForm(user)
    expect(screen.queryByTestId('context-menu')).toBeNull()
    expect(screen.queryByRole('radiogroup', { name: 'Candy kind' })).toBeNull()
    expect(screen.queryByLabelText('Title')).toBeNull()
    expect(screen.getByLabelText('Name')).toHaveValue('Wanda Witch')
    expect(screen.getByLabelText('Phone (optional)')).toHaveValue('555 0100')
    expect(screen.getByLabelText('Email (optional)')).toHaveValue('wanda@example.com')
    expect(screen.getByLabelText('Tags (optional)')).toHaveValue('coven, cauldron')
    expect(screen.getByLabelText('Notes (optional)')).toHaveValue('Likes tea')
    expect(screen.getByLabelText('Check in every')).toHaveValue(3)
    expect(screen.getByLabelText('Rhythm unit')).toHaveValue('week')
    expect(screen.getByLabelText('Jar')).toHaveValue('jar-clients')
    expect(screen.getByLabelText('Date 1 kind')).toHaveValue('birthday')
    expect(screen.getByLabelText('Date 1 month')).toHaveValue('10')
    expect(screen.getByLabelText('Date 1 day')).toHaveValue(31)
    expect(screen.getByRole('button', { name: 'Bat' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Save' })).toBeInTheDocument()
  })

  it('saves changes and keeps lastContactAt, history and jar', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openEditForm(user)
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.type(name, '  Wanda W ')
    const rhythm = screen.getByLabelText('Check in every')
    await user.clear(rhythm)
    await user.type(rhythm, '2')
    await user.selectOptions(screen.getByLabelText('Rhythm unit'), 'months')
    await user.click(screen.getByRole('button', { name: 'Mummy' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(storedPerson()).toMatchObject({
      id: 'person-wanda',
      name: 'Wanda W',
      monster: 'mummy',
      rhythm: { n: 2, unit: 'month' },
      jarId: 'jar-clients',
      lastContactAt: LAST,
      history: [{ id: 'h1', at: LAST, type: 'call', note: 'Chatted' }],
    })
  })

  it('moves the Person to another jar without touching its Rhythm', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openEditForm(user)
    await user.selectOptions(screen.getByLabelText('Jar'), 'Friends')
    // Friends default is 60 days, but the Person keeps its own Rhythm.
    expect(screen.getByLabelText('Check in every')).toHaveValue(3)
    expect(screen.getByLabelText('Rhythm unit')).toHaveValue('week')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(storedPerson()).toMatchObject({
      jarId: 'jar-friends',
      rhythm: { n: 3, unit: 'week' },
      lastContactAt: LAST,
      history: [{ id: 'h1' }],
    })
  })

  it('shows inline errors for invalid input and applies nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openEditForm(user)
    const name = screen.getByLabelText('Name')
    await user.clear(name)
    await user.clear(screen.getByLabelText('Email (optional)'))
    await user.type(screen.getByLabelText('Email (optional)'), 'nope')
    await user.selectOptions(screen.getByLabelText('Jar'), 'Friends')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Email (optional)')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(storedPerson()).toEqual(makePerson())
  })

  it('leaves the Person unchanged on Cancel and on Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openEditForm(user)
    await user.type(screen.getByLabelText('Name'), ' changed')
    await user.selectOptions(screen.getByLabelText('Jar'), 'Leads')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(storedPerson()).toEqual(makePerson())

    await openEditForm(user)
    await user.type(screen.getByLabelText('Name'), ' again')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(storedPerson()).toEqual(makePerson())
  })
})

describe('Task edit form jar select', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    mockMedia()
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('moves a Task to another jar and keeps its other fields', async () => {
    const user = userEvent.setup()
    window.localStorage.setItem(
      DATA_KEY,
      JSON.stringify({
        version: 2,
        candies: [
          {
            kind: 'task',
            id: 'task-1',
            title: 'Water the ferns',
            dueDate: null,
            monster: 'mummy',
            isSample: false,
            createdAt: LAST,
            completedAt: null,
            jarId: 'jar-todos',
          },
        ],
        jars: DEFAULT_JARS,
        settings: DEFAULT_SETTINGS,
        stats: DEFAULT_STATS,
      }),
    )
    render(<App />)
    await user.click(await screen.findByRole('button', { name: /^Water the ferns,/ }, { timeout: 3000 }))
    await user.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Jar')).toHaveValue('jar-todos')
    await user.selectOptions(screen.getByLabelText('Jar'), 'Leads')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const data = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as {
      candies: Array<{ id: string; jarId: string }>
    }
    expect(data.candies[0]).toMatchObject({ id: 'task-1', jarId: 'jar-leads', title: 'Water the ferns', monster: 'mummy' })
    expect(storedTasks()[0]).toMatchObject({ id: 'task-1', title: 'Water the ferns' })
  })
})
