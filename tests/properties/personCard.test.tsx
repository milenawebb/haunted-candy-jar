import fc from 'fast-check'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { lastReachedText, rhythmText } from '../../src/features/people/personCardText'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/** The person card (menu header): last reach-out and check-in rhythm. */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000

describe('person card text', () => {
  it('says how many whole days ago the last reach-out was', () => {
    expect(lastReachedText({ lastContactAt: null }, NOW)).toBe('Not reached out yet')
    expect(lastReachedText({ lastContactAt: NOW - 3 * 60 * 60 * 1000 }, NOW)).toBe('Last reached out today')
    expect(lastReachedText({ lastContactAt: NOW - DAY }, NOW)).toBe('Last reached out 1 day ago')
    expect(lastReachedText({ lastContactAt: NOW - 12 * DAY - 5 }, NOW)).toBe('Last reached out 12 days ago')
    // A contact stamped a little in the future (a clock skew) reads as today, never as negative days.
    expect(lastReachedText({ lastContactAt: NOW + 5000 }, NOW)).toBe('Last reached out today')
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 2000 }), (d) => {
        expect(lastReachedText({ lastContactAt: NOW - d * DAY }, NOW)).toBe(`Last reached out ${d} days ago`)
      }),
      { numRuns: 100 },
    )
  })

  it('reads the rhythm in plain words, whole weeks of days as weeks', () => {
    expect(rhythmText({ n: 1, unit: 'week' })).toBe('Check in every week')
    expect(rhythmText({ n: 2, unit: 'week' })).toBe('Check in every 2 weeks')
    expect(rhythmText({ n: 14, unit: 'day' })).toBe('Check in every 2 weeks')
    expect(rhythmText({ n: 7, unit: 'day' })).toBe('Check in every week')
    expect(rhythmText({ n: 30, unit: 'day' })).toBe('Check in every 30 days')
    expect(rhythmText({ n: 1, unit: 'day' })).toBe('Check in every day')
    expect(rhythmText({ n: 1, unit: 'month' })).toBe('Check in every month')
    expect(rhythmText({ n: 3, unit: 'month' })).toBe('Check in every 3 months')
  })
})

describe('person card in the app', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    const ozzy: PersonCandy = {
      kind: 'person', id: 'p1', monster: 'mummy', createdAt: NOW - 400 * DAY, jarId: 'jar-leads', isSample: false, name: 'Ozzy',
      phone: '', email: '', tags: [], notes: '', rhythm: { n: 14, unit: 'day' }, importantDates: [], lastContactAt: NOW - 9 * DAY,
      snoozedUntil: null, history: [],
    }
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [ozzy], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
    window.localStorage.setItem('hcj_seen_intro', 'true')
  })
  afterEach(() => vi.useRealTimers())

  it('shows the last reach-out and the rhythm under the stage, for people only', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Ozzy, Person/ }))
    const header = screen.getByTestId('context-menu').querySelector('.context-menu__header') as HTMLElement
    const lines = Array.from(header.querySelectorAll('p')).map((p) => p.textContent)
    expect(lines.slice(0, 3)).toEqual(['Stage: Dull', 'Last reached out 9 days ago', 'Check in every 2 weeks'])
    expect(within(header).getByRole('heading', { name: 'Ozzy' })).toBeInTheDocument()
  })
})
