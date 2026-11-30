import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { SharedCandy } from '../../worker/shared/protocol'
import { DEFAULT_JAR_IDS, DEFAULT_SETTINGS, DEFAULT_STATS, type DataV2 } from '../../src/features/jars/jarTypes'
import { deleteBlocker, sanitizeSharedJars } from '../../src/features/jars/jarRules'
import { appReducer, initialAppState, type AppAction, type AppState } from '../../src/features/tasks/taskReducer'
import { joinData } from '../../src/features/tasks/stateData'
import { DataV2Schema } from '../../src/utils/dataSchema'
import { fromImport, toExport } from '../../src/utils/migrate'
import type { MemberRef } from '../../src/utils/memberSchema'

/** Shared jars: the data model and the reducer. Validates: Requirements 3.1, 3.3, 6.4, 6.5, 8.3 and Property 12 */
const NOW = 1_700_000_000_000
const mia: MemberRef = { id: 'm-mia', name: 'Mia', color: 'grape' }
const leo: MemberRef = { id: 'm-leo', name: 'Leo', color: 'slime' }
const TODOS = DEFAULT_JAR_IDS.todos
const FRIENDS = DEFAULT_JAR_IDS.friends

const run = (state: AppState, ...actions: AppAction[]) => actions.reduce(appReducer, state)

function sharedState(): AppState {
  let s = run(initialAppState, { type: 'CREATE_TASK', payload: { title: 'Take out trash', dueDate: null, monster: 'pumpkin' }, now: NOW, jarId: TODOS })
  s = run(s, {
    type: 'CREATE_PERSON', id: 'p1', jarId: TODOS, now: NOW,
    input: { name: 'Wanda', phone: '', email: '', tags: [], notes: '', rhythm: { n: 7, unit: 'day' }, importantDates: [] },
  })
  return run(s, { type: 'MARK_SHARED', jarId: TODOS, roomId: 'room-1', by: mia })
}

const task = (id: string, over: Partial<Extract<SharedCandy, { kind: 'task' }>> = {}): SharedCandy => ({
  kind: 'task', id, title: 'Water plants', dueDate: null, monster: 'bat', createdAt: NOW, completedAt: null, ...over,
})
const person = (id: string, over: Partial<Extract<SharedCandy, { kind: 'person' }>> = {}): SharedCandy => ({
  kind: 'person', id, monster: 'spider', createdAt: NOW, name: 'Zed', phone: '', email: '', tags: [], notes: '',
  rhythm: { n: 7, unit: 'day' }, importantDates: [], lastContactAt: null, history: [], ...over,
})

describe('MARK_SHARED and stamps', () => {
  it('marks the jar as owned, and stamps every candy in it with the sharer', () => {
    const s = sharedState()
    expect(s.extra.jars.find((j) => j.id === TODOS)?.shared).toEqual({ roomId: 'room-1', role: 'owner' })
    expect(s.tasks[0]!.addedBy).toEqual(mia)
    expect(s.extra.persons[0]!.addedBy).toEqual(mia)
  })

  it('leaves other jars alone, ignores unknown jars and a jar that is already shared', () => {
    const s = sharedState()
    expect(s.extra.jars.find((j) => j.id === FRIENDS)?.shared).toBeUndefined()
    expect(run(s, { type: 'MARK_SHARED', jarId: 'nope', roomId: 'r', by: leo })).toBe(s)
    expect(run(s, { type: 'MARK_SHARED', jarId: TODOS, roomId: 'other', by: leo })).toBe(s)
  })

  it('STAMP_SHARED fills only the missing stamps, and gives the same state when there is nothing to do', () => {
    const s = sharedState()
    expect(run(s, { type: 'STAMP_SHARED', jarId: TODOS, by: leo })).toBe(s)
    const added = run(s, { type: 'CREATE_TASK', payload: { title: 'New', dueDate: null, monster: 'bat' }, now: NOW, jarId: TODOS })
    const stamped = run(added, { type: 'STAMP_SHARED', jarId: TODOS, by: leo })
    expect(stamped.tasks.map((t) => t.addedBy?.name)).toEqual(['Mia', 'Leo'])
  })
})

