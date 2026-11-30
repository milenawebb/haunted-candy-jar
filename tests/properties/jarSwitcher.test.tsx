import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { ACTIVE_JAR_KEY, DATA_KEY } from '../../src/utils/persistence'

/** Jar switcher and jar manager. Validates: Requirements 6.3, 6.4, 6.5, 6.6, 6.7, 13.3, 13.4 */

const person: PersonCandy = {
  kind: 'person', id: 'p1', monster: 'bat', createdAt: Date.now() - 1000, jarId: 'jar-leads', isSample: false,
  name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [],
  lastContactAt: null, snoozedUntil: null, history: [],
}

function seed() {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies: [person], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
}
const storedJars = () =>
  ((JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as { jars: Jar[] }).jars ?? [])
    .slice()
    .sort((a, b) => a.order - b.order)
const switcher = () => within(screen.getByRole('group', { name: 'Show jar' }))
const manager = () => within(screen.getByRole('dialog', { name: 'Manage jars' }))

describe('JarSwitcher', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    seed()
  })

  it('Validates: Requirement 6.7 (one button per jar, the jar name as its name, exactly one pressed)', () => {
    render(<App />)
    const names = ['All jars', 'Clients', 'Leads', 'Friends', 'To-dos']
    for (const n of names) expect(switcher().getByRole('button', { name: n })).toBeInTheDocument()
    const pressed = names.filter((n) => switcher().getByRole('button', { name: n }).getAttribute('aria-pressed') === 'true')
    // With no saved choice (a new visitor), "All jars" is shown.
    expect(pressed).toEqual(['All jars'])
  })

  it('Validates: Requirement 6.7 (pressing a jar shows it and remembers it on this device)', () => {
    render(<App />)
    fireEvent.click(switcher().getByRole('button', { name: 'Friends' }))
    expect(switcher().getByRole('button', { name: 'Friends' })).toHaveAttribute('aria-pressed', 'true')
    expect(switcher().getByRole('button', { name: 'Leads' })).toHaveAttribute('aria-pressed', 'false')
    expect(window.localStorage.getItem(ACTIVE_JAR_KEY)).toBe('jar-friends')
  })
})

describe('JarManager', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    seed()
  })
  const open = () => fireEvent.click(switcher().getByRole('button', { name: 'Manage jars' }))

  it('Validates: Requirement 6.3 (add a jar, reject empty and duplicate names)', () => {
    render(<App />)
    open()
    const field = manager().getByLabelText('New jar')
    fireEvent.click(manager().getByRole('button', { name: 'Add jar' }))
    expect(manager().getByRole('alert')).toHaveTextContent('Every jar needs a name.')
    fireEvent.change(field, { target: { value: 'friends' } })
    fireEvent.click(manager().getByRole('button', { name: 'Add jar' }))
    expect(manager().getByRole('alert')).toHaveTextContent('A jar with that name already exists.')
    fireEvent.change(field, { target: { value: 'Ghost pals' } })
    fireEvent.click(manager().getByRole('button', { name: 'Add jar' }))
    expect(storedJars().map((j) => j.name)).toEqual(['Clients', 'Leads', 'Friends', 'To-dos', 'Ghost pals'])
    expect(switcher().getByRole('button', { name: 'Ghost pals' })).toBeInTheDocument()
  })

  it('Validates: Requirement 6.4 (rename and default Rhythm)', () => {
    render(<App />)
    open()
    const rows = manager().getAllByTestId('jar-manager-row')
    const leads = within(rows[1]!)
    const name = leads.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Prospects' } })
    fireEvent.blur(name)
    expect(storedJars()[1]!.name).toBe('Prospects')
    const rhythm = leads.getByLabelText('New people check in every')
    fireEvent.change(rhythm, { target: { value: '3' } })
    fireEvent.change(leads.getByLabelText('Rhythm unit for Prospects'), { target: { value: 'week' } })
    expect(storedJars()[1]!.defaultRhythm).toEqual({ n: 3, unit: 'week' })
    fireEvent.change(rhythm, { target: { value: '' } })
    expect(storedJars()[1]!.defaultRhythm).toBeNull()
    fireEvent.change(rhythm, { target: { value: '0' } })
    expect(leads.getByRole('alert')).toHaveTextContent('Pick a whole number from 1 to 365')
  })

  it('Validates: Requirement 6.6 (Up and Down reorder, and the switcher follows)', () => {
    render(<App />)
    open()
    fireEvent.click(manager().getByRole('button', { name: 'Move To-dos up' }))
    expect(storedJars().map((j) => j.name)).toEqual(['Clients', 'Leads', 'To-dos', 'Friends'])
    expect(manager().getByRole('button', { name: 'Move Clients up' })).toBeDisabled()
    const tabs = switcher().getAllByRole('button').map((b) => b.textContent)
    expect(tabs).toEqual(['All jars', 'Clients', 'Leads', 'To-dos', 'Friends', 'Manage jars'])
  })

  it('Validates: Requirement 6.6 (drag a jar onto another to reorder)', () => {
    render(<App />)
    open()
    const rows = manager().getAllByTestId('jar-manager-row')
    const data = { setData: () => {}, effectAllowed: '' }
    fireEvent.dragStart(rows[3]!, { dataTransfer: data })
    fireEvent.dragOver(rows[0]!, { dataTransfer: data })
    fireEvent.drop(rows[0]!, { dataTransfer: data })
    expect(storedJars().map((j) => j.name)).toEqual(['To-dos', 'Clients', 'Leads', 'Friends'])
  })

  it('Validates: Requirement 6.5 (an empty jar deletes; a full one needs its candies moved first)', () => {
    render(<App />)
    open()
    fireEvent.click(manager().getByRole('button', { name: 'Delete Friends' }))
    expect(storedJars().map((j) => j.name)).toEqual(['Clients', 'Leads', 'To-dos'])
    // Leads holds Mina: only "Move and delete" is offered.
    expect(manager().queryByRole('button', { name: 'Delete Leads' })).toBeNull()
    fireEvent.change(manager().getByLabelText('Move the candies of Leads to'), { target: { value: 'jar-todos' } })
    fireEvent.click(manager().getByRole('button', { name: 'Move candies and delete Leads' }))
    const data = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { candies: PersonCandy[] }
    expect(data.candies[0]!.jarId).toBe('jar-todos')
    expect(storedJars().map((j) => j.name)).toEqual(['Clients', 'To-dos'])
  })

  it('Validates: Requirement 6.5 (the last jar cannot be deleted, with a reason)', () => {
    window.localStorage.setItem(
      DATA_KEY,
      JSON.stringify({ version: 2, candies: [], jars: [DEFAULT_JARS[0]], settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
    )
    render(<App />)
    open()
    expect(manager().getByRole('button', { name: 'Delete Clients' })).toBeDisabled()
    expect(manager().getByText('Keep at least one jar.')).toBeInTheDocument()
  })
})
