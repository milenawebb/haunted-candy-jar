import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { ContactSparkle } from '../../src/features/candy/ContactSparkle'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { UNDO_DURATION_MS } from '../../src/features/undo/UndoToast'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * Reached out flows: hold or menu opens the ContactSheet, confirming logs a
 * contact, Escape logs nothing, undo restores the Person.
 *
 * Validates: Requirements 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 13.4, 13.5
 */

const NOW = 1_700_000_000_000
const DAY = 86_400_000
const LAST = NOW - 12 * DAY // 1.2 of a 10 day Rhythm: Haunted
const HISTORY = [{ id: 'h1', at: LAST, type: 'call' as const, note: 'Chatted' }]

function makePerson(): PersonCandy {
  return {
    kind: 'person',
    id: 'person-wanda',
    monster: 'bat',
    createdAt: NOW - 40 * DAY,
    jarId: 'jar-clients',
    isSample: false,
    name: 'Wanda Witch',
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt: LAST,
    snoozedUntil: null,
    history: HISTORY,
  }
}

function seed() {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({
      version: 2,
      candies: [makePerson()],
      jars: DEFAULT_JARS,
      settings: DEFAULT_SETTINGS,
      stats: DEFAULT_STATS,
    }),
  )
}

function stored() {
  const data = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as {
    candies: Array<{ kind: string }>
    settings: { lastContactType: string }
  }
  return {
    person: data.candies.find((c) => c.kind === 'person') as unknown as PersonCandy,
    settings: data.settings,
  }
}

function advance(ms: number) {
  for (let t = 0; t < ms; t += 100) {
    act(() => {
      vi.advanceTimersByTime(Math.min(100, ms - t))
    })
  }
}

// By id: a due Person sits on the desk, and after Reached out it waits out of
// sight (no accessible name yet) for the lid to open before it drops back in.
const candy = () => {
  const el = document.querySelector<SVGGElement>('[data-testid="candy-item"][data-task-id="person-wanda"]')
  if (!el) throw new Error('Wanda candy not found')
  return el
}

function hold(el: Element) {
  fireEvent.pointerDown(el, { button: 0, pointerId: 1 })
  advance(800)
  fireEvent.pointerUp(el, { pointerId: 1 })
  fireEvent.click(el)
}

const sheet = () => screen.queryByRole('dialog', { name: 'How did you reach out?' })

describe('Reached out flows', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    seed()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('an 800 ms hold opens the sheet and neither completes nor cheers', () => {
    render(<App />)
    expect(candy()).toHaveAttribute('data-decay-stage', 'Haunted')
    hold(candy())
    expect(sheet()).toBeInTheDocument()
    expect(screen.queryByTestId('ghost-cheer')).toBeNull()
    expect(screen.queryByTestId('undo-toast')).toBeNull()
    expect(candy()).not.toHaveAttribute('data-completing')
    expect(stored().person.history).toEqual(HISTORY)
  })

  it('logs the chosen type and note, freshens the candy, keeps it, and offers undo', () => {
    render(<App />)
    hold(candy())
    const dialog = sheet()!
    expect(within(dialog).getByRole('radio', { name: 'Other' })).toBeChecked() // default
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Text' }))
    fireEvent.change(within(dialog).getByLabelText('Note (optional)'), { target: { value: 'Sent a bat meme' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reached out' }))

    expect(sheet()).toBeNull()
    expect(candy()).toHaveAttribute('data-decay-stage', 'Fresh')
    expect(candy()).toHaveAttribute('aria-label', 'Wanda Witch, Person, Fresh')
    expect(screen.getByTestId('contact-sparkle')).toBeInTheDocument()
    expect(screen.queryByTestId('ghost-cheer')).toBeNull()
    expect(screen.getByTestId('undo-toast')).toHaveTextContent('Reached out. A ghost waves 👻')

    const after = stored()
    const loggedAt = NOW + 800 // the 800 ms hold moved the fake clock
    expect(after.person.lastContactAt).toBe(loggedAt)
    expect(after.person.history).toHaveLength(2)
    expect(after.person.history[1]).toMatchObject({ type: 'text', note: 'Sent a bat meme', at: loggedAt })
    expect(after.settings.lastContactType).toBe('text')

    // Undo restores the earlier contact time, history and remembered type.
    fireEvent.click(within(screen.getByTestId('undo-toast')).getByRole('button', { name: 'Undo' }))
    const undone = stored()
    expect(undone.person.lastContactAt).toBe(LAST)
    expect(undone.person.history).toEqual(HISTORY)
    expect(undone.settings.lastContactType).toBe('other')
    expect(candy()).toHaveAttribute('data-decay-stage', 'Haunted')
  })

  it('shows the undo toast for 6 seconds', () => {
    render(<App />)
    hold(candy())
    fireEvent.click(within(sheet()!).getByRole('button', { name: 'Reached out' }))
    advance(UNDO_DURATION_MS - 100)
    expect(screen.getByTestId('undo-toast')).toBeInTheDocument()
    advance(200)
    expect(screen.queryByTestId('undo-toast')).toBeNull()
  })

  it('preselects the last used type next time', () => {
    render(<App />)
    hold(candy())
    fireEvent.click(within(sheet()!).getByRole('radio', { name: 'Email' }))
    fireEvent.click(within(sheet()!).getByRole('button', { name: 'Reached out' }))
    hold(candy())
    expect(within(sheet()!).getByRole('radio', { name: 'Email' })).toBeChecked()
  })

  it('Escape logs nothing and focus returns to the candy', () => {
    render(<App />)
    act(() => candy().focus())
    hold(candy())
    expect(sheet()).toBeInTheDocument()
    expect(sheet()).toContainElement(document.activeElement as HTMLElement)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(sheet()).toBeNull()
    expect(screen.queryByTestId('undo-toast')).toBeNull()
    expect(stored().person.history).toEqual(HISTORY)
    expect(candy()).toHaveAttribute('data-decay-stage', 'Haunted')
    expect(candy()).toHaveFocus()
  })

  it('the Person menu offers Reached out, Edit, Delete (no Focus), and Reached out opens the same sheet', () => {
    render(<App />)
    fireEvent.click(candy())
    const menu = screen.getByTestId('context-menu')
    for (const name of ['Reached out', 'Edit', 'Delete']) {
      expect(within(menu).getByRole('button', { name })).toBeInTheDocument()
    }
    expect(within(menu).queryByRole('button', { name: 'Complete' })).toBeNull()
    expect(within(menu).queryByRole('button', { name: 'Focus' })).toBeNull()
    fireEvent.click(within(menu).getByRole('button', { name: 'Reached out' }))
    expect(screen.queryByTestId('context-menu')).toBeNull()
    expect(sheet()).toBeInTheDocument()
  })

  it('the sparkle is a fade only under reduced motion', () => {
    const original = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    try {
      render(
        <svg>
          <ContactSparkle />
        </svg>,
      )
      const el = screen.getByTestId('contact-sparkle')
      expect(el).toHaveClass('contact-sparkle--fade')
      expect(el).not.toHaveClass('contact-sparkle--drift')
    } finally {
      window.matchMedia = original
    }
  })
})