describe('For (assignedTo)', () => {
  it('Validates: Requirement 3.3 (set on create in a shared jar, ignored in a personal jar, cleared with null)', () => {
    let s = sharedState()
    s = run(s, { type: 'CREATE_TASK', payload: { title: 'Dishes', dueDate: null, monster: 'bat', assignedTo: leo }, now: NOW, jarId: TODOS })
    const dishes = s.tasks.find((t) => t.title === 'Dishes')!
    expect(dishes.assignedTo).toEqual(leo)
    s = run(s, { type: 'CREATE_TASK', payload: { title: 'Mine', dueDate: null, monster: 'bat', assignedTo: leo }, now: NOW, jarId: FRIENDS })
    expect(s.tasks.find((t) => t.title === 'Mine')!.assignedTo).toBeUndefined()
    s = run(s, { type: 'EDIT_TASK', taskId: dishes.id, payload: { title: 'Dishes', dueDate: null, monster: 'bat' } })
    expect(s.tasks.find((t) => t.id === dishes.id)!.assignedTo).toEqual(leo) // undefined leaves it
    s = run(s, { type: 'EDIT_TASK', taskId: dishes.id, payload: { title: 'Dishes', dueDate: null, monster: 'bat', assignedTo: null } })
    expect(s.tasks.find((t) => t.id === dishes.id)!.assignedTo).toBeUndefined()
    s = run(s, { type: 'EDIT_TASK', taskId: dishes.id, payload: { title: 'Dishes', dueDate: null, monster: 'bat', assignedTo: mia } })
    expect(s.tasks.find((t) => t.id === dishes.id)!.assignedTo).toEqual(mia)
  })

  it('works for people too', () => {
    let s = sharedState()
    const input = { name: 'Boris', phone: '', email: '', tags: [], notes: '', rhythm: { n: 7, unit: 'day' as const }, importantDates: [] }
    s = run(s, { type: 'CREATE_PERSON', id: 'p2', jarId: TODOS, now: NOW, input, assignedTo: leo })
    expect(s.extra.persons.find((p) => p.id === 'p2')!.assignedTo).toEqual(leo)
    s = run(s, { type: 'EDIT_PERSON', id: 'p2', input, assignedTo: null })
    expect(s.extra.persons.find((p) => p.id === 'p2')!.assignedTo).toBeUndefined()
  })

  it('moving a candy out of a shared jar drops its bubbles', () => {
    const s = sharedState()
    const id = s.tasks[0]!.id
    const moved = run(s, { type: 'MOVE_CANDY', id, jarId: FRIENDS })
    expect(moved.tasks.find((t) => t.id === id)!.addedBy).toBeUndefined()
    const stays = run(s, { type: 'MOVE_CANDY', id: 'p1', jarId: FRIENDS })
    expect(stays.extra.persons[0]!.addedBy).toBeUndefined()
  })
})

