import { act, fireEvent, render, screen, within } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { stageOf } from '../../src/features/candy/stageOf'
import { selectDesk, startOfNextLocalDay } from '../../src/features/desk/selectDesk'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { appReducer, initialAppState, type AppState } from '../../src/features/tasks/taskReducer'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * Desk menu: Call, Text, Email links, Not today, and SNOOZE_PERSON.
 * Validates: Requirements 5.8, 5.9, 5.10, 5.11, 5.13, 5.14, 5.15
 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000

function makePerson(over: Partial<PersonCandy> = {}): PersonCandy {
  return {
    kind: 'person',
    id: 'person-wanda',
    monster: 'bat',
    createdAt: NOW - 40 * DAY,
    jarId: 'jar-clients',
    isSample: false,
    name: 'Wanda Witch',
    phone: '+1 555 0142',
    email: 'wanda@example.com',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt: NOW - 12 * DAY, // Haunted, so on the desk
    snoozedUntil: null,
    history: [{ id: 'h1', at: NOW - 12 * DAY, type: 'call' }],
    ...over,
  }
}

describe('SNOOZE_PERSON', () => {
  const withPerson = (p: PersonCandy): AppState => ({
    ...initialAppState,
    extra: { ...initialAppState.extra, persons: [p] },
    selectedTaskId: p.id,
  })

  it('Validates: Requirements 5.13, 5.14 (snoozes to the next local midnight, no undo, keeps the stage and history)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 400 * DAY }), (offset) => {
        const now = NOW - 200 * DAY + offset
        const before = withPerson(makePerson())
        const after = appReducer(before, { type: 'SNOOZE_PERSON', id: 'person-wanda', now })
        const p = after.extra.persons[0]!
        const midnight = startOfNextLocalDay(now)
        expect(p.snoozedUntil).toBe(midnight)
        expect(new Date(midnight).getHours()).toBe(0)
        expect(midnight).toBeGreaterThan(now)
        expect(midnight - now).toBeLessThanOrEqual(25 * 3_600_000)
        expect(after.pendingUndo).toBeNull()
        expect(after.selectedTaskId).toBeNull()
        expect({ ...p, snoozedUntil: null }).toEqual(before.extra.persons[0])
        expect(stageOf(p, now)).toBe(stageOf(before.extra.persons[0]!, now))
      }),
      { numRuns: 150 },
    )
  })

  it('ignores an unknown id', () => {
    const s = withPerson(makePerson())
    expect(appReducer(s, { type: 'SNOOZE_PERSON', id: 'nope', now: NOW })).toBe(s)
  })

  it('Validates: Requirement 5.14 (off the desk until midnight, back on it at midnight)', () => {
    const s = appReducer(withPerson(makePerson()), { type: 'SNOOZE_PERSON', id: 'person-wanda', now: NOW })
    const p = s.extra.persons[0]!
    const desk = (t: number) => selectDesk([p], DEFAULT_JARS, DEFAULT_SETTINGS, t).personDesk.length
    expect(desk(NOW)).toBe(0)
    expect(desk(p.snoozedUntil! - 1)).toBe(0)
    expect(desk(p.snoozedUntil!)).toBe(1)
  })
})

function seed(person: PersonCandy) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies: [person], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
}
const stored = () =>
  (JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as { candies: PersonCandy[] }).candies[0]!
const candy = () => {
  const el = document.querySelector<SVGGElement>('[data-testid="candy-item"][data-task-id="person-wanda"]')
  if (!el) throw new Error('candy not found')
  return el
}
const wrapperZone = () => candy().closest('[data-testid="jar-pile-candy"]')!.getAttribute('data-zone')
const menu = () => screen.getByTestId('context-menu')

describe('desk menu in the app', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('Validates: Requirements 5.8, 5.9, 5.10 (a due Person on the desk gets Call, Text, Email links and Not today)', () => {
    seed(makePerson())
    render(<App />)
    expect(wrapperZone()).toBe('desk')
    fireEvent.click(candy())
    const m = within(menu())
    expect(m.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:%2B15550142')
    expect(m.getByRole('link', { name: 'Text' })).toHaveAttribute('href', 'sms:%2B15550142')
    expect(m.getByRole('link', { name: 'Email' })).toHaveAttribute('href', 'mailto:wanda@example.com')
    expect(m.getByRole('button', { name: 'Not today' })).toBeInTheDocument()
    expect(m.getByRole('button', { name: 'Reached out' })).toBeInTheDocument()
  })

  it('Validates: Requirement 5.9 (no phone, no Call or Text; no email, no Email)', () => {
    seed(makePerson({ phone: '', email: '' }))
    render(<App />)
    fireEvent.click(candy())
    expect(within(menu()).queryByRole('link')).toBeNull()
    expect(within(menu()).getByRole('button', { name: 'Not today' })).toBeInTheDocument()
  })

  it('Validates: Requirement 5.8 (a Person in the jar has no desk actions)', () => {
    seed(makePerson({ lastContactAt: NOW - DAY }))
    render(<App />)
    expect(wrapperZone()).toBe('jar')
    fireEvent.click(candy())
    expect(within(menu()).queryByRole('link')).toBeNull()
    expect(within(menu()).queryByRole('button', { name: 'Not today' })).toBeNull()
  })

  it('Validates: Requirement 5.11 (opening a link logs nothing)', () => {
    seed(makePerson())
    render(<App />)
    fireEvent.click(candy())
    fireEvent.click(within(menu()).getByRole('link', { name: 'Call' }))
    expect(screen.queryByTestId('context-menu')).toBeNull()
    expect(stored().history).toHaveLength(1)
    expect(stored().lastContactAt).toBe(NOW - 12 * DAY)
    expect(screen.queryByTestId('undo-toast')).toBeNull()
  })

  it('Validates: Requirement 5.13 (Not today sends the Person back to the jar with no toast)', () => {
    seed(makePerson())
    render(<App />)
    fireEvent.click(candy())
    fireEvent.click(within(menu()).getByRole('button', { name: 'Not today' }))
    act(() => {
      vi.advanceTimersByTime(2000)
    })
    expect(wrapperZone()).toBe('jar')
    expect(stored().snoozedUntil).toBe(startOfNextLocalDay(NOW))
    expect(screen.queryByTestId('undo-toast')).toBeNull()
    expect(candy()).toHaveAttribute('data-decay-stage', 'Haunted')
  })
})
