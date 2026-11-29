import { act, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { useThrottledAnnouncement } from '../../src/hooks/useThrottledAnnouncement'
import { DEFAULT_JARS, DEFAULT_SETTINGS } from '../../src/features/jars/jarTypes'
import { dayKey } from '../../src/features/stats/streak'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/** Stats line and its live region. Validates: Requirements 10.1, 10.3, 10.5, 10.9, 13.7 */
const DAY = 86_400_000
const person = (id: string, daysAgo: number): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: Date.now() - 100 * DAY, jarId: 'jar-leads', isSample: false,
  name: `Mina ${id}`, phone: '', email: '', tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [],
  lastContactAt: Date.now() - daysAgo * DAY, snoozedUntil: null, history: [],
})
function seed(persons: PersonCandy[], stats = { streak: 3, bestStreak: 7, lastContactDay: dayKey(Date.now()) }) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies: persons, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats }),
  )
}

describe('StatsLine', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
  })
  it('shows the score and streak as text, with a check mark and the word Cleared on a cleared day', () => {
    seed([person('a', 1), person('b', 1), person('c', 1), person('d', 30)])
    render(<App />)
    const line = screen.getByTestId('stats-line')
    expect(line).toHaveTextContent('Your network is 75% fresh')
    expect(line).toHaveTextContent('Streak 3 days, best 7')
    expect(line).toHaveTextContent('Cleared')
  })
  it('omits Cleared on a day with no contact yet', () => {
    seed([person('a', 1)], { streak: 3, bestStreak: 7, lastContactDay: dayKey(Date.now() - DAY) })
    render(<App />)
    expect(screen.getByTestId('stats-line')).not.toHaveTextContent('Cleared')
  })
  it('is hidden when there are no Persons (Req 10.3)', () => {
    seed([])
    render(<App />)
    expect(screen.queryByTestId('stats-line')).toBeNull()
  })
})

describe('useThrottledAnnouncement', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())
  it('shows the first text at once and changes at most once a minute', () => {
    const { result, rerender } = renderHook(({ t }) => useThrottledAnnouncement(t), { initialProps: { t: 'a' } })
    expect(result.current).toBe('a')
    rerender({ t: 'b' })
    expect(result.current).toBe('a')
    act(() => vi.advanceTimersByTime(30_000))
    rerender({ t: 'c' })
    expect(result.current).toBe('a')
    act(() => vi.advanceTimersByTime(29_999))
    expect(result.current).toBe('a')
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe('c')
  })
})

describe('RECORD_DESK_COUNT', () => {
  it('records the count at real speed and ignores it while Haunt Speed is above 1', () => {
    const real = appReducer(initialAppState, { type: 'RECORD_DESK_COUNT', count: 2 })
    expect(real.deskCount).toBe(2)
    expect(appReducer(real, { type: 'RECORD_DESK_COUNT', count: 2 })).toBe(real)
    const fast = appReducer({ ...real, hauntSpeed: 60 }, { type: 'RECORD_DESK_COUNT', count: 5 })
    expect(fast.deskCount).toBe(2)
  })
})
