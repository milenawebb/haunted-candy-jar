import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  appReducer,
  initialAppState,
  type AppAction,
  type AppState,
} from '../../src/features/tasks/taskReducer'
import { stageOf } from '../../src/features/candy/stageOf'
import { decayFunction } from '../../src/features/tasks/decayFunction'
import { HISTORY_LIMIT, newestLogged, recomputeLast } from '../../src/features/people/personHistory'
import type {
  ContactEntry,
  ContactType,
  PersonCandy,
  PersonInput,
} from '../../src/features/people/personTypes'
import type { Task } from '../../src/features/tasks/taskTypes'
import { MONSTER_KINDS } from '../../src/utils/monsterKind'

const NUM_RUNS = 100
const DAY = 86_400_000
const T0 = 1_700_000_000_000

const personInput: PersonInput = {
  name: 'Mina Moonbeam',
  phone: '',
  email: '',
  tags: [],
  notes: '',
  rhythm: { n: 7, unit: 'day' },
  importantDates: [],
}

const typeArb = fc.constantFrom<ContactType>('call', 'text', 'email', 'other', 'note')
const loggedTypeArb = fc.constantFrom<Exclude<ContactType, 'note'>>('call', 'text', 'email', 'other')

/** A Person with up to 60 history entries (oldest first, increasing times) and a consistent Last_Contact. */
const personArb: fc.Arbitrary<PersonCandy> = fc
  .record({
    gaps: fc.array(fc.integer({ min: 1, max: 3 * DAY }), { minLength: 0, maxLength: 60 }),
    types: fc.array(typeArb, { minLength: 60, maxLength: 60 }),
    rhythmN: fc.integer({ min: 1, max: 60 }),
    unit: fc.constantFrom<'day' | 'week' | 'month'>('day', 'week', 'month'),
    snoozed: fc.boolean(),
    monster: fc.constantFrom(...MONSTER_KINDS),
  })
  .map(({ gaps, types, rhythmN, unit, snoozed, monster }) => {
    let at = T0
    const history: ContactEntry[] = gaps.map((g, i) => {
      at += g
      const type = types[i] ?? 'other'
      return type === 'note'
        ? { id: `e${i}`, at, type, note: `n${i}` }
        : { id: `e${i}`, at, type }
    })
    return {
      kind: 'person' as const,
      id: 'p1',
      monster,
      createdAt: T0 - DAY,
      jarId: 'jar-friends',
      isSample: false,
      name: 'Mina Moonbeam',
      phone: '',
      email: '',
      tags: [],
      notes: '',
      rhythm: { n: rhythmN, unit },
      importantDates: [],
      lastContactAt: recomputeLast(history),
      snoozedUntil: snoozed ? at + DAY : null,
      history,
    }
  })

function stateWith(person: PersonCandy, over: Partial<AppState> = {}): AppState {
  return {
    ...initialAppState,
    ...over,
    extra: { ...initialAppState.extra, persons: [person] },
  }
}

const personOf = (s: AppState): PersonCandy => {
  const p = s.extra.persons[0]
  if (!p) throw new Error('person missing')
  return p
}

const lastEnd = (p: PersonCandy): number => p.history[p.history.length - 1]?.at ?? T0

