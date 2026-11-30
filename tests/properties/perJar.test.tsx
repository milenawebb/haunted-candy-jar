import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { JarPile } from '../../src/features/jar/JarPile'
import { JarSwitcher } from '../../src/features/jars/JarSwitcher'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { Candy, PersonCandy, TaskCandy } from '../../src/features/candy/candyTypes'
import { TaskStoreProvider, useTaskStore, type TaskStore } from '../../src/features/tasks/taskStore'
import { AnnounceProvider, useAnnounce } from '../../src/features/undo/announce'
import { DATA_KEY } from '../../src/utils/persistence'
import { JAR_CAPACITY } from '../../src/features/jar/jarGeometry'

/** Per-jar view: one jar at a time, desk from every jar, silent switches. Validates: Requirements 6.7, 6.8, 6.9 */
const NOW = new Date(2025, 9, 31, 15, 30).getTime()
const DAY = 86_400_000

const task = (i: number, jarId: string, over: Partial<TaskCandy> = {}): TaskCandy => ({
  kind: 'task', id: `t-${jarId}-${i}`, title: `Task ${i}`, dueDate: null, monster: 'pumpkin', isSample: false,
  createdAt: NOW - DAY - i, completedAt: null, jarId, ...over,
})
const person = (id: string, jarId: string, contactAgoDays: number): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: NOW - 400 * DAY, jarId, isSample: false, name: id, phone: '',
  email: '', tags: [], notes: '', rhythm: { n: 10, unit: 'day' }, importantDates: [],
  lastContactAt: NOW - contactAgoDays * DAY, snoozedUntil: null, history: [],
})

function seed(candies: Candy[]) {
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
}

let store: TaskStore
let announced = ''
function Probe() {
  store = useTaskStore()
  announced = useAnnounce().message
  return null
}
function setup() {
  const onLidOpen = vi.fn()
  render(
    <TaskStoreProvider>
      <AnnounceProvider>
        <Probe />
        <JarSwitcher onManage={() => {}} />
        <JarPile onLidOpen={onLidOpen} />
      </AnnounceProvider>
    </TaskStoreProvider>,
  )
  return { onLidOpen }
}
const shown = () =>
  screen.getAllByTestId('jar-pile-candy').map((g) => ({
    id: g.querySelector('[data-testid="candy-item"]')!.getAttribute('data-task-id')!,
    zone: g.getAttribute('data-zone'),
  }))
const tab = (name: string) => within(screen.getByRole('group', { name: 'Show jar' })).getByRole('button', { name })
const tick = (ms: number) => {
  for (let t = 0; t < ms; t += 50) act(() => void vi.advanceTimersByTime(50))
}

describe('per-jar view', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
    vi.setSystemTime(NOW)
  })
  afterEach(() => vi.useRealTimers())

  it('Validates: Requirements 6.7, 6.8 (the jar shows only its candies; the desk shows only the shown jar\'s due Persons, and All jars shows every jar\'s)', () => {
    seed([
      task(1, 'jar-todos'),
      task(2, 'jar-todos'),
      person('fresh-friend', 'jar-friends', 1),
      person('due-client', 'jar-clients', 13),
    ])
    window.localStorage.setItem('hcj_active_jar', 'jar-todos')
    setup()
    expect(shown().filter((c) => c.zone === 'jar').map((c) => c.id).sort()).toEqual(['t-jar-todos-1', 't-jar-todos-2'])
    // A due client in another jar does not sit on the To-dos desk.
    expect(shown().filter((c) => c.zone === 'desk').map((c) => c.id)).toEqual([])
    fireEvent.click(tab('Friends'))
    expect(shown().filter((c) => c.zone === 'jar').map((c) => c.id)).toEqual(['fresh-friend'])
    expect(shown().filter((c) => c.zone === 'desk').map((c) => c.id)).toEqual([])
    fireEvent.click(tab('Clients'))
    expect(shown().filter((c) => c.zone === 'desk').map((c) => c.id)).toEqual(['due-client'])
    fireEvent.click(tab('All jars'))
    expect(shown().filter((c) => c.zone === 'desk').map((c) => c.id)).toEqual(['due-client'])
  })

  it('Validates: Requirement 6.7 (switching jars opens no lid and announces nothing)', () => {
    seed([task(1, 'jar-todos'), person('p', 'jar-friends', 1), person('q', 'jar-clients', 13)])
    const { onLidOpen } = setup()
    for (const name of ['Friends', 'To-dos', 'Clients', 'Leads', 'Friends']) {
      fireEvent.click(tab(name))
      tick(200)
    }
    tick(3000)
    expect(onLidOpen).not.toHaveBeenCalled()
    expect(announced).toBe('')
    for (const g of screen.getAllByTestId('jar-pile-candy')) {
      expect(g.getAttribute('class')).not.toMatch(/--drop|--hop|--fade/)
    }
  })

  it('Validates: Requirement 6.9 (each jar has its own capacity of 40)', () => {
    const many = Array.from({ length: JAR_CAPACITY + 2 }, (_, i) => task(i, 'jar-todos'))
    seed([...many, task(1, 'jar-leads')])
    window.localStorage.setItem('hcj_active_jar', 'jar-todos')
    setup()
    expect(shown().filter((c) => c.zone === 'jar')).toHaveLength(JAR_CAPACITY)
    expect(shown().filter((c) => c.zone === 'desk')).toHaveLength(2)
    fireEvent.click(tab('Leads'))
    // The To-dos overflow belongs to To-dos and is not on this desk.
    expect(shown()).toEqual([{ id: 't-jar-leads-1', zone: 'jar' }])
  })

  it('Validates: All jars view (every jar together, with one capacity of 40 for the view)', () => {
    const half = JAR_CAPACITY / 2 + 1
    seed([
      ...Array.from({ length: half }, (_, i) => task(i, 'jar-todos')),
      ...Array.from({ length: half }, (_, i) => task(i, 'jar-leads')),
    ])
    setup()
    expect(tab('All jars')).toHaveAttribute('aria-pressed', 'true')
    expect(shown().filter((c) => c.zone === 'jar')).toHaveLength(JAR_CAPACITY)
    expect(shown().filter((c) => c.zone === 'desk')).toHaveLength(2)
    fireEvent.click(tab('Leads'))
    expect(shown().filter((c) => c.zone === 'jar')).toHaveLength(half)
  })
  it('a new task lands in the shown jar and drops in with the lid', () => {
    seed([task(1, 'jar-friends')])
    const { onLidOpen } = setup()
    fireEvent.click(tab('Leads'))
    act(() => store.dispatch({ type: 'CREATE_TASK', payload: { title: 'Brew', dueDate: null, monster: null }, now: NOW }))
    expect(onLidOpen).toHaveBeenCalledTimes(1)
    const t = store.state.tasks.find((x) => x.title === 'Brew')!
    expect(store.state.extra.taskJarIds[t.id]).toBe('jar-leads')
  })

  it('adding to another jar opens no lid and says where it went', () => {
    seed([task(1, 'jar-todos')])
    window.localStorage.setItem('hcj_active_jar', 'jar-todos')
    const { onLidOpen } = setup()
    act(() =>
      store.dispatch({
        type: 'CREATE_PERSON',
        id: 'new-p',
        jarId: 'jar-friends',
        input: { name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [] },
        now: NOW,
      }),
    )
    expect(onLidOpen).not.toHaveBeenCalled()
    expect(announced).toBe('Added to the Friends jar')
  })
})
