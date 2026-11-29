import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { ADDED_TO_JAR_MESSAGE } from '../../src/features/undo/announce'
import { taskIdToMonster } from '../../src/utils/monsterKind'
import { DATA_KEY } from '../../src/utils/persistence'
import { storedTasks } from './storedTasks'
import { startEmpty } from './emptyJar'

/**
 * Add form: Person/Task switch and Person fields.
 * Validates: Requirements 1.2, 1.3, 1.4, 1.6, 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8, 2.11
 */

function mockMedia(mobile: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: mobile && query.includes('max-width: 767px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

function storedPersons(): PersonCandy[] {
  const raw = window.localStorage.getItem(DATA_KEY)
  if (!raw) return []
  const data = JSON.parse(raw) as { candies: Array<{ kind: string }> }
  return data.candies.filter((c) => c.kind === 'person') as unknown as PersonCandy[]
}

type User = ReturnType<typeof userEvent.setup>

async function openPersonForm(user: User) {
  await user.click(screen.getByRole('button', { name: 'Add a candy' }))
  await user.click(screen.getByRole('radio', { name: 'Person' }))
  return screen.getByRole('dialog', { name: 'Add a candy' })
}

describe('Add form kind switch', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    startEmpty()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    mockMedia(false)
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('offers a labelled Candy kind radio group that defaults to Task', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Add a candy' }))
    const group = screen.getByRole('radiogroup', { name: 'Candy kind' })
    expect(within(group).getByRole('radio', { name: 'Task' })).toBeChecked()
    expect(within(group).getByRole('radio', { name: 'Person' })).not.toBeChecked()
    expect(screen.getByLabelText('Title')).toHaveFocus()
    expect(screen.queryByLabelText('Name')).toBeNull()
  })

  it('shows the Person fields instead of the Task fields for Person, and back', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    for (const label of [
      'Name',
      'Phone (optional)',
      'Email (optional)',
      'Tags (optional)',
      'Notes (optional)',
      'Check in every',
      'Jar',
    ]) {
      expect(screen.getByLabelText(label)).toBeInTheDocument()
    }
    expect(screen.getByRole('group', { name: 'Important dates (optional)' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Choose a monster' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Title')).toBeNull()
    expect(screen.queryByLabelText('Due date (optional)')).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'Task' }))
    expect(screen.getByLabelText('Title')).toBeInTheDocument()
    expect(screen.queryByLabelText('Name')).toBeNull()
  })

  it('shows inline errors for an empty name and creates nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), '   ')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const name = screen.getByLabelText('Name')
    expect(name).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Every candy needs a name.')
    expect(name).toHaveAttribute('aria-describedby', screen.getByRole('alert').id)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(storedPersons()).toHaveLength(0)
  })

  it('shows an inline error for a bad email and a phone without digits', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), 'Casper')
    await user.type(screen.getByLabelText('Email (optional)'), 'not-an-email')
    await user.type(screen.getByLabelText('Phone (optional)'), 'call me')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByLabelText('Email (optional)')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByLabelText('Phone (optional)')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getAllByRole('alert')).toHaveLength(2)
    expect(storedPersons()).toHaveLength(0)
    // Errors follow the field once shown.
    await user.clear(screen.getByLabelText('Email (optional)'))
    await user.type(screen.getByLabelText('Email (optional)'), 'casper@example.com')
    expect(screen.getByLabelText('Email (optional)')).not.toHaveAttribute('aria-invalid')
  })

  it.each(['0', '366', '1.5', ''])('rejects the rhythm %j with an inline message', async (value) => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), 'Casper')
    const rhythm = screen.getByLabelText('Check in every')
    await user.clear(rhythm)
    if (value) await user.type(rhythm, value)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(rhythm).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Pick a whole number from 1 to 365.')
    expect(storedPersons()).toHaveLength(0)
  })

  it('creates a Person with the typed fields, the jar default rhythm and the auto monster', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), '  Wanda Witch ')
    await user.type(screen.getByLabelText('Phone (optional)'), '555 0100')
    await user.type(screen.getByLabelText('Email (optional)'), 'wanda@example.com')
    await user.type(screen.getByLabelText('Tags (optional)'), 'Coven, coven , Cauldron,  ')
    await user.type(screen.getByLabelText('Notes (optional)'), 'Likes tea')
    await user.selectOptions(screen.getByLabelText('Jar'), 'Friends')
    // Friends default: every 60 days (prefilled, not typed).
    expect(screen.getByLabelText('Check in every')).toHaveValue(60)
    expect(screen.getByLabelText('Rhythm unit')).toHaveValue('day')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.queryByRole('dialog')).toBeNull()

    const persons = storedPersons()
    expect(persons).toHaveLength(1)
    const p = persons[0]!
    expect(p).toMatchObject({
      kind: 'person',
      name: 'Wanda Witch',
      phone: '555 0100',
      email: 'wanda@example.com',
      tags: ['coven', 'cauldron'],
      notes: 'Likes tea',
      jarId: 'jar-friends',
      rhythm: { n: 60, unit: 'day' },
      lastContactAt: null,
      history: [],
    })
    expect(p.monster).toBe(taskIdToMonster(p.id))
    expect(storedTasks()).toHaveLength(0)
  })

  it('keeps a typed rhythm when the jar changes, and prefills while untouched', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    expect(screen.getByLabelText('Jar')).toHaveValue('jar-clients')
    expect(screen.getByLabelText('Check in every')).toHaveValue(30)
    await user.selectOptions(screen.getByLabelText('Jar'), 'Leads')
    expect(screen.getByLabelText('Check in every')).toHaveValue(14)
    await user.clear(screen.getByLabelText('Check in every'))
    await user.type(screen.getByLabelText('Check in every'), '3')
    await user.selectOptions(screen.getByLabelText('Rhythm unit'), 'weeks')
    await user.selectOptions(screen.getByLabelText('Jar'), 'Friends')
    expect(screen.getByLabelText('Check in every')).toHaveValue(3)
    expect(screen.getByLabelText('Rhythm unit')).toHaveValue('week')
  })

  it('uses the chosen monster and saves important dates, with add and remove', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), 'Boris')
    await user.click(screen.getByRole('button', { name: 'Bat' }))

    await user.click(screen.getByRole('button', { name: 'Add a date' }))
    await user.click(screen.getByRole('button', { name: 'Add a date' }))
    expect(screen.getAllByRole('group', { name: /^Important date \d$/ })).toHaveLength(2)
    // An incomplete date (no day) is rejected inline.
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Check each date')
    await user.click(screen.getByRole('button', { name: 'Remove important date 2' }))
    expect(screen.getAllByRole('group', { name: /^Important date \d$/ })).toHaveLength(1)

    await user.selectOptions(screen.getByLabelText('Date 1 month'), 'February')
    await user.type(screen.getByLabelText('Date 1 day'), '29')
    await user.selectOptions(screen.getByLabelText('Date 1 kind'), 'Custom')
    await user.type(screen.getByLabelText('Date 1 label'), 'Moving day')
    await user.click(screen.getByRole('button', { name: 'Add' }))

    const p = storedPersons()[0]!
    expect(p.monster).toBe('bat')
    expect(p.importantDates).toHaveLength(1)
    expect(p.importantDates[0]).toMatchObject({ kind: 'custom', label: 'Moving day', month: 2, day: 29 })
  })

  it('draws the new Person in the jar as a labelled candy, and its menu is safe', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getByTestId('empty-state')).toBeInTheDocument()
    await openPersonForm(user)
    await user.type(screen.getByLabelText('Name'), 'Mina')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const candy = await screen.findByRole('button', { name: 'Mina, Person, Fresh' }, { timeout: 3000 })
    expect(screen.queryByTestId('empty-state')).toBeNull()
    // The lid announcement for a new candy also works for a Person.
    expect(screen.getByText(ADDED_TO_JAR_MESSAGE)).toBeInTheDocument()

    // Holding does nothing yet, selecting opens a small menu (Edit and Delete).
    await user.click(candy)
    const menu = screen.getByTestId('context-menu')
    expect(within(menu).getByText('Mina')).toBeInTheDocument()
    expect(within(menu).queryByRole('button', { name: 'Complete' })).toBeNull()
    expect(within(menu).getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    await user.click(within(menu).getByRole('button', { name: 'Delete' }))
    expect(storedPersons()).toHaveLength(0)
  })

  it('renders the Person form inside the BottomSheet on mobile', async () => {
    mockMedia(true)
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Add a candy' }))
    await user.click(screen.getByRole('radio', { name: 'Person' }))
    const sheet = screen.getByTestId('bottom-sheet')
    expect(within(sheet).getByLabelText('Name')).toBeInTheDocument()
  })
})
