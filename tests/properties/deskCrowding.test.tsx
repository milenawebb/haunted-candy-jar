import { act, fireEvent, render, screen, within } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { celebrationLabel } from '../../src/features/desk/celebrations'
import { deskMoreLabel } from '../../src/features/desk/fitDesk'
import { selectDesk } from '../../src/features/desk/selectDesk'
import {
  SPILL_MIN_DISTANCE,
  deskSlots,
  layoutPile,
  layoutScene,
} from '../../src/features/jar/jarPileLayout'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * Celebration candy and the "+N more on the Shelf" chip.
 * Validates: Requirements 5.5, 5.6, 5.7, 5.18, 13.3, 13.5, 13.6
 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000
const today = new Date(NOW)

function person(i: number, over: Partial<PersonCandy> = {}): PersonCandy {
  return {
    kind: 'person',
    id: `p${i}`,
    monster: 'bat',
    createdAt: NOW - 400 * DAY,
    jarId: 'jar-friends',
    isSample: false,
    name: `Person ${String(i).padStart(2, '0')}`,
    phone: '',
    email: '',
    tags: [],
    notes: '',
    rhythm: { n: 10, unit: 'day' },
    importantDates: [],
    lastContactAt: NOW - (12 + i) * DAY, // all due, later index more overdue
    snoozedUntil: null,
    history: [],
    ...over,
  }
}
function cursedTask(i: number): TaskCandy {
  return {
    kind: 'task',
    id: `t${i}`,
    title: `Old ${i}`,
    dueDate: NOW - (3 + i) * DAY,
    monster: 'pumpkin',
    isSample: false,
    createdAt: NOW - 30 * DAY,
    completedAt: null,
    jarId: 'jar-todos',
  }
}
const birthdayToday = { id: 'bd', kind: 'birthday' as const, month: today.getMonth() + 1, day: today.getDate(), year: 1995 }

describe('layoutScene crowding', () => {
  it('Validates: Requirements 5.5, 5.18 (shows slots - 1 items plus the chip, hidden count is the rest)', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 20 }),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 1, max: 20 }),
        fc.boolean(),
        (np, nt, deskCap, compact) => {
          const candies: Candy[] = [
            ...Array.from({ length: np }, (_, i) => person(i)),
            ...Array.from({ length: nt }, (_, i) => cursedTask(i)),
          ]
          const sel = selectDesk(candies, DEFAULT_JARS, { deskCap }, NOW)
          const total = layoutPile(candies, sel, compact).filter((e) => e.zone === 'desk').length
          const { entries, chip } = layoutScene(candies, sel, compact)
          const desk = entries.filter((e) => e.zone === 'desk')
          const slots = deskSlots(compact)
          if (total <= slots) {
            expect(chip).toBeNull()
            expect(desk).toHaveLength(total)
          } else {
            expect(chip).not.toBeNull()
            expect(desk).toHaveLength(slots - 1)
            expect(chip!.hidden).toBe(total - (slots - 1))
            // The chip has its own slot, clear of every visible desk candy.
            for (const e of desk) {
              expect(Math.hypot(e.x - chip!.x, e.y - chip!.y)).toBeGreaterThanOrEqual(SPILL_MIN_DISTANCE - 1e-6)
            }
          }
          // Priority: Persons before Cursed Tasks, so a Task is only shown when every due Person is.
          const shownPersons = desk.filter((e) => e.reason === 'person').length
          if (desk.some((e) => e.reason === 'cursed')) expect(shownPersons).toBe(sel.personDesk.length)
          // Hidden items are not in the jar either.
          const jarIds = new Set(entries.filter((e) => e.zone === 'jar').map((e) => e.task.id))
          for (const p of sel.personDesk) expect(jarIds.has(p.id)).toBe(false)
        },
      ),
      { numRuns: 100 },
    )
  })

  it('Validates: Requirements 5.6, 5.7 (a celebration takes the first desk slot and never counts toward the cap)', () => {
    const candies: Candy[] = [person(0, { importantDates: [birthdayToday], lastContactAt: NOW - DAY }), person(1)]
    const sel = selectDesk(candies, DEFAULT_JARS, { deskCap: 1 }, NOW)
    expect(sel.personDueCount).toBe(1)
    const { entries } = layoutScene(candies, sel, false)
    const desk = entries.filter((e) => e.zone === 'desk')
    expect(desk.map((e) => e.reason)).toEqual(['celebration', 'person'])
    // The celebrated Person is not due, so its own candy stays in the jar.
    expect(entries.find((e) => e.reason === null && e.task.id === 'p0')?.zone).toBe('jar')
  })

  it('labels', () => {
    expect(deskMoreLabel(3)).toBe('+3 more on the Shelf')
    expect(
      celebrationLabel({ id: 'x', personId: 'p', dateId: 'd', kind: 'birthday', label: 'Birthday', age: 30 }, 'Mina'),
    ).toBe('Mina, Birthday today, turns 30')
    expect(
      celebrationLabel({ id: 'x', personId: 'p', dateId: 'd', kind: 'home', label: 'Anniversary', age: null }, 'Mina'),
    ).toBe('Mina, Anniversary today')
  })
})

