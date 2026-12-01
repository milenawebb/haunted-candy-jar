import fc from 'fast-check'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { badgeOf } from './badgeHelpers'
import App from '../../src/App'
import type { Candy } from '../../src/features/candy/candyTypes'
import { stageOf } from '../../src/features/candy/stageOf'
import { deleteBlocker } from '../../src/features/jars/jarRules'
import { DEFAULT_JARS, type Jar } from '../../src/features/jars/jarTypes'
import { sampleCandies } from '../../src/features/people/sampleCandies'
import {
  SAMPLE_MEMBERS,
  SAMPLE_SHARED_JAR_ID,
  sampleSharedCandies,
  sampleSharedJar,
} from '../../src/features/people/sampleShared'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { splitData } from '../../src/features/tasks/stateData'
import { selectDesk } from '../../src/features/desk/selectDesk'
import { DataV2Schema } from '../../src/utils/dataSchema'
import { migrateV1 } from '../../src/utils/migrate'
import { DATA_KEY, SHARED_KEY } from '../../src/utils/persistence'

/** Shared jars: the sample jar "Family chores". Validates: Requirements 8.2, 8.3 */
const people = SAMPLE_MEMBERS.map((m) => m.id)

describe('sampleSharedCandies', () => {
  it('Validates: Requirement 8.2 (3 fake members, Bubbles and For lines, all samples, all Fresh or Dull, valid data)', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date(2020, 0, 1), max: new Date(2040, 11, 31), noInvalidDate: true }), (d) => {
        const now = d.getTime()
        const candies = sampleSharedCandies(now)
        expect(SAMPLE_MEMBERS).toHaveLength(3)
        expect(new Set(SAMPLE_MEMBERS.map((m) => m.color)).size).toBe(3)
        expect(candies.length).toBeGreaterThanOrEqual(4)
        for (const c of candies) {
          expect(c.isSample).toBe(true)
          expect(c.jarId).toBe(SAMPLE_SHARED_JAR_ID)
          expect(people).toContain(c.addedBy?.id)
          if (c.assignedTo) expect(people).toContain(c.assignedTo.id)
          // Nothing here may reach the desk, so the first look of the desk is unchanged.
          expect(['Fresh', 'Dull']).toContain(stageOf(c, now))
        }
        expect(candies.some((c) => c.assignedTo)).toBe(true)
        expect(candies.some((c) => !c.assignedTo)).toBe(true)
        const base = migrateV1([])
        const doc = { ...base, jars: [...base.jars, sampleSharedJar(4)], candies: [...sampleCandies(now), ...candies] }
        expect(DataV2Schema.safeParse(doc).success).toBe(true)
        const ids = doc.candies.map((c) => c.id)
        expect(new Set(ids).size).toBe(ids.length)
        const desk = selectDesk(doc.candies, doc.jars, doc.settings, now)
        expect([...desk.personDesk, ...desk.cursedTasks].every((c) => c.jarId !== SAMPLE_SHARED_JAR_ID)).toBe(true)
      }),
      { numRuns: 100 },
    )
  })

  it('has enough chores that the jar does not look empty (9 chores and Grandma)', () => {
    const candies = sampleSharedCandies(Date.now())
    expect(candies).toHaveLength(10)
    expect(new Set(candies.map((c) => c.id)).size).toBe(10)
  })

  it('has a jar marked as a sample, with a room id no real room can have', () => {
    const jar = sampleSharedJar(4)
    expect(jar.name).toBe('Family chores')
    expect(jar.shared).toEqual({ roomId: 'sample', role: 'member', sample: true })
    // Real room ids are 22 characters.
    expect(jar.shared!.roomId).not.toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('cannot be deleted by hand, and says how to clear it', () => {
    const jars: Jar[] = [...DEFAULT_JARS.map((j) => ({ ...j })), sampleSharedJar(4)]
    expect(deleteBlocker(jars, [], SAMPLE_SHARED_JAR_ID)).toContain('Start my own jar')
  })
})

