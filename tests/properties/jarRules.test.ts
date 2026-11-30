import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  JAR_NAME_MAX,
  createJar,
  deleteBlocker,
  deleteJar,
  jarsInOrder,
  moveJar,
  renameJar,
  reorderJars,
  isInShownJar,
  resolveActiveJar,
  setJarRhythm,
  validateJarName,
} from '../../src/features/jars/jarRules'
import { ALL_JARS_ID, DEFAULT_JARS, type Jar } from '../../src/features/jars/jarTypes'
import { appReducer, initialAppState, type AppState } from '../../src/features/tasks/taskReducer'
import { joinData } from '../../src/features/tasks/stateData'
import type { PersonCandy } from '../../src/features/people/personTypes'
import type { Task } from '../../src/features/tasks/taskTypes'

/** Property 19: Jar rules. Validates: Requirements 6.1, 6.2, 6.3, 6.4, 6.5, 6.6 */

const fresh = (): Jar[] => DEFAULT_JARS.map((j) => ({ ...j }))

type Op =
  | { kind: 'create'; name: string }
  | { kind: 'rename'; at: number; name: string }
  | { kind: 'delete'; at: number; moveTo: number | null }
  | { kind: 'move'; at: number; delta: -1 | 1 }
  | { kind: 'reorder'; seed: number }

const nameArb = fc.oneof(
  fc.constantFrom('Clients', 'clients', ' LEADS ', 'Friends', 'Ghosts', 'ghosts', '', '   ', 'x'.repeat(31), 'Bats'),
  fc.string({ maxLength: 34 }),
)
const opArb: fc.Arbitrary<Op> = fc.oneof(
  fc.record({ kind: fc.constant('create' as const), name: nameArb }),
  fc.record({ kind: fc.constant('rename' as const), at: fc.nat(8), name: nameArb }),
  fc.record({ kind: fc.constant('delete' as const), at: fc.nat(8), moveTo: fc.option(fc.nat(8), { nil: null }) }),
  fc.record({ kind: fc.constant('move' as const), at: fc.nat(8), delta: fc.constantFrom(-1 as const, 1 as const) }),
  fc.record({ kind: fc.constant('reorder' as const), seed: fc.integer() }),
)

/** Candies (only their jar matters): a few in the first two default jars. */
const candies = [{ jarId: 'jar-clients' }, { jarId: 'jar-clients' }, { jarId: 'jar-leads' }]

function shuffle<T>(xs: T[], seed: number): T[] {
  const out = xs.slice()
  let s = seed | 0
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) | 0
    const j = Math.abs(s) % (i + 1)
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

