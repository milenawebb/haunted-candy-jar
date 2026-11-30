/**
 * Pure state changes for shared jars, used by the app reducer. Each function
 * returns the same state object when nothing changes, so effects that watch
 * the state never loop. No clock, no ids made here, no side effects.
 */
import type { MemberRef } from '../../utils/memberSchema'
import type { SharedCandy } from '../../../worker/shared/protocol'
import { ALL_JARS_ID, DEFAULT_JARS, type Jar } from '../jars/jarTypes'
import { densify, JAR_NAME_MAX } from '../jars/jarRules'
import type { PersonCandy } from '../people/personTypes'
import { taskJarIdOf } from './stateData'
import type { AppState } from './taskReducer'
import type { Task } from './taskTypes'

type Stamped = { addedBy?: MemberRef; assignedTo?: MemberRef }

function withoutStamps<T extends Stamped>(candy: T): Omit<T, 'addedBy' | 'assignedTo'> {
  const { addedBy: _a, assignedTo: _b, ...rest } = candy
  void _a
  void _b
  return rest
}

const stampsOf = (c: Stamped): Stamped => ({
  ...(c.addedBy ? { addedBy: c.addedBy } : {}),
  ...(c.assignedTo ? { assignedTo: c.assignedTo } : {}),
})

const jarOf = (state: AppState, jarId: string): Jar | undefined => state.extra.jars.find((j) => j.id === jarId)

const taskInJar = (state: AppState, t: Task, jarId: string) => taskJarIdOf(state.extra, t.id) === jarId

/** Stamps `addedBy` on every candy of the jar that has none. Same state back when there is none. */
export function stampShared(state: AppState, jarId: string, by: MemberRef): AppState {
  let changed = false
  const tasks = state.tasks.map((t) => {
    if (t.addedBy || !taskInJar(state, t, jarId)) return t
    changed = true
    return { ...t, addedBy: by }
  })
  const persons = state.extra.persons.map((p) => {
    if (p.addedBy || p.jarId !== jarId) return p
    changed = true
    return { ...p, addedBy: by }
  })
  return changed ? { ...state, tasks, extra: { ...state.extra, persons } } : state
}

/** The jar becomes shared (owner side): marks it and stamps what is in it. */
export function markShared(state: AppState, jarId: string, roomId: string, by: MemberRef): AppState {
  const jar = jarOf(state, jarId)
  if (!jar || jar.shared) return state
  const jars = state.extra.jars.map((j) => (j.id === jarId ? { ...j, shared: { roomId, role: 'owner' as const } } : j))
  return stampShared({ ...state, extra: { ...state.extra, jars } }, jarId, by)
}

/** A jar joined from a link: added at the end of the switcher and shown. */
export function addSharedJar(state: AppState, id: string, name: string, roomId: string): AppState {
  const existing = state.extra.jars.find((j) => j.shared?.roomId === roomId)
  if (existing) return { ...state, activeJarId: existing.id }
  const clean = name.trim().slice(0, JAR_NAME_MAX)
  if (clean.length === 0 || state.extra.jars.some((j) => j.id === id)) return state
  const jar: Jar = { id, name: clean, defaultRhythm: null, order: state.extra.jars.length, shared: { roomId, role: 'member' } }
  return { ...state, extra: { ...state.extra, jars: [...state.extra.jars, jar] }, activeJarId: id, selectedTaskId: null }
}

/** Stop sharing (owner side): the jar is personal again and its candies lose their bubbles. */
export function unshareJar(state: AppState, jarId: string): AppState {
  const jar = jarOf(state, jarId)
  if (!jar?.shared) return state
  const { shared: _shared, ...personal } = jar
  void _shared
  const jars = state.extra.jars.map((j) => (j.id === jarId ? personal : j))
  const tasks = state.tasks.map((t) => (taskInJar(state, t, jarId) ? (withoutStamps(t) as Task) : t))
  const persons = state.extra.persons.map((p) => (p.jarId === jarId ? (withoutStamps(p) as PersonCandy) : p))
  return { ...state, tasks, extra: { ...state.extra, jars, persons } }
}

