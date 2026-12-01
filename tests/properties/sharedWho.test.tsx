import fc from 'fast-check'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { badgeOf } from './badgeHelpers'
import App from '../../src/App'
import type { TaskCandy } from '../../src/features/candy/candyTypes'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type Jar } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { BubbleBadge } from '../../src/features/shared/Bubble'
import { bubbleOf, menuLines, whoWords } from '../../src/features/shared/sharedLabels'
import { MEMBER_COLORS, MEMBER_COLOR_KEYS, contrastRatio, initialOf } from '../../src/features/shared/sharedTypes'
import { ACTIVE_JAR_KEY, DATA_KEY, SHARED_KEY } from '../../src/utils/persistence'

/** Shared jars: Bubbles, menu lines, labels and the For picker. Validates: Requirements 3.2 to 3.6 */
const ROOM = 'R'.repeat(22)
const mia = { id: 'm-mia', name: 'Mia', color: 'grape' as const }
const leo = { id: 'm-leo', name: 'Leo', color: 'slime' as const }
const NOW = Date.now()
const JAR = 'jar-fam'

const chore = (id: string, title: string, over: Partial<TaskCandy> = {}): TaskCandy => ({
  kind: 'task', id, title, dueDate: null, monster: 'pumpkin', isSample: false, createdAt: NOW - 1000, completedAt: null, jarId: JAR, ...over,
})
const nana: PersonCandy = {
  kind: 'person', id: 'p-nana', monster: 'bat', createdAt: NOW - 1000, jarId: JAR, isSample: false, name: 'Nana', phone: '', email: '',
  tags: [], notes: '', rhythm: { n: 30, unit: 'day' }, importantDates: [], lastContactAt: NOW - 1000, snoozedUntil: null, history: [],
  addedBy: leo,
}

function seed(candies: Array<TaskCandy | PersonCandy>, shared = true) {
  const jars: Jar[] = [
    ...DEFAULT_JARS.map((j) => ({ ...j })),
    { id: JAR, name: 'Family chores', defaultRhythm: null, order: 4, ...(shared ? { shared: { roomId: ROOM, role: 'owner' as const } } : {}) },
  ]
  window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies, jars, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  window.localStorage.setItem(ACTIVE_JAR_KEY, JAR)
  window.localStorage.setItem('hcj_seen_intro', 'true')
  if (shared) {
    window.localStorage.setItem(
      SHARED_KEY,
      JSON.stringify({
        version: 1,
        jars: { [JAR]: { roomId: ROOM, memberId: mia.id, memberKey: 'k'.repeat(16), linkToken: 'T'.repeat(22), seq: 0, synced: {}, pending: {}, members: [mia, leo], ownerId: mia.id, joinedAt: 1 } },
      }),
    )
  }
}
const stored = () => (JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { candies: Array<TaskCandy | PersonCandy> }).candies

describe('who-did-what helpers', () => {
  const member = fc.record({
    id: fc.string({ minLength: 1, maxLength: 10 }),
    name: fc.string({ minLength: 1, maxLength: 20 }).filter((s) => s.trim().length > 0),
    color: fc.constantFrom(...MEMBER_COLOR_KEYS),
  })
  it('Validates: Requirement 3.4 (the Bubble shows who it is for, else who added it, else nothing)', () => {
    fc.assert(
      fc.property(fc.option(member, { nil: undefined }), fc.option(member, { nil: undefined }), (addedBy, assignedTo) => {
        const c = { ...(addedBy ? { addedBy } : {}), ...(assignedTo ? { assignedTo } : {}) }
        expect(bubbleOf(c)).toEqual(assignedTo ?? addedBy ?? null)
      }),
      { numRuns: 100 },
    )
  })
  it('Validates: Requirements 3.5, 3.6 (menu lines and label words say the same facts)', () => {
    expect(menuLines({})).toEqual([])
    expect(whoWords({})).toBe('')
    expect(menuLines({ addedBy: mia })).toEqual(['Added by Mia'])
    expect(whoWords({ addedBy: mia })).toBe(', added by Mia')
    expect(menuLines({ addedBy: mia, assignedTo: leo })).toEqual(['Added by Mia', 'For Leo'])
    expect(whoWords({ addedBy: mia, assignedTo: leo })).toBe(', added by Mia, for Leo')
  })
  it('Validates: Requirement 3.4 (each color has a name and an initial color with readable contrast)', () => {
    for (const key of MEMBER_COLOR_KEYS) {
      expect(MEMBER_COLORS[key].label.length).toBeGreaterThan(2)
      expect(contrastRatio(MEMBER_COLORS[key].fill, MEMBER_COLORS[key].ink)).toBeGreaterThanOrEqual(4.5)
    }
    expect(initialOf('  mia')).toBe('M')
    expect(initialOf('')).toBe('?')
  })
  it('the SVG Bubble keeps its initial at least 12 CSS px, whatever the jar scale', () => {
    fc.assert(
      fc.property(fc.double({ min: 0.2, max: 4, noNaN: true }), fc.integer({ min: 20, max: 120 }), (scale, size) => {
        const { container, unmount } = render(
          <svg>
            <BubbleBadge member={mia} cx={0} cy={0} size={size} minFont={12 / scale} />
          </svg>,
        )
        const font = Number(container.querySelector('text')!.getAttribute('font-size'))
        expect(font * scale).toBeGreaterThanOrEqual(12 - 1e-9)
        expect(container.querySelector('text')!.textContent).toBe('M')
        unmount()
      }),
      { numRuns: 100 },
    )
  })
})

