import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { SHELF_EMPTY_SEARCH } from '../../src/features/shelf/shelfText'
import { DATA_KEY } from '../../src/utils/persistence'

/** The Shelf view. Validates: Requirements 5.18, 7.1, 7.3, 7.4, 7.5, 7.6, 7.9, 7.10 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000

const person = (id: string, name: string, jarId: string, ago: number, over: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: NOW - 400 * DAY, jarId, isSample: false, name, phone: '',
  email: '', tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [],
  lastContactAt: NOW - ago * DAY, snoozedUntil: null, history: [], ...over,
})
const task = (id: string, title: string, jarId: string, over: Partial<TaskCandy> = {}): TaskCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', isSample: false, createdAt: NOW - DAY,
  completedAt: null, jarId, ...over,
})

function seed(candies: Candy[], deskCap = 5) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: { ...DEFAULT_SETTINGS, deskCap }, stats: DEFAULT_STATS }),
  )
}
const shelf = () => within(screen.getByRole('dialog', { name: 'The Shelf' }))
const rowNames = () =>
  shelf()
    .queryAllByTestId('shelf-row')
    .map((r) => r.querySelector('.shelf-row__name')!.textContent)
const openShelf = () => fireEvent.click(screen.getByRole('button', { name: 'Shelf' }))

const MIX: Candy[] = [
  person('p-zoe', 'Zoë Crème', 'jar-friends', 2, { tags: ['coven'], notes: 'Loves owls', email: 'zoe@crypt.io' }),
  person('p-mina', 'Mina Moonbeam', 'jar-clients', 14, { phone: '555-0142' }),
  person('p-wanda', 'Wanda Witch', 'jar-leads', 8, { tags: ['coven'] }),
  task('t-book', 'Return the haunted library book', 'jar-todos', { dueDate: NOW - 3 * DAY }),
  task('t-tea', 'Brew moon tea', 'jar-todos'),
]

describe('Shelf', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('Validates: Requirements 7.1, 7.5 (every candy from every jar; rows read name, kind, jar and stage)', () => {
    seed(MIX)
    render(<App />)
    openShelf()
    expect(rowNames().sort()).toEqual(
      ['Brew moon tea', 'Mina Moonbeam', 'Return the haunted library book', 'Wanda Witch', 'Zoë Crème'].sort(),
    )
    const mina = shelf().getAllByTestId('shelf-row').find((r) => r.textContent!.includes('Mina'))!
    for (const text of ['Mina Moonbeam', 'Person', 'Clients', 'Haunted', 'On the desk']) expect(mina).toHaveTextContent(text)
    const tea = shelf().getAllByTestId('shelf-row').find((r) => r.textContent!.includes('Brew'))!
    for (const text of ['Task', 'To-dos', 'Fresh', 'No due date']) expect(tea).toHaveTextContent(text)
    expect(shelf().getByRole('status')).toHaveTextContent('5 candies')
  })

  it('Validates: Requirement 7.3 (most overdue first by default, then by name, then next check-in)', () => {
    seed(MIX)
    render(<App />)
    openShelf()
    // r: Mina 1.4 (Haunted), the Cursed task 2, Wanda 0.8, Zoë 0.2, the fresh task 0.25.
    expect(rowNames()).toEqual(['Return the haunted library book', 'Mina Moonbeam', 'Wanda Witch', 'Brew moon tea', 'Zoë Crème'])
    fireEvent.change(shelf().getByLabelText('Sort by'), { target: { value: 'name' } })
    expect(rowNames()).toEqual(['Brew moon tea', 'Mina Moonbeam', 'Return the haunted library book', 'Wanda Witch', 'Zoë Crème'])
    fireEvent.change(shelf().getByLabelText('Sort by'), { target: { value: 'nextCheckIn' } })
    expect(rowNames()[0]).toBe('Mina Moonbeam')
  })

  it('Validates: Requirements 7.2, 7.4, 7.9 (search folds accents and combines with filters; nothing found is friendly)', () => {
    seed(MIX)
    render(<App />)
    openShelf()
    const search = shelf().getByLabelText('Search')
    expect(search).toHaveFocus()
    fireEvent.change(search, { target: { value: 'creme' } })
    expect(rowNames()).toEqual(['Zoë Crème'])
    fireEvent.change(search, { target: { value: '5550142' } })
    expect(rowNames()).toEqual(['Mina Moonbeam'])
    fireEvent.change(search, { target: { value: '' } })
    fireEvent.change(shelf().getByLabelText('Tag'), { target: { value: 'coven' } })
    expect(rowNames().sort()).toEqual(['Wanda Witch', 'Zoë Crème'])
    fireEvent.change(shelf().getByLabelText('Jar'), { target: { value: 'jar-leads' } })
    expect(rowNames()).toEqual(['Wanda Witch'])
    fireEvent.change(search, { target: { value: 'owls' } })
    expect(shelf().getByTestId('shelf-empty')).toHaveTextContent(SHELF_EMPTY_SEARCH)
    fireEvent.click(shelf().getByRole('button', { name: 'Show all' }))
    expect(rowNames()).toHaveLength(5)
    fireEvent.change(shelf().getByLabelText('Show'), { target: { value: 'task' } })
    expect(rowNames().sort()).toEqual(['Brew moon tea', 'Return the haunted library book'])
  })

  it('Validates: Requirements 5.18, 7.1 (the "+N more" chip opens the Shelf on the desk filter, hidden items included)', () => {
    // 12 due Persons with a cap of 12 crowd the 9 desktop slots: 8 show and the chip stands for 4.
    const due = Array.from({ length: 12 }, (_, i) => person(`d${i}`, `Due ${String(i).padStart(2, '0')}`, 'jar-friends', 12 + i))
    seed([...due, task('t-tea', 'Brew moon tea', 'jar-todos')], 12)
    render(<App />)
    const chip = screen.getByRole('button', { name: '+4 more on the Shelf' })
    fireEvent.click(chip)
    expect(shelf().getByRole('button', { name: 'On the desk' })).toHaveAttribute('aria-pressed', 'true')
    expect(rowNames()).toHaveLength(12)
    // The four hidden from the desk (least overdue) are listed.
    for (const i of [0, 1, 2, 3]) expect(rowNames()).toContain(`Due 0${i}`)
    expect(rowNames()).not.toContain('Brew moon tea')
    fireEvent.click(shelf().getByRole('button', { name: 'On the desk' }))
    expect(rowNames()).toHaveLength(13)
  })

  it('Validates: Requirement 7.5 (keyboard: Escape closes, Edit opens on top and Escape closes only the form)', () => {
    seed(MIX)
    render(<App />)
    openShelf()
    const edit = shelf().getByRole('button', { name: 'Edit Wanda Witch' })
    act(() => edit.focus()) // a real click focuses the button; jsdom's does not
    fireEvent.click(edit)
    const form = screen.getByTestId('add-task-modal')
    expect(form).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByTestId('add-task-modal')).toBeNull()
    expect(screen.getByRole('dialog', { name: 'The Shelf' })).toBeInTheDocument()
    expect(shelf().getByRole('button', { name: 'Edit Wanda Witch' })).toHaveFocus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'The Shelf' })).toBeNull()
  })

  it('row actions: Reached out opens the contact sheet; Complete finishes a task with undo', () => {
    seed(MIX)
    render(<App />)
    openShelf()
    fireEvent.click(shelf().getByRole('button', { name: 'Reached out to Mina Moonbeam' }))
    expect(screen.getByRole('dialog', { name: 'How did you reach out?' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(shelf().getByRole('button', { name: 'Complete Brew moon tea' }))
    expect(rowNames()).not.toContain('Brew moon tea')
    expect(screen.getByTestId('undo-toast')).toBeInTheDocument()
    act(() => void vi.advanceTimersByTime(100))
  })
})