function removeCandies(state: AppState, jarId: string, ids: ReadonlySet<string>): AppState {
  const goneTasks = state.tasks.filter((t) => ids.has(t.id) && taskInJar(state, t, jarId)).map((t) => t.id)
  const gonePersons = state.extra.persons.filter((p) => ids.has(p.id) && p.jarId === jarId).map((p) => p.id)
  if (goneTasks.length === 0 && gonePersons.length === 0) return state
  const gone = new Set([...goneTasks, ...gonePersons])
  const pending = state.pendingUndo
  const pendingId = pending ? ('task' in pending ? pending.task.id : pending.person.id) : null
  return {
    ...state,
    tasks: state.tasks.filter((t) => !gone.has(t.id)),
    extra: {
      ...state.extra,
      persons: state.extra.persons.filter((p) => !gone.has(p.id)),
      taskJarIds: Object.fromEntries(Object.entries(state.extra.taskJarIds).filter(([id]) => !gone.has(id))),
    },
    selectedTaskId: state.selectedTaskId && gone.has(state.selectedTaskId) ? null : state.selectedTaskId,
    focusSession: state.focusSession && gone.has(state.focusSession.taskId) ? null : state.focusSession,
    pendingUndo: pendingId && gone.has(pendingId) ? null : state.pendingUndo,
  }
}

/**
 * Applies records from the server to a shared jar. Local-only fields (desk
 * position, snooze) are kept. A person someone else reached out to loses any
 * snooze. A completed task is removed, never added.
 */
export function applyRemote(state: AppState, jarId: string, upserts: readonly SharedCandy[], removals: readonly string[]): AppState {
  const jar = jarOf(state, jarId)
  if (!jar?.shared) return state
  const removeIds = new Set(removals)
  let tasks = state.tasks
  let persons = state.extra.persons
  let taskJarIds = state.extra.taskJarIds
  let changed = false

  for (const c of upserts) {
    if (c.kind === 'task') {
      if (c.completedAt !== null) {
        removeIds.add(c.id)
        continue
      }
      const at = tasks.findIndex((t) => t.id === c.id)
      const fields = { title: c.title, dueDate: c.dueDate, monster: c.monster, createdAt: c.createdAt, completedAt: null }
      if (at >= 0) {
        if (taskJarIdOf({ taskJarIds }, c.id) !== jarId) continue
        const next: Task = { ...withoutStamps(tasks[at]!), ...fields, ...stampsOf(c) }
        tasks = tasks.map((t, i) => (i === at ? next : t))
        changed = true
      } else if (!persons.some((p) => p.id === c.id)) {
        const next: Task = { id: c.id, isSample: false, ...fields, ...stampsOf(c) }
        tasks = [...tasks, next]
        taskJarIds = { ...taskJarIds, [c.id]: jarId }
        changed = true
      }
      removeIds.delete(c.id)
    } else {
      const at = persons.findIndex((p) => p.id === c.id)
      const { kind: _kind, id: _id, addedBy: _a, assignedTo: _b, ...fields } = c
      void _kind
      void _id
      void _a
      void _b
      if (at >= 0) {
        const prev = persons[at]!
        if (prev.jarId !== jarId) continue
        const reached = prev.lastContactAt !== c.lastContactAt
        const next: PersonCandy = { ...withoutStamps(prev), ...fields, ...stampsOf(c), snoozedUntil: reached ? null : prev.snoozedUntil }
        persons = persons.map((p, i) => (i === at ? next : p))
        changed = true
      } else if (!tasks.some((t) => t.id === c.id)) {
        const next: PersonCandy = { kind: 'person', id: c.id, jarId, isSample: false, snoozedUntil: null, ...fields, ...stampsOf(c) }
        persons = [...persons, next]
        changed = true
      }
      removeIds.delete(c.id)
    }
  }

  let next: AppState = changed ? { ...state, tasks, extra: { ...state.extra, persons, taskJarIds } } : state
  if (removeIds.size > 0) next = removeCandies(next, jarId, removeIds)
  return next
}