describe('shared jar candies', () => {
  beforeEach(() => {
    window.localStorage.clear()
    // Offline, so the engine of the seeded jar makes no request of its own.
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
  })
  afterEach(() => vi.restoreAllMocks())

  it('Validates: Requirements 3.1, 3.4, 3.6 (Bubble initial, and the label says it in words)', async () => {
    seed([chore('t1', 'Trash', { addedBy: mia }), chore('t2', 'Dishes', { addedBy: mia, assignedTo: leo }), chore('t3', 'Plain')])
    render(<App />)
    const trash = screen.getByRole('button', { name: /^Trash, .*added by Mia$/ })
    expect(badgeOf(trash)).toHaveAttribute('data-initial', 'M')
    const dishes = screen.getByRole('button', { name: /^Dishes, .*added by Mia, for Leo$/ })
    // For Leo wins over Added by Mia.
    expect(badgeOf(dishes)).toHaveAttribute('data-initial', 'L')
    // Requirement 3.1: a candy that was in the jar without a stamp is stamped as added by this device's member.
    const plain = await screen.findByRole('button', { name: /^Plain, .*added by Mia$/ })
    await waitFor(() => expect(badgeOf(plain)).toHaveAttribute('data-initial', 'M'))
  })

  it('shows a Bubble on a person too', () => {
    seed([nana])
    render(<App />)
    const el = screen.getByRole('button', { name: /^Nana, Person, .*added by Leo$/ }) as unknown as HTMLElement
    expect(badgeOf(el)).toHaveAttribute('data-initial', 'L')
  })

  it('draws every resting badge after every candy, so no candy covers a badge', () => {
    seed(Array.from({ length: 12 }, (_, i) => chore(`t${i}`, `Chore ${i}`, { addedBy: i % 2 ? mia : leo })))
    render(<App />)
    const jar = screen.getByTestId('jar-candies')
    const all = Array.from(jar.querySelectorAll('[data-testid="candy-item"], [data-badge-for]'))
    const lastCandy = Math.max(...all.map((e, i) => (e.matches('[data-testid="candy-item"]') ? i : -1)))
    const badges = all.filter((e) => e.matches('[data-badge-for]'))
    expect(badges).toHaveLength(12)
    for (const b of badges) expect(all.indexOf(b)).toBeGreaterThan(lastCandy)
    // No resting candy draws a second badge of its own.
    for (const c of jar.querySelectorAll('[data-testid="candy-item"]')) expect(c.querySelector('[data-testid="candy-bubble"]')).toBeNull()
  })

  it('a selected (lifted) candy carries its own badge, and gets it back in the layer when put down', () => {
    seed([chore('t1', 'Trash', { addedBy: mia }), chore('t2', 'Dishes', { addedBy: leo })])
    render(<App />)
    const trash = () => screen.getByRole('button', { name: /^Trash, / })
    fireEvent.click(trash())
    expect(trash().querySelector('[data-testid="candy-bubble"]')).toHaveAttribute('data-initial', 'M')
    expect(document.querySelector('[data-badge-for="t1"]')).toBeNull()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(trash().querySelector('[data-testid="candy-bubble"]')).toBeNull()
    expect(badgeOf(trash())).toHaveAttribute('data-initial', 'M')
  })

  it('Validates: Requirement 3.5 (the menu says who added it and who it is for)', () => {
    seed([chore('t2', 'Dishes', { addedBy: mia, assignedTo: leo }), chore('t1', 'Trash', { addedBy: mia }), chore('t3', 'Plain')])
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Dishes, / }))
    let menu = within(screen.getByTestId('context-menu'))
    expect(menu.getByText('Added by Mia')).toBeInTheDocument()
    expect(menu.getByText('For Leo')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(screen.getByRole('button', { name: /^Trash, / }))
    menu = within(screen.getByTestId('context-menu'))
    expect(menu.getByText('Added by Mia')).toBeInTheDocument()
    expect(menu.queryByText(/^For /)).toBeNull()
  })

  it('personal jars show no Bubble and no For picker', () => {
    seed([chore('t1', 'Trash')], false)
    render(<App />)
    expect(screen.queryByTestId('candy-bubble')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    expect(screen.queryByLabelText('For')).toBeNull()
  })
})