describe('person reducer', () => {
  // Feature: haunted-contacts, Property 5: Reached out resets and undo restores
  it('Property 5: LOG_CONTACT resets to Fresh, keeps the jar, and UNDO restores everything. Validates: Requirements 4.4, 4.5, 4.7', () => {
    fc.assert(
      fc.property(
        personArb,
        loggedTypeArb,
        fc.option(fc.string({ maxLength: 40 }), { nil: undefined }),
        fc.integer({ min: 0, max: 400 * DAY }),
        (person, contactType, note, delta) => {
          const now = lastEnd(person) + delta
          const before = stateWith(person)
          const after = appReducer(before, {
            type: 'LOG_CONTACT',
            id: person.id,
            entryId: 'new-entry',
            contactType,
            note,
            now,
          })
          const p = personOf(after)
          expect(after.extra.persons).toHaveLength(1)
          expect(stageOf(p, now)).toBe('Fresh')
          expect(p.lastContactAt).toBe(now)
          expect(p.jarId).toBe(person.jarId)
          expect(p.snoozedUntil).toBeNull()
          expect(p.history).toHaveLength(Math.min(person.history.length + 1, HISTORY_LIMIT))
          expect(p.history.some((e) => e.id === 'new-entry' && e.at === now)).toBe(true)
          expect(after.pendingUndo?.action).toBe('contact')
          expect(after.extra.stats.lastContactDay).not.toBeNull()

          const restored = appReducer(after, { type: 'UNDO' })
          expect(restored.extra).toEqual(before.extra)
          expect(restored.pendingUndo).toBeNull()
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })

  it('Property 5: a Reached out is not counted in stats at fast Haunt Speed, and UNDO_EXPIRED commits', () => {
    const person = fc.sample(personArb, 1)[0] as PersonCandy
    const before = stateWith(person, { hauntSpeed: 60 })
    const after = appReducer(before, {
      type: 'LOG_CONTACT',
      id: person.id,
      entryId: 'x',
      contactType: 'call',
      now: lastEnd(person) + 1,
    })
    expect(after.extra.stats).toEqual(before.extra.stats)
    const committed = appReducer(after, { type: 'UNDO_EXPIRED' })
    expect(committed.pendingUndo).toBeNull()
    expect(personOf(committed).lastContactAt).toBe(lastEnd(person) + 1)
  })

  it('DELETE_PERSON then UNDO restores the exact persons list', () => {
    fc.assert(
      fc.property(personArb, (person) => {
        const before = stateWith(person)
        const after = appReducer(before, { type: 'DELETE_PERSON', id: person.id })
        expect(after.extra.persons).toHaveLength(0)
        expect(after.pendingUndo?.action).toBe('delete-person')
        expect(appReducer(after, { type: 'UNDO' }).extra).toEqual(before.extra)
      }),
      { numRuns: NUM_RUNS },
    )
  })

  it('CREATE_PERSON makes a Fresh Person from the payload id and EDIT_PERSON keeps history', () => {
    const created = appReducer(initialAppState, {
      type: 'CREATE_PERSON',
      id: 'p-new',
      input: personInput,
      jarId: 'jar-friends',
      now: T0,
    })
    const p = personOf(created)
    expect(p.id).toBe('p-new')
    expect(stageOf(p, T0)).toBe('Fresh')
    expect(appReducer(initialAppState, { type: 'CREATE_PERSON', id: 'x', input: { ...personInput, name: ' ' }, jarId: 'jar-friends', now: T0 })).toBe(initialAppState)
    const logged = appReducer(created, { type: 'LOG_CONTACT', id: 'p-new', entryId: 'e', contactType: 'call', now: T0 + 1 })
    const edited = appReducer(logged, { type: 'EDIT_PERSON', id: 'p-new', input: { ...personInput, name: 'Mina M' } })
    expect(personOf(edited).name).toBe('Mina M')
    expect(personOf(edited).history).toEqual(personOf(logged).history)
  })

  // Feature: haunted-contacts, Property 6: History deletion recomputes last contact
  it('Property 6: deleting an entry recomputes Last_Contact only when it was the newest logged contact. Validates: Requirements 4.9, 4.10', () => {
    fc.assert(
      fc.property(
        personArb.filter((p) => p.history.length > 0),
        fc.nat(),
        (person, pick) => {
          const target = person.history[pick % person.history.length] as ContactEntry
          const wasNewest = newestLogged(person.history)?.id === target.id
          const after = personOf(
            appReducer(stateWith(person), {
              type: 'DELETE_HISTORY_ENTRY',
              id: person.id,
              entryId: target.id,
            }),
          )
          const remaining = person.history.filter((e) => e.id !== target.id)
          expect(after.history).toEqual(remaining)
          if (wasNewest) expect(after.lastContactAt).toBe(recomputeLast(remaining))
          else expect(after.lastContactAt).toBe(person.lastContactAt)
          // The stage is derived from the new Last_Contact.
          const now = lastEnd(person) + DAY
          expect(stageOf(after, now)).toBe(stageOf({ ...person, lastContactAt: after.lastContactAt }, now))
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })

  it('EDIT_ENTRY changes only the note text', () => {
    const base = fc.sample(personArb.filter((p) => p.history.length > 0), 1)[0] as PersonCandy
    const target = base.history[0] as ContactEntry
    const after = personOf(
      appReducer(stateWith(base), { type: 'EDIT_ENTRY', id: base.id, entryId: target.id, note: ' hello ' }),
    )
    expect(after.history[0]).toEqual({ ...target, note: 'hello' })
    expect(after.lastContactAt).toBe(base.lastContactAt)
  })

  // Feature: haunted-contacts, Property 24: Existing properties still hold
  it('Property 24: Task actions leave Persons and stats alone, and Tasks decay as before. Validates: Requirements 1.3, 3.8, 14.1', () => {
    const taskArb: fc.Arbitrary<Task> = fc.record({
      id: fc.constant('t1'),
      title: fc.constant('Brew'),
      dueDate: fc.option(fc.integer({ min: 0, max: 4_000_000_000_000 }), { nil: null }),
      monster: fc.constantFrom(...MONSTER_KINDS),
      isSample: fc.boolean(),
      createdAt: fc.integer({ min: 0, max: 4_000_000_000_000 }),
      completedAt: fc.constant(null),
    })
    fc.assert(
      fc.property(
        taskArb,
        personArb,
        fc.integer({ min: 0, max: 4_000_000_000_000 }),
        fc.boolean(),
        (task, person, now, complete) => {
          const before: AppState = { ...stateWith(person), tasks: [task] }
          const action: AppAction = complete
            ? { type: 'COMPLETE_TASK', taskId: 't1', now }
            : { type: 'DELETE_TASK', taskId: 't1' }
          const after = appReducer(before, action)
          expect(after.extra).toBe(before.extra)
          expect(after.pendingUndo && 'task' in after.pendingUndo).toBe(true)
          expect(appReducer(after, { type: 'UNDO' }).tasks).toEqual([task])
          expect(stageOf(task, now)).toBe(decayFunction(task, now))
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })

  // Feature: haunted-contacts, Property 25: History is bounded and trimming keeps last contact
  it('Property 25: history stays at 50 or fewer, drops the oldest, and keeps Last_Contact. Validates: Requirements 4.12, 12.9', () => {
    fc.assert(
      fc.property(
        personArb,
        fc.array(fc.tuple(fc.boolean(), fc.integer({ min: 1, max: DAY })), { minLength: 1, maxLength: 70 }),
        (person, steps) => {
          let state = stateWith(person)
          let now = lastEnd(person)
          steps.forEach(([isLog, gap], i) => {
            now += gap
            const prev = personOf(state)
            const entryId = `n${i}`
            state = appReducer(
              state,
              isLog
                ? { type: 'LOG_CONTACT', id: prev.id, entryId, contactType: 'call', now }
                : { type: 'ADD_NOTE', id: prev.id, entryId, note: 'psst', now },
            )
            const next = personOf(state)
            expect(next.history.length).toBeLessThanOrEqual(HISTORY_LIMIT)
            expect(next.lastContactAt).toBe(isLog ? now : prev.lastContactAt)
            const kept = new Set(next.history.map((e) => e.id))
            const dropped = [...prev.history, { id: entryId, at: now, type: 'x' }].filter(
              (e) => !kept.has(e.id),
            )
            if (prev.history.length + 1 <= HISTORY_LIMIT) expect(dropped).toHaveLength(0)
            else expect(dropped).toHaveLength(prev.history.length + 1 - HISTORY_LIMIT)
            const oldestKept = Math.min(...next.history.map((e) => e.at))
            for (const d of dropped) expect(d.at).toBeLessThanOrEqual(oldestKept)
          })
        },
      ),
      { numRuns: NUM_RUNS },
    )
  })
})