describe('ADD_SHARED_JAR', () => {
  it('adds the jar at the end as a member, and shows it', () => {
    const s = run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j-new', name: 'Family chores', roomId: 'room-9' })
    const jar = s.extra.jars[s.extra.jars.length - 1]!
    expect(jar).toMatchObject({ id: 'j-new', name: 'Family chores', order: 4, shared: { roomId: 'room-9', role: 'member' } })
    expect(s.activeJarId).toBe('j-new')
  })

  it('joining the same room twice shows the jar it already has', () => {
    const once = run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j-new', name: 'Chores', roomId: 'room-9' })
    const twice = run({ ...once, activeJarId: TODOS }, { type: 'ADD_SHARED_JAR', id: 'j-other', name: 'Chores', roomId: 'room-9' })
    expect(twice.extra.jars.filter((j) => j.shared)).toHaveLength(1)
    expect(twice.activeJarId).toBe('j-new')
  })

  it('refuses an empty name', () => {
    expect(run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j', name: '   ', roomId: 'r' })).toBe(initialAppState)
  })
})

describe('APPLY_REMOTE', () => {
  const base = () => run(sharedState(), { type: 'ADD_SHARED_JAR', id: 'j-fam', name: 'Family', roomId: 'room-2' })
  const apply = (s: AppState, upserts: SharedCandy[], removals: string[] = []) =>
    run(s, { type: 'APPLY_REMOTE', jarId: 'j-fam', upserts, removals })

  it('adds new candies to the jar, with their stamps', () => {
    const s = apply(base(), [task('t-remote', { addedBy: leo, assignedTo: mia }), person('p-remote', { addedBy: leo })])
    const data = joinData(s.tasks, s.extra)
    const t = data.candies.find((c) => c.id === 't-remote')!
    expect(t).toMatchObject({ kind: 'task', jarId: 'j-fam', title: 'Water plants', addedBy: leo, assignedTo: mia, isSample: false })
    expect(data.candies.find((c) => c.id === 'p-remote')).toMatchObject({ kind: 'person', jarId: 'j-fam', snoozedUntil: null, isSample: false })
  })

  it('updates what changed and keeps local-only fields (desk position, snooze)', () => {
    let s = apply(base(), [task('t1'), person('p1x', { lastContactAt: 10 })])
    s = run(s, { type: 'SET_DESK_POS', taskId: 't1', pos: { x: 5, y: 6 } })
    s = run(s, { type: 'SNOOZE_PERSON', id: 'p1x', now: NOW })
    expect(s.extra.persons.find((p) => p.id === 'p1x')!.snoozedUntil).not.toBeNull()
    const next = apply(s, [task('t1', { title: 'Renamed', assignedTo: leo }), person('p1x', { lastContactAt: 10, notes: 'new note' })])
    expect(next.tasks.find((t) => t.id === 't1')).toMatchObject({ title: 'Renamed', deskPos: { x: 5, y: 6 }, assignedTo: leo })
    expect(next.extra.persons.find((p) => p.id === 'p1x')).toMatchObject({ notes: 'new note' })
    expect(next.extra.persons.find((p) => p.id === 'p1x')!.snoozedUntil).not.toBeNull()
  })

  it('someone else reaching out clears the snooze, and a cleared stamp is cleared here too', () => {
    let s = apply(base(), [person('p2x', { lastContactAt: 10, assignedTo: leo }), task('t2', { assignedTo: mia })])
    s = run(s, { type: 'SNOOZE_PERSON', id: 'p2x', now: NOW })
    s = apply(s, [person('p2x', { lastContactAt: 99 }), task('t2')])
    expect(s.extra.persons.find((p) => p.id === 'p2x')).toMatchObject({ snoozedUntil: null, lastContactAt: 99 })
    expect(s.extra.persons.find((p) => p.id === 'p2x')!.assignedTo).toBeUndefined()
    expect(s.tasks.find((t) => t.id === 't2')!.assignedTo).toBeUndefined()
  })

  it('a completed task and a Tombstone remove the candy, and clear what pointed at it', () => {
    let s = apply(base(), [task('t3'), task('t4'), person('p3')])
    s = run(s, { type: 'SELECT_TASK', taskId: 't3' })
    s = apply(s, [task('t3', { completedAt: 5 })], ['t4', 'p3'])
    expect(s.tasks.find((t) => t.id === 't3')).toBeUndefined()
    expect(s.tasks.find((t) => t.id === 't4')).toBeUndefined()
    expect(s.extra.persons.find((p) => p.id === 'p3')).toBeUndefined()
    expect(s.selectedTaskId).toBeNull()
    expect(s.extra.taskJarIds['t3']).toBeUndefined()
  })

  it('never touches another jar, and never adds a completed task', () => {
    const s = base()
    const ownId = s.tasks[0]!.id
    const before = apply(s, [task(ownId, { title: 'hijack' })], [ownId, 'p1'])
    expect(before.tasks.find((t) => t.id === ownId)!.title).toBe('Take out trash')
    expect(before.extra.persons.find((p) => p.id === 'p1')).toBeDefined()
    expect(apply(s, [task('done', { completedAt: 3 })]).tasks.find((t) => t.id === 'done')).toBeUndefined()
  })

  it('does nothing for a jar that is not shared, and gives the same state for no change', () => {
    const s = base()
    expect(run(s, { type: 'APPLY_REMOTE', jarId: FRIENDS, upserts: [task('x')], removals: [] })).toBe(s)
    expect(apply(s, [], ['nothing-here'])).toBe(s)
  })

  it('Validates: applying the same records twice gives the same state as once', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('a', 'b', 'c'), { minLength: 1, maxLength: 4 }), (ids) => {
        const records = ids.map((id) => task(id, { title: `T ${id}` }))
        const once = apply(base(), records)
        const twice = apply(once, records)
        expect(joinData(twice.tasks, twice.extra)).toEqual(joinData(once.tasks, once.extra))
      }),
      { numRuns: 50 },
    )
  })
})