describe('For picker names', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
  })
  afterEach(() => vi.restoreAllMocks())

  it('adds the color name only to tell apart two members with the same first name', () => {
    seed([chore('t0', 'Existing', { addedBy: mia })])
    const mia2 = { id: 'm-mia2', name: 'mia', color: 'berry' as const }
    const shared = JSON.parse(window.localStorage.getItem(SHARED_KEY)!)
    shared.jars[JAR].members = [mia, leo, mia2]
    window.localStorage.setItem(SHARED_KEY, JSON.stringify(shared))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    const select = within(screen.getByRole('dialog', { name: 'Add a candy' })).getByLabelText('For') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Nobody', 'Mia (Grape)', 'Leo', 'mia (Berry)'])
  })
})

describe('For picker', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false)
  })
  afterEach(() => vi.restoreAllMocks())

  it('Validates: Requirements 3.2, 3.3 (Add: Nobody first, then the members; the choice is stored on the candy)', async () => {
    seed([chore('t0', 'Existing', { addedBy: mia })])
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    const form = within(screen.getByRole('dialog', { name: 'Add a candy' }))
    const select = form.getByLabelText('For') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Nobody', 'Mia', 'Leo'])
    // Drawn like the other pickers: no browser arrow, the app caret on a wrapper.
    expect(select.parentElement).toHaveClass('add-task-form__select-wrap')
    expect(select.value).toBe('')
    fireEvent.change(form.getByLabelText(/Title|Name/i, { selector: 'input' }), { target: { value: 'Mop' } })
    fireEvent.change(select, { target: { value: leo.id } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(stored().some((c) => c.kind === 'task' && c.title === 'Mop')).toBe(true))
    const mop = stored().find((c) => c.kind === 'task' && c.title === 'Mop')!
    expect(mop.assignedTo).toEqual(leo)
    expect(mop.addedBy).toEqual(mia)
  })

  it('leaves a new candy for nobody by default', async () => {
    seed([chore('t0', 'Existing', { addedBy: mia })])
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    const form = within(screen.getByRole('dialog', { name: 'Add a candy' }))
    fireEvent.change(form.getByLabelText(/Title|Name/i, { selector: 'input' }), { target: { value: 'Sweep' } })
    fireEvent.click(form.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(stored().some((c) => c.kind === 'task' && c.title === 'Sweep')).toBe(true))
    expect(stored().find((c) => c.kind === 'task' && c.title === 'Sweep')!.assignedTo).toBeUndefined()
  })

  it('Validates: Requirement 3.3 (Edit: shows the current choice, changes it, and Nobody clears it)', async () => {
    seed([chore('t2', 'Dishes', { addedBy: mia, assignedTo: leo })])
    render(<App />)
    const open = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Dishes, / }))
      fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
      return within(screen.getByRole('dialog', { name: 'Edit candy' }))
    }
    let form = open()
    const select = form.getByLabelText('For') as HTMLSelectElement
    expect(select.value).toBe(leo.id)
    fireEvent.change(select, { target: { value: mia.id } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(stored().find((c) => c.id === 't2')!.assignedTo).toEqual(mia))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit candy' })).toBeNull())
    form = open()
    fireEvent.change(form.getByLabelText('For'), { target: { value: '' } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(stored().find((c) => c.id === 't2')!.assignedTo).toBeUndefined())
    expect(stored().find((c) => c.id === 't2')!.addedBy).toEqual(mia)
  })

  it('works for a person too', async () => {
    seed([nana])
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: /^Nana, / }))
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
    const form = within(screen.getByRole('dialog', { name: 'Edit candy' }))
    fireEvent.change(form.getByLabelText('For'), { target: { value: mia.id } })
    fireEvent.click(form.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(stored().find((c) => c.id === 'p-nana')!.assignedTo).toEqual(mia))
  })
})
