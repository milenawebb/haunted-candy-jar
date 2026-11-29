import { act, fireEvent, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { searchLookOf } from '../../src/features/shelf/useSearchState'
import { matchesQuery } from '../../src/features/shelf/searchIndex'
import { SHELF_EMPTY_SEARCH } from '../../src/features/shelf/shelfText'
import { DATA_KEY } from '../../src/utils/persistence'

/** Jar-view search highlight. Validates: Requirements 7.7, 7.8, 13.5, 13.6 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000

const person = (id: string, name: string, ago: number, tags: string[] = []): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: NOW - 400 * DAY, jarId: 'jar-friends', isSample: false, name,
  phone: '', email: '', tags, notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [],
  lastContactAt: NOW - ago * DAY, snoozedUntil: null, history: [],
})
const task = (id: string, title: string): TaskCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', isSample: false, createdAt: NOW - DAY,
  completedAt: null, jarId: 'jar-friends',
})

function seed(candies: Candy[]) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
  window.localStorage.setItem('hcj_active_jar', 'jar-friends')
}
const looks = () =>
  Object.fromEntries(
    screen.getAllByTestId('candy-item').map((c) => [c.getAttribute('data-task-id'), c.getAttribute('data-search')]),
  )
const candy = (id: string) => document.querySelector(`[data-testid="candy-item"][data-task-id="${id}"]`)!

function mockMedia({ mobile = false, reduced = false }) {
  window.matchMedia = ((q: string) => ({
    matches: (mobile && q.includes('max-width')) || (reduced && q.includes('prefers-reduced-motion')),
    media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
    addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

describe('searchLookOf', () => {
  it('Validates: Requirements 7.7, 7.8 (match or dim while searching, nothing when cleared)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 8 }), fc.constantFrom('Mina Moonbeam', 'Zoë', 'Brew tea'), (q, name) => {
        const p = person('p', name, 1)
        const active = q.trim().length > 0
        const look = searchLookOf(p, q, active)
        if (!active) expect(look).toBe('none')
        else expect(look).toBe(matchesQuery(p, q) ? 'match' : 'dim')
      }),
      { numRuns: 200 },
    )
  })
})

describe('JarSearch in the app', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
    seed([person('p-mina', 'Mina Moonbeam', 1, ['coven']), person('p-zoe', 'Zoë Crème', 13), task('t-tea', 'Brew moon tea')])
  })
  afterEach(() => {
    vi.useRealTimers()
    window.matchMedia = originalMatchMedia
  })

  it('Validates: Requirements 7.7, 7.8, 13.5 (matches get a ring and check badge, others dim; clearing removes both)', () => {
    render(<App />)
    const box = screen.getByRole('searchbox', { name: 'Search the jar' })
    fireEvent.change(box, { target: { value: 'moon' } })
    // Mina (in the jar) and the tea (in the jar) match; Zoë on the desk dims.
    expect(looks()).toEqual({ 'p-mina': 'match', 'p-zoe': 'dim', 't-tea': 'match' })
    expect(candy('p-mina').querySelector('[data-testid="candy-match"]')).not.toBeNull()
    expect(candy('p-zoe').querySelector('[data-testid="candy-match"]')).toBeNull()
    expect(candy('p-zoe').getAttribute('class')).toContain('candy-item--search-dim')
    expect(candy('p-mina')).toHaveAttribute('aria-label', 'Mina Moonbeam, Person, Fresh, matches the search')
    expect(screen.getByText('2 candies match')).toBeInTheDocument()
    fireEvent.change(box, { target: { value: 'zoe' } })
    expect(looks()).toEqual({ 'p-mina': 'dim', 'p-zoe': 'match', 't-tea': 'dim' })
    fireEvent.click(screen.getByRole('button', { name: 'Clear the search' }))
    expect(looks()).toEqual({ 'p-mina': 'none', 'p-zoe': 'none', 't-tea': 'none' })
    expect(document.querySelector('[data-testid="candy-match"]')).toBeNull()
    for (const c of screen.getAllByTestId('candy-item')) expect(c.getAttribute('class')).not.toMatch(/search-/)
  })

  it('Validates: Requirement 7.9 (no match shows the friendly message)', () => {
    render(<App />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the jar' }), { target: { value: 'vampire' } })
    expect(screen.getByText(SHELF_EMPTY_SEARCH)).toBeInTheDocument()
    expect(Object.values(looks()).every((l) => l === 'dim')).toBe(true)
  })

  it('Validates: Requirement 13.6 (reduced motion marks candies so no transition or fade runs)', () => {
    mockMedia({ reduced: true })
    render(<App />)
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search the jar' }), { target: { value: 'moon' } })
    expect(candy('p-mina').getAttribute('class')).toContain('candy-item--reduced')
    // The lift (which carries the dim) uses the instant class under reduced motion.
    expect(candy('p-zoe').querySelector('[data-testid="candy-lift"]')!.getAttribute('class')).toContain('candy-item__lift--instant')
  })

  it('mobile: a 44 px search button opens the field, and closing it clears the search', () => {
    mockMedia({ mobile: true })
    render(<App />)
    const open = screen.getByRole('button', { name: 'Search the jar' })
    fireEvent.click(open)
    act(() => void vi.advanceTimersByTime(20))
    const box = screen.getByRole('searchbox', { name: 'Search the jar' })
    fireEvent.change(box, { target: { value: 'zoe' } })
    expect(looks()['p-zoe']).toBe('match')
    fireEvent.keyDown(box, { key: 'Escape' })
    expect(screen.queryByRole('searchbox', { name: 'Search the jar' })).toBeNull()
    expect(looks()['p-zoe']).toBe('none')
  })
})
