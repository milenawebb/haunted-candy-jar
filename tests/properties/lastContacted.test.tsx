import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { buildDemoData, buildDemoPersons } from '../../src/dev/demoSeed'
import { stageOf } from '../../src/features/candy/stageOf'
import { selectDesk } from '../../src/features/desk/selectDesk'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import {
  LAST_CONTACTED_FUTURE,
  LAST_CONTACTED_HELP,
  LAST_CONTACTED_KEEP,
  LAST_CONTACTED_TOO_EARLY,
  LAST_CONTACT_NOTE,
  lastContactedEdit,
  lastContactedFromDate,
  toDateValue,
} from '../../src/features/people/lastContacted'
import { insertEntry } from '../../src/features/people/personHistory'
import type { ContactEntry, PersonCandy, PersonInput } from '../../src/features/people/personTypes'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { DataV2Schema } from '../../src/utils/dataSchema'
import { DATA_KEY } from '../../src/utils/persistence'
import { chooseDate } from './pickerHelpers'
import { startEmpty } from './emptyJar'

/** Optional "Last contacted" date on the Person forms, and the demo people. Validates: Requirements 2.1, 3.1, 4.12 */
const DAY = 86_400_000
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const input: PersonInput = {
  name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [],
}

describe('lastContactedFromDate', () => {
  it('empty is none, today is now, a past day is its local noon, a future day is an error', () => {
    expect(lastContactedFromDate('', NOW)).toEqual({ kind: 'none' })
    expect(lastContactedFromDate(toDateValue(NOW), NOW)).toEqual({ kind: 'set', at: NOW })
    expect(lastContactedFromDate('2025-10-20', NOW)).toEqual({ kind: 'set', at: new Date(2025, 9, 20, 12).getTime() })
    expect(lastContactedFromDate('2025-11-01', NOW)).toEqual({ kind: 'error', message: LAST_CONTACTED_FUTURE })
    expect(lastContactedFromDate('2025-02-30', NOW).kind).toBe('error')
  })

  it('never yields a time after now', () => {
    fc.assert(
      fc.property(fc.integer({ min: -800, max: 30 }), fc.integer({ min: 0, max: 23 }), (offset, hour) => {
        const now = new Date(2025, 5, 15, hour, 7).getTime()
        const r = lastContactedFromDate(toDateValue(now + offset * DAY), now)
        if (offset > 0) expect(r.kind).toBe('error')
        else {
          expect(r.kind).toBe('set')
          if (r.kind === 'set') expect(r.at).toBeLessThanOrEqual(now)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('edit: unchanged or cleared keeps, earlier than the current contact is an error, later sets', () => {
    const current = new Date(2025, 9, 20, 9).getTime()
    expect(lastContactedEdit('2025-10-20', current, NOW)).toEqual({ kind: 'keep', note: null })
    expect(lastContactedEdit('', current, NOW)).toEqual({ kind: 'keep', note: LAST_CONTACTED_KEEP })
    expect(lastContactedEdit('', null, NOW)).toEqual({ kind: 'keep', note: null })
    expect(lastContactedEdit('2025-10-10', current, NOW)).toEqual({ kind: 'error', message: LAST_CONTACTED_TOO_EARLY })
    expect(lastContactedEdit('2025-10-25', current, NOW)).toEqual({ kind: 'set', at: new Date(2025, 9, 25, 12).getTime() })
    expect(lastContactedEdit('2025-11-05', current, NOW).kind).toBe('error')
  })
})

describe('insertEntry', () => {
  it('keeps the history oldest first and trims to the limit', () => {
    const entryArb = fc.record({ at: fc.integer({ min: 0, max: 1000 }) })
    fc.assert(
      fc.property(fc.array(entryArb, { maxLength: 60 }), entryArb, (raw, extra) => {
        const sorted: ContactEntry[] = raw
          .map((e, i) => ({ id: `e${i}`, at: e.at, type: 'call' as const }))
          .sort((a, b) => a.at - b.at)
        const out = insertEntry(sorted, { id: 'new', at: extra.at, type: 'other' })
        expect(out.length).toBe(Math.min(50, sorted.length + 1))
        for (let i = 1; i < out.length; i++) expect(out[i - 1]!.at).toBeLessThanOrEqual(out[i]!.at)
      }),
      { numRuns: 200 },
    )
  })
})

describe('reducer', () => {
  const create = (lastContact?: { at: number; entryId: string }) =>
    appReducer(initialAppState, {
      type: 'CREATE_PERSON', id: 'p', input, jarId: 'jar-friends', now: NOW, ...(lastContact ? { lastContact } : {}),
    }).extra.persons[0]!

  it('CREATE_PERSON with a date: Last_Contact is that date, with one "other" entry, and decay starts there', () => {
    const at = NOW - 12 * DAY
    const p = create({ at, entryId: 'h1' })
    expect(p.lastContactAt).toBe(at)
    expect(p.history).toEqual([{ id: 'h1', at, type: 'other', note: LAST_CONTACT_NOTE }])
    // 12 days on a 10 day Rhythm: Haunted, where a fresh Person would be Fresh.
    expect(stageOf(p, NOW)).toBe('Haunted')
    expect(stageOf(create(), NOW)).toBe('Fresh')
    // Streaks are not touched by a backfill.
    expect(appReducer(initialAppState, { type: 'CREATE_PERSON', id: 'p', input, jarId: 'jar-friends', now: NOW, lastContact: { at, entryId: 'h1' } }).extra.stats).toEqual(initialAppState.extra.stats)
  })

  it('CREATE_PERSON ignores a date after now', () => {
    const p = create({ at: NOW + DAY, entryId: 'h1' })
    expect(p.lastContactAt).toBeNull()
    expect(p.history).toEqual([])
  })

  it('EDIT_PERSON adds a newer date and never an older one', () => {
    const start = appReducer(initialAppState, {
      type: 'CREATE_PERSON', id: 'p', input, jarId: 'jar-friends', now: NOW - 20 * DAY,
      lastContact: { at: NOW - 30 * DAY, entryId: 'h1' },
    })
    const newer = appReducer(start, { type: 'EDIT_PERSON', id: 'p', input, lastContact: { at: NOW - 5 * DAY, entryId: 'h2', now: NOW } })
    expect(newer.extra.persons[0]!.lastContactAt).toBe(NOW - 5 * DAY)
    expect(newer.extra.persons[0]!.history.map((e) => e.id)).toEqual(['h1', 'h2'])
    const older = appReducer(newer, { type: 'EDIT_PERSON', id: 'p', input, lastContact: { at: NOW - 9 * DAY, entryId: 'h3', now: NOW } })
    expect(older.extra.persons[0]!.history.map((e) => e.id)).toEqual(['h1', 'h2'])
    const future = appReducer(newer, { type: 'EDIT_PERSON', id: 'p', input, lastContact: { at: NOW + DAY, entryId: 'h4', now: NOW } })
    expect(future.extra.persons[0]!.lastContactAt).toBe(NOW - 5 * DAY)
  })
})

function storedPersons(): PersonCandy[] {
  const data = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{"candies":[]}') as { candies: Array<{ kind: string }> }
  return data.candies.filter((c) => c.kind === 'person') as unknown as PersonCandy[]
}

describe('Last contacted in the forms', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    startEmpty()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    window.matchMedia = ((q: string) => ({
      matches: false, media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  async function openPersonForm(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: 'Add a candy' }))
    await user.click(screen.getByRole('radio', { name: 'Person' }))
    await user.type(screen.getByLabelText('Name'), 'Mina Moonbeam')
  }

  it('Add: the field is optional, has the help text, and an empty one starts fresh', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    const trigger = screen.getByLabelText('Last contacted (optional)')
    expect(trigger).toHaveAccessibleDescription(LAST_CONTACTED_HELP)
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const [p] = storedPersons()
    expect(p!.lastContactAt).toBeNull()
    expect(p!.history).toEqual([])
  })

  it('Add: a past day becomes Last_Contact with an "Added as last contact" entry', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    const day = toDateValue(Date.now() - 3 * DAY)
    await chooseDate(user, day, 'Last contacted (optional)')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    const [p] = storedPersons()
    expect(toDateValue(p!.lastContactAt!)).toBe(day)
    expect(p!.history).toHaveLength(1)
    expect(p!.history[0]).toMatchObject({ type: 'other', note: LAST_CONTACT_NOTE, at: p!.lastContactAt })
  })

  it('Add: past quick picks, and a future day cannot be picked', async () => {
    const user = userEvent.setup()
    render(<App />)
    await openPersonForm(user)
    await user.click(screen.getByLabelText('Last contacted (optional)'))
    const panel = screen.getByRole('grid').closest('[role="dialog"]') as HTMLElement
    expect(within(panel).getByRole('button', { name: 'Yesterday' })).toBeInTheDocument()
    expect(within(panel).queryByRole('button', { name: 'Tomorrow' })).toBeNull()
    const tomorrow = document.querySelector(`[data-date="${toDateValue(Date.now() + DAY)}"]`) as HTMLElement | null
    if (tomorrow) {
      expect(tomorrow).toHaveAttribute('aria-disabled', 'true')
      await user.click(tomorrow)
      // Still open, nothing picked.
      expect(screen.getByRole('grid')).toBeInTheDocument()
    }
    await user.click(within(panel).getByRole('button', { name: 'Yesterday' }))
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(toDateValue(storedPersons()[0]!.lastContactAt!)).toBe(toDateValue(Date.now() - DAY))
  })

  it('Edit: prefilled with the current day; an earlier day is refused; a newer day is logged', async () => {
    const now = Date.now()
    const last = now - 10 * DAY
    const person: PersonCandy = {
      kind: 'person', id: 'p1', monster: 'bat', createdAt: now - 100 * DAY, jarId: 'jar-friends', isSample: false,
      name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 30, unit: 'day' }, importantDates: [],
      lastContactAt: last, snoozedUntil: null, history: [{ id: 'h1', at: last, type: 'call' }],
    }
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [person], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
    const user = userEvent.setup()
    render(<App />)
    const candy = document.querySelector('[data-testid="candy-item"][data-task-id="p1"]') as HTMLElement
    await user.click(candy)
    await user.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
    expect(screen.getByLabelText('Last contacted (optional)')).toHaveTextContent(
      new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(last)),
    )
    await chooseDate(user, toDateValue(now - 20 * DAY), 'Last contacted (optional)')
    expect(screen.getByRole('alert')).toHaveTextContent(LAST_CONTACTED_TOO_EARLY)
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(storedPersons()[0]!.history).toHaveLength(1) // refused, the form stayed open
    await chooseDate(user, toDateValue(now - 2 * DAY), 'Last contacted (optional)')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    const p = storedPersons()[0]!
    expect(p.history.map((e) => e.id).slice(0, 1)).toEqual(['h1'])
    expect(p.history[1]).toMatchObject({ type: 'other', note: LAST_CONTACT_NOTE })
    expect(toDateValue(p.lastContactAt!)).toBe(toDateValue(now - 2 * DAY))
  })
})

describe('demo people', () => {
  it('six valid people over three jars: two Haunted, one Cursed, one birthday today', () => {
    const now = NOW
    const people = buildDemoPersons(now)
    expect(people).toHaveLength(6)
    expect(new Set(people.map((p) => p.jarId))).toEqual(new Set(['jar-clients', 'jar-leads', 'jar-friends']))
    const stages = people.map((p) => stageOf(p, now))
    expect(stages.filter((s) => s === 'Haunted')).toHaveLength(2)
    expect(stages.filter((s) => s === 'Cursed')).toHaveLength(1)
    const sel = selectDesk(people, DEFAULT_JARS, DEFAULT_SETTINGS, now)
    expect(sel.personDesk).toHaveLength(3)
    expect(sel.celebrations).toHaveLength(1)
    expect(DataV2Schema.safeParse(buildDemoData(8, now)).success).toBe(true)
  })
})
