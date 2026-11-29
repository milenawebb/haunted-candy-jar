import { act, fireEvent, render, screen, within } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { LOG_IT_WINDOW_MS, isFreshRecord, logItQuestion } from '../../src/features/desk/logIt'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * "Log it?" prompt after a desk link opens a device app.
 * Validates: Requirements 5.11, 5.12
 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000
const LAST = NOW - 12 * DAY

function seed() {
  const person: PersonCandy = {
    kind: 'person',
    id: 'person-wanda',
    monster: 'bat',
    createdAt: NOW - 40 * DAY,
    jarId: 'jar-clients',
    isSample: false,
    name: 'Wanda Witch',
    phone: '555 0142',
    email: 'wanda@example.com',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt: LAST,
    snoozedUntil: null,
    history: [{ id: 'h1', at: LAST, type: 'call' }],
  }
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies: [person], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
}
const stored = () =>
  (JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as { candies: PersonCandy[] }).candies[0]!
const candy = () =>
  document.querySelector<SVGGElement>('[data-testid="candy-item"][data-task-id="person-wanda"]')!

let visibility: DocumentVisibilityState = 'visible'
function setVisibility(v: DocumentVisibilityState) {
  visibility = v
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}
function openLink(name: 'Call' | 'Text' | 'Email') {
  fireEvent.click(candy())
  fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('link', { name }))
}
const prompt = () => screen.queryByTestId('log-it-prompt')

describe('logIt helpers', () => {
  it('Validates: Requirement 5.12 (fresh for under 30 minutes only)', () => {
    fc.assert(
      fc.property(fc.integer({ min: -DAY, max: DAY }), (age) => {
        const fresh = isFreshRecord({ personId: 'p', type: 'call', openedAt: NOW }, NOW + age)
        expect(fresh).toBe(age >= 0 && age < LOG_IT_WINDOW_MS)
      }),
      { numRuns: 200 },
    )
  })
  it('asks in the words of the link type', () => {
    expect(logItQuestion('call', 'Mina')).toBe('Back from your call with Mina?')
    expect(logItQuestion('text', 'Mina')).toBe('Sent Mina a text?')
    expect(logItQuestion('email', 'Mina')).toBe('Sent Mina an email?')
  })
})

describe('LogItPrompt in the app', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    seed()
    visibility = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('Validates: Requirements 5.11, 5.12 (no prompt and no log until the user comes back)', () => {
    render(<App />)
    openLink('Text')
    expect(prompt()).toBeNull()
    expect(stored().history).toHaveLength(1)
    setVisibility('hidden')
    expect(prompt()).toBeNull()
    setVisibility('visible')
    expect(prompt()).toHaveAttribute('role', 'status')
    expect(prompt()).toHaveTextContent('Sent Wanda Witch a text? Log it?')
    expect(stored().history).toHaveLength(1) // still nothing logged
  })

  it('Validates: Requirement 5.12 (one tap logs a contact of the matching type, with undo)', () => {
    render(<App />)
    openLink('Call')
    setVisibility('hidden')
    vi.setSystemTime(NOW + 5 * 60_000)
    setVisibility('visible')
    fireEvent.click(within(prompt()!).getByRole('button', { name: 'Log it' }))
    expect(prompt()).toBeNull()
    const p = stored()
    expect(p.history).toHaveLength(2)
    expect(p.history[1]).toMatchObject({ type: 'call', at: NOW + 5 * 60_000 })
    expect(p.lastContactAt).toBe(NOW + 5 * 60_000)
    expect(screen.getByTestId('undo-toast')).toBeInTheDocument()
  })

  it('Validates: Requirement 5.12 (Not now dismisses it and logs nothing)', () => {
    render(<App />)
    openLink('Email')
    setVisibility('hidden')
    setVisibility('visible')
    fireEvent.click(within(prompt()!).getByRole('button', { name: 'Not now' }))
    expect(prompt()).toBeNull()
    expect(stored().history).toHaveLength(1)
    // It does not come back on the next return.
    setVisibility('hidden')
    setVisibility('visible')
    expect(prompt()).toBeNull()
  })

  it('Validates: Requirement 5.12 (no prompt after 30 minutes away)', () => {
    render(<App />)
    openLink('Call')
    setVisibility('hidden')
    vi.setSystemTime(NOW + LOG_IT_WINDOW_MS)
    setVisibility('visible')
    expect(prompt()).toBeNull()
  })

  it('also works when the window loses and regains focus (desktop mail apps)', () => {
    render(<App />)
    openLink('Email')
    act(() => {
      window.dispatchEvent(new Event('blur'))
    })
    act(() => {
      window.dispatchEvent(new Event('focus'))
    })
    expect(prompt()).toHaveTextContent('Sent Wanda Witch an email?')
  })

  it('uses the 44 px button classes (min-width and min-height 44px in LogItPrompt.css)', () => {
    render(<App />)
    openLink('Call')
    setVisibility('hidden')
    setVisibility('visible')
    for (const b of within(prompt()!).getAllByRole('button')) expect(b.className).toMatch(/log-it__(yes|no)/)
  })
})
