import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { formatEntryDate } from '../../src/features/people/HistoryTimeline'
import type { ContactEntry, PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * History timeline panel: opened from the Person menu, newest first, add,
 * edit and delete (with an in-panel confirm), focus trap and Escape.
 *
 * Validates: Requirements 4.8, 4.9, 4.10, 13.3
 */

const NOW = 1_700_000_000_000
const DAY = 86_400_000
const OLD_CALL: ContactEntry = { id: 'h1', at: NOW - 30 * DAY, type: 'call', note: 'Old call' }
const NEW_TEXT: ContactEntry = { id: 'h2', at: NOW - 12 * DAY, type: 'text', note: 'Sent a meme' }
const NOTE: ContactEntry = { id: 'h3', at: NOW - 1 * DAY, type: 'note', note: 'Likes bats' }

function makePerson(history: ContactEntry[], lastContactAt: number | null): PersonCandy {
  return {
    kind: 'person',
    id: 'person-wanda',
    monster: 'bat',
    createdAt: NOW - 60 * DAY,
    jarId: 'jar-clients',
    isSample: false,
    name: 'Wanda Witch',
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt,
    snoozedUntil: null,
    history,
  }
}

function seed(person: PersonCandy) {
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

const candy = () => screen.getByRole('button', { name: /^Wanda Witch, Person,/ })
const panel = () => screen.queryByRole('dialog', { name: "Wanda Witch's history" })

function openHistory() {
  fireEvent.click(candy())
  fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'History' }))
}

describe('History timeline', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('lists entries newest first with type text and date', () => {
    seed(makePerson([OLD_CALL, NEW_TEXT, NOTE], NEW_TEXT.at))
    render(<App />)
    openHistory()
    const dialog = panel()!
    expect(dialog).toBeInTheDocument()
    const items = within(dialog).getAllByTestId('history-entry')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Note')
    expect(items[0]).toHaveTextContent('Likes bats')
    expect(items[1]).toHaveTextContent('Text')
    expect(items[1]).toHaveTextContent(formatEntryDate(NEW_TEXT.at))
    expect(items[2]).toHaveTextContent('Call')
    expect(items[2]).toHaveTextContent('Old call')
    expect(within(dialog).getByRole('button', { name: `Edit note, ${formatEntryDate(NEW_TEXT.at)}` })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: `Delete entry, ${formatEntryDate(NEW_TEXT.at)}` })).toBeInTheDocument()
  })

  it('offers History in the Person menu (the Task menu keeps exactly four buttons, see contextMenu.test)', () => {
    seed(makePerson([OLD_CALL], OLD_CALL.at))
    render(<App />)
    fireEvent.click(candy())
    expect(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'History' })).toBeInTheDocument()
  })

  it('shows the empty state', () => {
    seed(makePerson([], null))
    render(<App />)
    openHistory()
    expect(within(panel()!).getByText('No visits yet. Reach out to start the story.')).toBeInTheDocument()
  })

  it('adds a note at the top', () => {
    seed(makePerson([OLD_CALL, NEW_TEXT], NEW_TEXT.at))
    render(<App />)
    openHistory()
    const dialog = panel()!
    fireEvent.change(within(dialog).getByLabelText('Add a note'), { target: { value: 'Brought pumpkin pie' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    const items = within(dialog).getAllByTestId('history-entry')
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent('Note')
    expect(items[0]).toHaveTextContent('Brought pumpkin pie')
  })

  it('edits note text', () => {
    seed(makePerson([OLD_CALL, NEW_TEXT], NEW_TEXT.at))
    render(<App />)
    openHistory()
    const dialog = panel()!
    fireEvent.click(within(dialog).getByRole('button', { name: `Edit note, ${formatEntryDate(NEW_TEXT.at)}` }))
    fireEvent.change(within(dialog).getByLabelText('Edit note'), { target: { value: 'Sent two memes' } })
    const form = within(dialog).getByLabelText('Edit note').closest('form') as HTMLElement
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByText('Sent two memes')).toBeInTheDocument()
    expect(within(dialog).queryByText('Sent a meme')).toBeNull()
  })

  it('deletes after a confirm and the stage follows the recomputed last contact', () => {
    seed(makePerson([OLD_CALL, NEW_TEXT], NEW_TEXT.at))
    render(<App />)
    expect(candy()).toHaveAttribute('data-decay-stage', 'Haunted')
    openHistory()
    const dialog = panel()!
    fireEvent.click(within(dialog).getByRole('button', { name: `Delete entry, ${formatEntryDate(NEW_TEXT.at)}` }))
    // Nothing is gone until the confirm.
    expect(within(dialog).getAllByTestId('history-entry')).toHaveLength(2)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }))
    expect(within(dialog).getAllByTestId('history-entry')).toHaveLength(1)
    expect(within(dialog).getByText('Stage: Cursed')).toBeInTheDocument()
    // The candy sits behind the modal (hidden from the a11y tree), so look it up directly.
    expect(screen.getByTestId('candy-item')).toHaveAttribute('data-decay-stage', 'Cursed')
  })

  it('traps focus and Escape returns focus to the candy', () => {
    seed(makePerson([OLD_CALL], OLD_CALL.at))
    render(<App />)
    act(() => candy().focus())
    openHistory()
    const dialog = panel()!
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    const buttons = within(dialog).getAllByRole('button')
    act(() => buttons[buttons.length - 1]!.focus())
    fireEvent.keyDown(document.activeElement as Element, { key: 'Tab' })
    expect(dialog).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(panel()).toBeNull()
    expect(candy()).toHaveFocus()
  })
})