describe('Property 19: Jar rules', () => {
  it('Validates: Requirements 6.3, 6.4, 6.5, 6.6 (any sequence keeps names valid and unique, order dense, one jar at least, full jars undeletable)', () => {
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 25 }), (ops) => {
        let jars = fresh()
        let held = candies.slice()
        let n = 0
        for (const op of ops) {
          const ordered = jarsInOrder(jars)
          const pick = (i: number) => ordered[i % ordered.length]!.id
          if (op.kind === 'create') {
            const r = createJar(jars, { id: `jar-new-${n++}`, name: op.name, defaultRhythm: null })
            expect(r.ok).toBe(validateJarName(op.name, jars).ok)
            if (r.ok) jars = r.jars
          } else if (op.kind === 'rename') {
            const id = pick(op.at)
            const r = renameJar(jars, id, op.name)
            if (r.ok) jars = r.jars
          } else if (op.kind === 'delete') {
            const id = pick(op.at)
            const moveTo = op.moveTo === null ? undefined : pick(op.moveTo)
            const nonEmpty = held.some((c) => c.jarId === id)
            const r = deleteJar(jars, held, id, moveTo)
            if (jars.length === 1) expect(r.ok).toBe(false)
            if (nonEmpty && moveTo === undefined) expect(r.ok).toBe(false)
            if (moveTo === id) expect(r.ok).toBe(false)
            if (r.ok) {
              held = held.map((c) => (c.jarId === id ? { jarId: moveTo! } : c))
              jars = r.jars
            }
          } else if (op.kind === 'move') {
            const r = moveJar(jars, pick(op.at), op.delta)
            expect(r.ok).toBe(true)
            if (r.ok) jars = r.jars
          } else {
            const ids = shuffle(jarsInOrder(jars).map((j) => j.id), op.seed)
            const r = reorderJars(jars, ids)
            expect(r.ok).toBe(true)
            if (r.ok) {
              expect(jarsInOrder(r.jars).map((j) => j.id)).toEqual(ids)
              jars = r.jars
            }
          }
          // Invariants after every step.
          expect(jars.length).toBeGreaterThanOrEqual(1)
          const names = jars.map((j) => j.name.toLowerCase())
          expect(new Set(names).size).toBe(names.length)
          for (const j of jars) {
            expect(j.name).toBe(j.name.trim())
            expect(j.name.length).toBeGreaterThanOrEqual(1)
            expect(j.name.length).toBeLessThanOrEqual(JAR_NAME_MAX)
          }
          expect(jars.map((j) => j.order).sort((a, b) => a - b)).toEqual(jars.map((_, i) => i))
          // No candy is ever left in a jar that is gone.
          for (const c of held) expect(jars.some((j) => j.id === c.jarId)).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })

  it('Validates: Requirement 6.3 (empty, too long and duplicate names, ignoring case)', () => {
    const jars = fresh()
    expect(validateJarName('', jars).ok).toBe(false)
    expect(validateJarName('   ', jars).ok).toBe(false)
    expect(validateJarName('x'.repeat(31), jars).ok).toBe(false)
    expect(validateJarName('x'.repeat(30), jars).ok).toBe(true)
    expect(validateJarName('cLiEnTs', jars).ok).toBe(false)
    // Renaming a jar to its own name in another case is fine.
    expect(validateJarName('CLIENTS', jars, 'jar-clients')).toEqual({ ok: true, value: 'CLIENTS' })
  })

  it('Validates: Requirement 6.4 (rename and default Rhythm)', () => {
    const r = setJarRhythm(fresh(), 'jar-todos', { n: 2, unit: 'week' })
    expect(r.ok && r.jars.find((j) => j.id === 'jar-todos')!.defaultRhythm).toEqual({ n: 2, unit: 'week' })
    expect(setJarRhythm(fresh(), 'jar-todos', { n: 0, unit: 'week' }).ok).toBe(false)
    const n = renameJar(fresh(), 'jar-leads', '  Prospects ')
    expect(n.ok && n.jars.find((j) => j.id === 'jar-leads')!.name).toBe('Prospects')
  })

  it('Validates: Requirement 6.5 (delete reasons)', () => {
    expect(deleteBlocker(fresh(), candies, 'jar-clients')).toBe('Move its 2 candies to another jar first.')
    expect(deleteBlocker(fresh(), candies, 'jar-leads')).toBe('Move its candy to another jar first.')
    expect(deleteBlocker(fresh(), candies, 'jar-friends')).toBeNull()
    expect(deleteBlocker(fresh(), candies, 'jar-clients', 'jar-friends')).toBeNull()
    expect(deleteBlocker([fresh()[0]!], [], 'jar-clients')).toBe('Keep at least one jar.')
  })

  it('resolveActiveJar prefers the saved jar, then the first jar with candies', () => {
    expect(resolveActiveJar(fresh(), candies, 'jar-friends')).toBe('jar-friends')
    expect(resolveActiveJar(fresh(), [{ jarId: 'jar-todos' }], 'gone')).toBe('jar-todos')
    expect(resolveActiveJar(fresh(), [], null)).toBe('jar-clients')
    expect(resolveActiveJar([], [], null)).toBeNull()
  })
  it('Validates: All jars view (it is kept as a choice and every candy is in it)', () => {
    expect(resolveActiveJar(fresh(), candies, ALL_JARS_ID)).toBe(ALL_JARS_ID)
    expect(resolveActiveJar([], [], ALL_JARS_ID)).toBeNull()
    fc.assert(
      fc.property(fc.string(), fc.option(fc.string(), { nil: null }), (jarId, shown) => {
        expect(isInShownJar(jarId, ALL_JARS_ID)).toBe(true)
        expect(isInShownJar(jarId, shown)).toBe(shown === ALL_JARS_ID || jarId === shown)
      }),
      { numRuns: 100 },
    )
  })
  it('Validates: All jars view (the reducer accepts it and keeps it through a delete of another jar)', () => {
    const s: AppState = { ...initialAppState, activeJarId: 'jar-leads' }
    const all = appReducer(s, { type: 'SET_ACTIVE_JAR', id: ALL_JARS_ID })
    expect(all.activeJarId).toBe(ALL_JARS_ID)
    expect(appReducer(all, { type: 'SET_ACTIVE_JAR', id: 'nope' })).toBe(all)
    const after = appReducer(all, { type: 'DELETE_JAR', id: 'jar-friends' })
    expect(after.activeJarId).toBe(ALL_JARS_ID)
  })
})