/** The jar leaves this device (left, removed, or stopped by the owner): its candies go with it. */
export function dropSharedJar(state: AppState, jarId: string): AppState {
  const jar = jarOf(state, jarId)
  if (!jar) return state
  const ids = new Set<string>([
    ...state.tasks.filter((t) => taskInJar(state, t, jarId)).map((t) => t.id),
    ...state.extra.persons.filter((p) => p.jarId === jarId).map((p) => p.id),
  ])
  const emptied = removeCandies(state, jarId, ids)
  const rest = emptied.extra.jars.filter((j) => j.id !== jarId)
  const jars = rest.length > 0 ? densify(rest) : DEFAULT_JARS.map((j) => ({ ...j }))
  return {
    ...emptied,
    extra: { ...emptied.extra, jars },
    activeJarId: emptied.activeJarId === jarId ? ALL_JARS_ID : emptied.activeJarId,
  }
}

/** The owner renamed the jar: every device takes the new name as is (no duplicate check). */
export function setSharedName(state: AppState, jarId: string, name: string): AppState {
  const clean = name.trim().slice(0, JAR_NAME_MAX)
  const jar = jarOf(state, jarId)
  if (!jar || clean.length === 0 || jar.name === clean) return state
  return { ...state, extra: { ...state.extra, jars: state.extra.jars.map((j) => (j.id === jarId ? { ...j, name: clean } : j)) } }
}

/**
 * Before the sample jars go: candies the user added to one (not samples) move to the first jar that
 * stays, without bubbles, so "Start my own jar" never throws the user's own candies away.
 */
export function rescueFromSampleJars(state: AppState): AppState {
  const sampleIds = new Set(state.extra.jars.filter((j) => j.shared?.sample).map((j) => j.id))
  if (sampleIds.size === 0) return state
  const target = state.extra.jars.find((j) => !sampleIds.has(j.id))?.id
  if (!target) return state
  const ownTasks = state.tasks.filter((t) => !t.isSample && sampleIds.has(taskJarIdOf(state.extra, t.id)))
  const ownPersons = state.extra.persons.filter((p) => !p.isSample && sampleIds.has(p.jarId))
  if (ownTasks.length === 0 && ownPersons.length === 0) return state
  const movedTasks = new Set(ownTasks.map((t) => t.id))
  const movedPersons = new Set(ownPersons.map((p) => p.id))
  return {
    ...state,
    tasks: state.tasks.map((t) => (movedTasks.has(t.id) ? (withoutStamps(t) as Task) : t)),
    extra: {
      ...state.extra,
      persons: state.extra.persons.map((p) => (movedPersons.has(p.id) ? ({ ...(withoutStamps(p) as PersonCandy), jarId: target }) : p)),
      taskJarIds: Object.fromEntries(Object.entries(state.extra.taskJarIds).map(([id, jar]) => [id, movedTasks.has(id) ? target : jar])),
    },
  }
}

/** Removes the bubbles of one candy (it moved out of a shared jar). */
export function stripStamps(state: AppState, id: string): AppState {
  const person = state.extra.persons.find((p) => p.id === id)
  if (person) {
    if (!person.addedBy && !person.assignedTo) return state
    return { ...state, extra: { ...state.extra, persons: state.extra.persons.map((p) => (p.id === id ? (withoutStamps(p) as PersonCandy) : p)) } }
  }
  const task = state.tasks.find((t) => t.id === id)
  if (!task || (!task.addedBy && !task.assignedTo)) return state
  return { ...state, tasks: state.tasks.map((t) => (t.id === id ? (withoutStamps(t) as Task) : t)) }
}