function seed(candies: Candy[], deskCap = DEFAULT_SETTINGS.deskCap) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({
      version: 2,
      candies,
      jars: DEFAULT_JARS,
      settings: { ...DEFAULT_SETTINGS, deskCap },
      stats: DEFAULT_STATS,
    }),
  )
}

describe('desk visuals in the app', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    window.matchMedia = originalMatchMedia
  })

  it('Validates: Requirements 5.6, 5.7, 13.3, 13.5 (a gift box with a label, a 44 px hit area, and it opens the Person menu)', () => {
    seed([person(0, { importantDates: [birthdayToday], lastContactAt: NOW - DAY, name: 'Mina Moonbeam' })])
    render(<App />)
    const gift = screen.getByRole('button', { name: 'Mina Moonbeam, Birthday today, turns 30' })
    expect(gift).toHaveAttribute('data-testid', 'celebration-candy')
    expect(gift).toHaveAttribute('tabindex', '0')
    const hit = within(gift).getByTestId('celebration-hit-area')
    // jsdom measures a scale of 1, so the hit square is at least 44 units.
    expect(Number(hit.getAttribute('width'))).toBeGreaterThanOrEqual(44)
    fireEvent.click(gift)
    const menu = screen.getByTestId('context-menu')
    expect(within(menu).getByRole('heading', { name: 'Mina Moonbeam' })).toBeInTheDocument()
    expect(within(menu).getByRole('button', { name: 'Reached out' })).toBeInTheDocument()
    // Keyboard too.
    fireEvent.keyDown(document, { key: 'Escape' })
    act(() => gift.focus())
    expect(screen.getByTestId('celebration-note')).toHaveTextContent('Birthday: Mina Moonbeam')
    fireEvent.keyDown(gift, { key: 'Enter' })
    expect(screen.getByTestId('context-menu')).toBeInTheDocument()
  })

  it('Validates: Requirement 13.6 (static under reduced motion)', () => {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('prefers-reduced-motion'),
      media: q,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
    seed([person(0, { importantDates: [birthdayToday], lastContactAt: NOW - DAY })])
    render(<App />)
    const gift = screen.getByTestId('celebration-candy')
    expect(gift.querySelector('.celebration-candy__bob--static')).not.toBeNull()
    expect(gift.querySelector('.celebration-candy__star--twinkle')).toBeNull()
  })

  it('Validates: Requirement 5.18 (a crowded desk shows "+N more on the Shelf")', () => {
    // Desktop has 9 slots. 12 due Persons with a cap of 12: 8 show, the chip stands for 4.
    seed(
      Array.from({ length: 12 }, (_, i) => person(i)),
      12,
    )
    render(<App />)
    const chip = screen.getByTestId('desk-more-chip')
    expect(chip).toHaveAccessibleName('+4 more on the Shelf')
    expect(chip).toHaveTextContent('+4more')
    const onDesk = screen.getAllByTestId('jar-pile-candy').filter((g) => g.getAttribute('data-zone') === 'desk')
    expect(onDesk).toHaveLength(8)
    // The four least overdue are the hidden ones (they are not in the jar either).
    const ids = screen.getAllByTestId('candy-item').map((c) => c.getAttribute('data-task-id'))
    for (const hidden of ['p0', 'p1', 'p2', 'p3']) expect(ids).not.toContain(hidden)
  })

  it('no chip when everything fits', () => {
    seed([person(0), person(1), cursedTask(0)])
    render(<App />)
    expect(screen.queryByTestId('desk-more-chip')).toBeNull()
  })
})