describe('jar reducer actions', () => {
  const task: Task = { id: 't1', title: 'Carve', dueDate: null, monster: 'pumpkin', isSample: false, createdAt: 1, completedAt: null }
  const person = {
    kind: 'person', id: 'p1', monster: 'bat', createdAt: 1, jarId: 'jar-leads', isSample: false, name: 'Mina',
    phone: '', email: '', tags: [], notes: '', rhythm: { n: 2, unit: 'week' }, importantDates: [],
    lastContactAt: null, snoozedUntil: null, history: [],
  } as PersonCandy
  const start: AppState = {
    ...initialAppState,
    tasks: [task],
    extra: { ...initialAppState.extra, persons: [person], taskJarIds: { t1: 'jar-todos' } },
  }

  it('Validates: Requirements 6.1, 6.2 (the default jars and Rhythms)', () => {
    expect(jarsInOrder(initialAppState.extra.jars).map((j) => [j.name, j.defaultRhythm])).toEqual([
      ['Clients', { n: 30, unit: 'day' }],
      ['Leads', { n: 14, unit: 'day' }],
      ['Friends', { n: 60, unit: 'day' }],
      ['To-dos', null],
    ])
  })

  it('Validates: Requirement 6.5 (DELETE_JAR refuses a full jar, and moves candies with a target)', () => {
    expect(appReducer(start, { type: 'DELETE_JAR', id: 'jar-leads' })).toBe(start)
    const moved = appReducer({ ...start, activeJarId: 'jar-leads' }, { type: 'DELETE_JAR', id: 'jar-leads', moveTo: 'jar-friends' })
    expect(moved.extra.jars.some((j) => j.id === 'jar-leads')).toBe(false)
    expect(moved.extra.persons[0]!.jarId).toBe('jar-friends')
    expect(moved.activeJarId).toBe('jar-friends')
    const todos = appReducer(start, { type: 'DELETE_JAR', id: 'jar-todos', moveTo: 'jar-clients' })
    expect(joinData(todos.tasks, todos.extra).candies.find((c) => c.id === 't1')!.jarId).toBe('jar-clients')
    // An empty jar goes without a target.
    expect(appReducer(start, { type: 'DELETE_JAR', id: 'jar-friends' }).extra.jars).toHaveLength(3)
  })

  it('CREATE_JAR, RENAME_JAR, REORDER_JARS, SET_ACTIVE_JAR', () => {
    let s = appReducer(start, { type: 'CREATE_JAR', id: 'jar-x', name: 'Ghosts', defaultRhythm: { n: 7, unit: 'day' } })
    expect(jarsInOrder(s.extra.jars)[4]).toMatchObject({ id: 'jar-x', name: 'Ghosts', order: 4 })
    expect(appReducer(s, { type: 'CREATE_JAR', id: 'jar-y', name: 'ghosts', defaultRhythm: null })).toBe(s)
    s = appReducer(s, { type: 'RENAME_JAR', id: 'jar-x', name: 'Spirits' })
    expect(s.extra.jars.find((j) => j.id === 'jar-x')!.name).toBe('Spirits')
    s = appReducer(s, { type: 'REORDER_JARS', ids: ['jar-x', 'jar-todos', 'jar-friends', 'jar-leads', 'jar-clients'] })
    expect(jarsInOrder(s.extra.jars)[0]!.id).toBe('jar-x')
    expect(appReducer(s, { type: 'REORDER_JARS', ids: ['jar-x'] })).toBe(s)
    const sel = { ...s, selectedTaskId: 't1' }
    const active = appReducer(sel, { type: 'SET_ACTIVE_JAR', id: 'jar-friends' })
    expect(active.activeJarId).toBe('jar-friends')
    expect(active.selectedTaskId).toBeNull()
    expect(appReducer(sel, { type: 'SET_ACTIVE_JAR', id: 'nope' })).toBe(sel)
  })
})
