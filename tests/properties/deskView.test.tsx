import fc from 'fast-check'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { selectDesk, selectDeskForView } from '../../src/features/desk/selectDesk'
import { PEOPLE_LINES } from '../../src/features/help/HowItWorks'
import { ALL_JARS_ID, DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { ACTIVE_JAR_KEY, DATA_KEY } from '../../src/utils/persistence'

/** The desk follows the shown jar; the badge counts every jar. */
const NOW = Date.now()
const DAY = 86_400_000
const jarIds = DEFAULT_JARS.map((j) => j.id)

const person = (id: string, jarId: string, over: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: NOW - 400 * DAY, jarId, isSample: false, name: id, phone: '', email: '',
  tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [], lastContactAt: NOW - 20 * DAY, snoozedUntil: null, history: [],
  ...over,
})
const cursed = (id: string, jarId: string): TaskCandy => ({
  kind: 'task', id, title: id, dueDate: NOW - 5 * DAY, monster: 'pumpkin', isSample: false, createdAt: NOW - 30 * DAY, completedAt: null, jarId,
})
const fresh = (id: string, jarId: string): PersonCandy => person(id, jarId, { lastContactAt: NOW - DAY })

describe('selectDeskForView', () => {
  const candy: fc.Arbitrary<Candy> = fc.oneof(
    fc.record({ n: fc.nat(1000), jar: fc.constantFrom(...jarIds), ago: fc.integer({ min: 0, max: 40 }) }).map((r) =>
      person(`p${r.n}`, r.jar, { lastContactAt: NOW - r.ago * DAY }),
    ),
    fc.record({ n: fc.nat(1000), jar: fc.constantFrom(...jarIds), due: fc.integer({ min: -10, max: 10 }) }).map((r) => ({
      ...cursed(`t${r.n}`, r.jar),
      dueDate: NOW + r.due * DAY,
    })),
  )
  const list = fc.uniqueArray(candy, { selector: (c) => c.id, maxLength: 40 })

  it('on All jars (or no jar) it is the whole desk', () => {
    fc.assert(
      fc.property(list, (candies) => {
        const whole = selectDesk(candies, DEFAULT_JARS, DEFAULT_SETTINGS, NOW)
        expect(selectDeskForView(candies, DEFAULT_JARS, DEFAULT_SETTINGS, NOW, ALL_JARS_ID)).toEqual(whole)
        expect(selectDeskForView(candies, DEFAULT_JARS, DEFAULT_SETTINGS, NOW, null)).toEqual(whole)
      }),
      { numRuns: 100 },
    )
  })

  it('on one jar it holds only that jar, and exactly what that jar alone would put on the desk', () => {
    fc.assert(
      fc.property(list, fc.constantFrom(...jarIds), (candies, jar) => {
        const view = selectDeskForView(candies, DEFAULT_JARS, DEFAULT_SETTINGS, NOW, jar)
        for (const c of [...view.personDesk, ...view.cursedTasks]) expect(c.jarId).toBe(jar)
        for (const c of view.celebrations) expect(candies.find((x) => x.id === c.personId)?.jarId).toBe(jar)
        const alone = selectDesk(candies.filter((c) => c.jarId === jar), DEFAULT_JARS, DEFAULT_SETTINGS, NOW)
        expect(view).toEqual(alone)
        // Every item of the whole desk that belongs to this jar is still there (the caps only loosen).
        const whole = selectDesk(candies, DEFAULT_JARS, DEFAULT_SETTINGS, NOW)
        const inView = new Set([...view.personDesk, ...view.cursedTasks].map((c) => c.id))
        for (const c of [...whole.personDesk, ...whole.cursedTasks]) if (c.jarId === jar) expect(inView.has(c.id)).toBe(true)
      }),
      { numRuns: 100 },
    )
  })
})

describe('the desk in the app', () => {
  let setBadge: ReturnType<typeof vi.fn>
  let clearBadge: ReturnType<typeof vi.fn>
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    const candies: Candy[] = [
      person('Fran', 'jar-friends'),
      person('Lena', 'jar-leads'),
      person('Leo', 'jar-leads', { lastContactAt: NOW - 25 * DAY }),
      cursed('Old chore', 'jar-todos'),
      fresh('Calm', 'jar-friends'),
    ]
    window.localStorage.setItem(
      DATA_KEY,
      JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
    )
    setBadge = vi.fn(async () => undefined)
    clearBadge = vi.fn(async () => undefined)
    Object.assign(navigator, { setAppBadge: setBadge, clearAppBadge: clearBadge })
  })
  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>).setAppBadge
    delete (navigator as unknown as Record<string, unknown>).clearAppBadge
  })

  const onDesk = () =>
    screen
      .queryAllByTestId('candy-item')
      .filter((el) => el.getAttribute('aria-describedby'))
      .map((el) => el.getAttribute('data-task-id'))
      .sort()
  const pick = (name: string) => {
    const group = within(screen.getByRole('group', { name: 'Show jar' }))
    fireEvent.click(group.getByRole('button', { name }))
  }

  it('All jars shows every due person and cursed task, a single jar shows only its own, and back again', () => {
    window.localStorage.setItem(ACTIVE_JAR_KEY, ALL_JARS_ID)
    render(<App />)
    expect(onDesk()).toEqual(['Fran', 'Lena', 'Leo', 'Old chore'])
    pick('Leads')
    expect(onDesk()).toEqual(['Lena', 'Leo'])
    pick('Friends')
    expect(onDesk()).toEqual(['Fran'])
    pick('To-dos')
    expect(onDesk()).toEqual(['Old chore'])
    pick('Clients')
    expect(onDesk()).toEqual([])
    pick('All jars')
    expect(onDesk()).toEqual(['Fran', 'Lena', 'Leo', 'Old chore'])
  })

  it('the badge counts every due person in every jar, whichever jar is shown', () => {
    window.localStorage.setItem(ACTIVE_JAR_KEY, 'jar-friends')
    render(<App />)
    expect(onDesk()).toEqual(['Fran'])
    expect(setBadge).toHaveBeenLastCalledWith(3)
    pick('Clients')
    expect(onDesk()).toEqual([])
    expect(setBadge).toHaveBeenLastCalledWith(3)
    expect(clearBadge).not.toHaveBeenCalled()
  })

  it('the Reached out menu on a desk person still offers the desk actions in a single jar view', () => {
    window.localStorage.setItem(ACTIVE_JAR_KEY, 'jar-leads')
    render(<App />)
    fireEvent.click(screen.getAllByTestId('candy-item').find((e) => e.getAttribute('data-task-id') === 'Lena')!)
    expect(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Not today' })).toBeInTheDocument()
  })
})

describe('How it works', () => {
  it('has one line about the desk following the jar', () => {
    const lines = PEOPLE_LINES.filter((l) => l.startsWith('The desk follows the jar'))
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('badge')
    expect(lines[0]).not.toContain(String.fromCharCode(0x2014))
  })
})