describe('leaving, stopping, renaming', () => {
  it('Validates: Requirement 6.4 (UNSHARE_JAR makes the owner jar personal and drops the bubbles, keeping the candies)', () => {
    const s = run(sharedState(), { type: 'UNSHARE_JAR', jarId: TODOS })
    expect(s.extra.jars.find((j) => j.id === TODOS)?.shared).toBeUndefined()
    expect(s.tasks).toHaveLength(1)
    expect(s.tasks[0]!.addedBy).toBeUndefined()
    expect(s.extra.persons[0]!.addedBy).toBeUndefined()
    expect(run(s, { type: 'UNSHARE_JAR', jarId: TODOS })).toBe(s)
  })

  it('Validates: Requirement 6.5 (DROP_SHARED_JAR removes the jar and its candies, and picks another view)', () => {
    let s = run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j-fam', name: 'Family', roomId: 'r' })
    s = run(s, { type: 'APPLY_REMOTE', jarId: 'j-fam', upserts: [task('a'), person('b')], removals: [] })
    s = run(s, { type: 'SELECT_TASK', taskId: 'a' })
    expect(s.activeJarId).toBe('j-fam')
    const out = run(s, { type: 'DROP_SHARED_JAR', jarId: 'j-fam' })
    expect(out.extra.jars.map((j) => j.id)).not.toContain('j-fam')
    expect(out.tasks).toHaveLength(0)
    expect(out.extra.persons).toHaveLength(0)
    expect(out.selectedTaskId).toBeNull()
    expect(out.activeJarId).toBe('all-jars')
    expect(out.extra.jars.map((j) => j.order)).toEqual([0, 1, 2, 3])
  })

  it('SET_SHARED_NAME takes the name as is (even a duplicate) and trims it', () => {
    const s = run(sharedState(), { type: 'SET_SHARED_NAME', jarId: TODOS, name: '  Clients  ' })
    expect(s.extra.jars.find((j) => j.id === TODOS)!.name).toBe('Clients')
    expect(run(s, { type: 'SET_SHARED_NAME', jarId: TODOS, name: '   ' })).toBe(s)
  })

  it('a shared jar cannot be deleted from Manage jars', () => {
    const s = sharedState()
    expect(deleteBlocker(s.extra.jars, [], TODOS)).toBe('Stop sharing it first.')
    const joined = run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j', name: 'Fam', roomId: 'r' })
    expect(deleteBlocker(joined.extra.jars, [], 'j')).toBe('Leave it first.')
  })

  it('Validates: Requirement 8.3 (CLEAR_SAMPLES removes the sample shared jar too)', () => {
    let s = run(initialAppState, { type: 'ADD_SHARED_JAR', id: 'j-sample', name: 'Family chores', roomId: 'sample' })
    s = { ...s, extra: { ...s.extra, jars: s.extra.jars.map((j) => (j.id === 'j-sample' ? { ...j, shared: { roomId: 'sample', role: 'member' as const, sample: true as const } } : j)) } }
    expect(run(s, { type: 'CLEAR_SAMPLES' }).extra.jars.map((j) => j.id)).not.toContain('j-sample')
  })
})

describe('storage and backups', () => {
  const doc = (s: AppState): DataV2 => joinData(s.tasks, s.extra)

  it('Validates: Property 12 (an export drops shared markers, and an import cannot bring one back)', () => {
    const data = doc(sharedState())
    expect(data.jars.some((j) => j.shared)).toBe(true)
    const exported = toExport(data)
    expect(exported).not.toContain('room-1')
    expect(fromImport(exported).jars.some((j) => j.shared)).toBe(false)
    expect(fromImport(JSON.stringify(data)).jars.some((j) => j.shared)).toBe(false)
  })

  it('Validates: Property 12 (a marker without credentials makes the jar personal; the sample keeps its marker)', () => {
    const jars = doc(sharedState()).jars.concat([{ id: 'j-s', name: 'Sample', defaultRhythm: null, order: 9, shared: { roomId: 'sample', role: 'member', sample: true } }])
    expect(sanitizeSharedJars(jars, () => false).map((j) => Boolean(j.shared))).toEqual([false, false, false, false, true])
    expect(sanitizeSharedJars(jars, (id) => id === TODOS).find((j) => j.id === TODOS)?.shared).toBeDefined()
  })

  it('the data schema accepts shared jars and stamped candies, and the round trip keeps the stamps', () => {
    const data = doc(sharedState())
    const parsed = DataV2Schema.parse(data)
    expect(parsed.candies.find((c) => c.id === 'p1')).toMatchObject({ addedBy: mia })
    expect(parsed.jars.find((j) => j.id === TODOS)?.shared).toEqual({ roomId: 'room-1', role: 'owner' })
    expect(DataV2Schema.safeParse({ version: 2, candies: [], jars: [{ id: 'a', name: 'A', defaultRhythm: null, order: 0, shared: { roomId: '', role: 'boss' } }], settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }).success).toBe(false)
  })
})