describe('CLEAR_SAMPLES and the sample shared jar', () => {
  const now = Date.now()
  const start = () => {
    const base = migrateV1([])
    const { tasks, extra } = splitData({ ...base, jars: [...base.jars, sampleSharedJar(4)], candies: [...sampleCandies(now), ...sampleSharedCandies(now)] })
    return { ...initialAppState, tasks, extra }
  }

  it('Validates: Requirement 8.3 (removes the jar and every candy in it)', () => {
    const next = appReducer(start(), { type: 'CLEAR_SAMPLES' })
    expect(next.extra.jars.map((j) => j.id)).toEqual(DEFAULT_JARS.map((j) => j.id))
    expect(next.tasks).toEqual([])
    expect(next.extra.persons).toEqual([])
    expect(Object.keys(next.extra.taskJarIds)).toEqual([])
  })

  it('keeps a candy the user added to the sample jar, in the first jar that stays, without Bubbles', () => {
    let s = start()
    s = appReducer(s, { type: 'CREATE_TASK', payload: { title: 'Mine', dueDate: null, monster: 'bat', assignedTo: SAMPLE_MEMBERS[0]! }, now, jarId: SAMPLE_SHARED_JAR_ID })
    const mine = s.tasks.find((t) => t.title === 'Mine')!
    expect(s.extra.taskJarIds[mine.id]).toBe(SAMPLE_SHARED_JAR_ID)
    const next = appReducer(s, { type: 'CLEAR_SAMPLES' })
    const kept = next.tasks.find((t) => t.title === 'Mine')!
    expect(next.tasks).toHaveLength(1)
    expect(next.extra.taskJarIds[kept.id]).toBe(DEFAULT_JARS[0]!.id)
    expect(kept.assignedTo).toBeUndefined()
    expect(kept.addedBy).toBeUndefined()
    expect(next.extra.jars.map((j) => j.id)).not.toContain(SAMPLE_SHARED_JAR_ID)
  })

  it('does nothing extra when there is no sample jar', () => {
    const s = appReducer(initialAppState, { type: 'CREATE_TASK', payload: { title: 'Mine', dueDate: null, monster: 'bat' }, now })
    const next = appReducer(s, { type: 'CLEAR_SAMPLES' })
    expect(next.tasks).toHaveLength(1)
  })
})

describe('the first visit', () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    fetchSpy = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchSpy)
    const sockets = vi.fn()
    vi.stubGlobal('WebSocket', sockets)
  })
  afterEach(() => vi.unstubAllGlobals())

  const group = () => within(screen.getByRole('group', { name: 'Show jar' }))

  it('Validates: Requirement 8.2 (shows Family chores with the shared icon, Bubbles and the menu lines, and never contacts the server)', async () => {
    render(<App />)
    const tab = group().getByRole('button', { name: /Family chores/ })
    expect(within(tab).getByTestId('shared-mark')).toBeInTheDocument()
    fireEvent.click(tab)
    const dishes = await screen.findByRole('button', { name: /^Take out the cobweb bins, .*added by Mina, for Otis$/ })
    expect(badgeOf(dishes)).toHaveAttribute('data-initial', 'O')
    fireEvent.click(dishes)
    const menu = within(screen.getByTestId('context-menu'))
    expect(menu.getByText('Added by Mina')).toBeInTheDocument()
    expect(menu.getByText('For Otis')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    // Nothing was sent, and there are no room credentials.
    await new Promise((r) => setTimeout(r, 30))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(WebSocket).not.toHaveBeenCalled()
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
  })

  it('offers the sample members in the For picker, and no share button works on the sample', async () => {
    render(<App />)
    fireEvent.click(group().getByRole('button', { name: /Family chores/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    const form = within(screen.getByRole('dialog', { name: 'Add a candy' }))
    const select = form.getByLabelText('For') as HTMLSelectElement
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(['Nobody', 'Mina', 'Otis', 'Pearl'])
    fireEvent.click(form.getByRole('button', { name: 'Cancel' }))
    fireEvent.click(group().getByRole('button', { name: 'Jar options' }))
    const panel = within(screen.getByRole('dialog', { name: 'Family chores' }))
    expect(panel.getByText(/sample shared jar/)).toBeInTheDocument()
    expect(panel.queryByRole('button', { name: 'Share this jar' })).toBeNull()
    expect(panel.getAllByRole('listitem')).toHaveLength(3)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('Validates: Requirement 8.3 ("Start my own jar" removes the sample jar with the other samples)', async () => {
    render(<App />)
    expect(group().getByRole('button', { name: /Family chores/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Start my own jar' }))
    expect(group().queryByRole('button', { name: /Family chores/ })).toBeNull()
    const saved = JSON.parse(window.localStorage.getItem(DATA_KEY)!) as { jars: Jar[]; candies: Candy[] }
    expect(saved.jars.some((j) => j.shared)).toBe(false)
    expect(saved.candies).toEqual([])
  })
})
