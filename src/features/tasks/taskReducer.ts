/** Pure app reducer. No DOM, no storage, no timers. */
import { taskIdToMonster } from '../../utils/monsterKind';
import { LAST_CONTACT_NOTE } from '../people/lastContacted';
import { appendEntry, insertEntry, newestLogged, recomputeLast } from '../people/personHistory';
import {
  ENTRY_NOTE_MAX,
  validatePersonInput,
  type ContactType,
  type PersonCandy,
  type PersonInput,
  type Rhythm,
} from '../people/personTypes';
import { isValidDeskCap, startOfNextLocalDay } from '../desk/selectDesk';
import { recordContact } from '../stats/streak';
import { ALL_JARS_ID, DEFAULT_JAR_IDS, DEFAULT_STATS, type DataV2, type Jar, type Settings, type Stats } from '../jars/jarTypes';
import type { MemberRef } from '../../utils/memberSchema';
import type { SharedCandy } from '../../../worker/shared/protocol';
import { createTask } from './createTask';
import { extendFocus, newFocusSession, pauseFocus, resumeFocus } from '../focus/focusTimer';
import {
  addSharedJar,
  applyRemote,
  dropSharedJar,
  markShared,
  rescueFromSampleJars,
  setSharedName,
  stampShared,
  stripStamps,
  unshareJar,
} from './sharedReducer';
import { emptyExtra, joinData, splitData, taskJarIdOf, type StateExtra } from './stateData';
import { createJar, deleteJar, densify, renameJar, reorderJars, resolveActiveJar, setJarRhythm } from '../jars/jarRules';
import type {
  CreateTaskInput,
  DeskPos,
  EditTaskInput,
  FocusSession,
  MonsterKind,
  Task,
} from './taskTypes';

export type HauntSpeed = 1 | 60 | 3600;

export interface TaskPendingUndo {
  task: Task; // snapshot of the task immediately before the action
  action: 'complete' | 'delete';
  index: number; // position in tasks before the action (restores exact order)
}

/**
 * Undo snapshot for a Person. `contact` (Reached out) and `delete-person` are
 * applied at once and restored from `person`, the full Person before the
 * action. `stats` is the Stats before it, so undo also restores the streak.
 * `settings` is the Settings before a contact, so undo also restores the
 * remembered contact type.
 */
export interface PersonPendingUndo {
  person: PersonCandy;
  action: 'contact' | 'delete-person';
  index: number; // position in extra.persons before the action
  stats?: Stats;
  settings?: Settings;
}

export type PendingUndo = TaskPendingUndo | PersonPendingUndo;

/** A contact typed into a form after the fact ("Last contacted"). The id comes from the caller. */
export interface BackdatedContact {
  at: number;
  entryId: string;
}

/** True for a usable back-dated contact: a real time, not after `now`, with an id. */
function validBackdate(c: BackdatedContact | undefined, now: number): c is BackdatedContact {
  return c !== undefined && Number.isFinite(c.at) && c.at <= now && c.entryId.length > 0;
}

function backdatedEntry(c: BackdatedContact) {
  return { id: c.entryId, at: c.at, type: 'other' as const, note: LAST_CONTACT_NOTE };
}

/** A new Person from validated input, or null when the input is invalid or the id is taken. */
function newPerson(
  state: AppState,
  row: { id: string; input: PersonInput; monster?: MonsterKind; lastContact?: BackdatedContact },
  jarId: string,
  now: number,
): PersonCandy | null {
  const v = validatePersonInput(row.input);
  if (!v.ok || row.id.length === 0) return null;
  if (state.extra.persons.some((p) => p.id === row.id)) return null;
  const person: PersonCandy = {
    kind: 'person',
    id: row.id,
    monster: row.monster ?? taskIdToMonster(row.id),
    createdAt: now,
    jarId,
    isSample: false,
    ...v.value,
    lastContactAt: null,
    snoozedUntil: null,
    history: [],
  };
  // A "Last contacted" date: decay starts from it. Streaks are not touched (it is a backfill).
  if (validBackdate(row.lastContact, now)) {
    person.lastContactAt = row.lastContact.at;
    person.history = [backdatedEntry(row.lastContact)];
  }
  return person;
}

/** Id of the candy a pending undo is about (used as the toast key). */
export function pendingCandyId(p: PendingUndo): string {
  return 'task' in p ? p.task.id : p.person.id;
}

export interface AppState {
  tasks: Task[];
  /** Stored data the Task-only UI does not edit yet (jars, settings, stats, Persons). */
  extra: StateExtra;
  selectedTaskId: string | null;
  pendingUndo: PendingUndo | null;
  focusSession: FocusSession | null;
  soundEnabled: boolean;
  hauntSpeed: HauntSpeed;
  /**
   * Counts whole-list replacements (IMPORT_TASKS). The jar compares it between
   * renders and treats any change as a silent reset: no lid, escape, return or
   * announcement events, whatever the new list looks like.
   */
  importGeneration: number;
  /**
   * The jar shown, as chosen by the user. Null (or an id that no longer
   * exists) means "pick one" (see resolveActiveJar). A device preference,
   * saved apart from the data like the sound setting.
   */
  activeJarId: string | null;
  /**
   * The Person_Desk_Count last recorded at real speed (not saved). Null until
   * the first record. The stats line announces from it, so a fast Haunt Speed
   * clock never reads out made-up counts.
   */
  deskCount: number | null;
}

/**
 * `now` is optional on actions that stamp a time. Callers pass it to keep the
 * reducer deterministic; it falls back to Date.now() only when omitted.
 * createTask also calls generateId() for new ids.
 *
 * Person actions are stricter: `now` is required and every new id (the Person
 * id, a history entry id) comes in the payload, so the reducer never reads the
 * clock or generates random ids for them. The caller uses generateId().
 */
export type AppAction =
  /** `jarId` defaults to the shown jar (activeJarId), else To-dos. */
  | { type: 'CREATE_TASK'; payload: CreateTaskInput; now?: number; jarId?: string }
  | {
      type: 'CREATE_PERSON';
      id: string;
      input: PersonInput;
      jarId: string;
      monster?: MonsterKind;
      now: number;
      /** An optional "Last contacted" date: becomes Last_Contact, with one history entry. Ignored when after `now`. */
      lastContact?: BackdatedContact;
      /** Shared jars only: who the person is for. */
      assignedTo?: MemberRef;
    }
  /** Imported people (from the AI import or the local fallback), confirmed in one go. */
  | {
      type: 'IMPORT_PEOPLE';
      jarId: string;
      people: Array<{ id: string; input: PersonInput; lastContact?: BackdatedContact }>;
      now: number;
    }
  | {
      type: 'EDIT_PERSON';
      id: string;
      input: PersonInput;
      monster?: MonsterKind;
      /** A newer "Last contacted" date from the Edit form. `now` guards against a future date. */
      lastContact?: BackdatedContact & { now: number };
      /** Shared jars only: a member sets who it is for, null clears it, undefined leaves it. */
      assignedTo?: MemberRef | null;
    }
  | {
      type: 'LOG_CONTACT';
      id: string;
      entryId: string;
      contactType: Exclude<ContactType, 'note'>;
      note?: string;
      now: number;
    }
  | { type: 'ADD_NOTE'; id: string; entryId: string; note: string; now: number }
  | { type: 'EDIT_ENTRY'; id: string; entryId: string; note: string }
  | { type: 'DELETE_HISTORY_ENTRY'; id: string; entryId: string }
  | { type: 'DELETE_PERSON'; id: string }
  | { type: 'CREATE_JAR'; id: string; name: string; defaultRhythm: Rhythm | null }
  | { type: 'RENAME_JAR'; id: string; name: string }
  | { type: 'SET_JAR_RHYTHM'; id: string; rhythm: Rhythm | null }
  /** Deletes an empty jar, or moves its candies to `moveTo` first. */
  | { type: 'DELETE_JAR'; id: string; moveTo?: string }
  /** `ids` lists every jar once, in the new order. */
  | { type: 'REORDER_JARS'; ids: string[] }
  | { type: 'SET_ACTIVE_JAR'; id: string }
  /** Not today: off the desk until the next local midnight. No undo toast. */
  | { type: 'SNOOZE_PERSON'; id: string; now: number }
  | { type: 'MOVE_CANDY'; id: string; jarId: string }
  | { type: 'COMPLETE_TASK'; taskId: string; now?: number }
  | { type: 'DELETE_TASK'; taskId: string }
  | { type: 'EDIT_TASK'; taskId: string; payload: EditTaskInput }
  | { type: 'SET_DESK_POS'; taskId: string; pos: DeskPos }
  | { type: 'SELECT_TASK'; taskId: string | null }
  | { type: 'UNDO' }
  | { type: 'UNDO_EXPIRED' }
  | { type: 'START_FOCUS'; taskId: string; durationMinutes: number; now?: number }
  | { type: 'END_FOCUS'; markComplete: boolean; now?: number }
  | { type: 'PAUSE_FOCUS'; now: number }
  | { type: 'RESUME_FOCUS'; now: number }
  /** "5 more minutes": a fresh candle for the same candy. */
  | { type: 'EXTEND_FOCUS'; minutes: number; now: number }
  | { type: 'SET_SOUND'; enabled: boolean }
  | { type: 'SET_HAUNT_SPEED'; speed: HauntSpeed }
  /** A whole number from 1 to 20. Anything else is rejected (no change). */
  | { type: 'SET_DESK_CAP'; cap: number }
  | { type: 'IMPORT_TASKS'; tasks: Task[] }
  /** Replaces all stored data with an already validated v2 document (a backup). */
  | { type: 'IMPORT_DATA'; data: DataV2 }
  | { type: 'CLEAR_SAMPLES' }
  /** Wipes every candy, jar, setting and stat back to an empty app. */
  | { type: 'RESET_ALL' }
  /** Notes how many Persons wait on the desk. Ignored while Haunt Speed is above 1. */
  | { type: 'RECORD_DESK_COUNT'; count: number }
  /* Shared jars. The sync engine and the share and join flows dispatch these. */
  /** The owner's jar is now shared in room `roomId`. Its candies are stamped as added by `by`. */
  | { type: 'MARK_SHARED'; jarId: string; roomId: string; by: MemberRef }
  /** A jar joined from a link. Shown right away. */
  | { type: 'ADD_SHARED_JAR'; id: string; name: string; roomId: string }
  /** Changes from the server for one shared jar. */
  | { type: 'APPLY_REMOTE'; jarId: string; upserts: SharedCandy[]; removals: string[] }
  /** Stamps `addedBy` on candies of a shared jar that have none. */
  | { type: 'STAMP_SHARED'; jarId: string; by: MemberRef }
  /** Stop sharing, owner side: the jar becomes personal. */
  | { type: 'UNSHARE_JAR'; jarId: string }
  /** The jar leaves this device (left, removed, or stopped by its owner). */
  | { type: 'DROP_SHARED_JAR'; jarId: string }
  /** The owner renamed the shared jar. */
  | { type: 'SET_SHARED_NAME'; jarId: string; name: string };

export const initialAppState: AppState = {
  tasks: [],
  extra: emptyExtra,
  selectedTaskId: null,
  pendingUndo: null,
  focusSession: null,
  soundEnabled: false,
  hauntSpeed: 1,
  importGeneration: 0,
  activeJarId: null,
  deskCount: null,
};

/** Every candy with its kind and jar, for the jar rules. */
function allCandies(state: AppState) {
  return joinData(state.tasks, state.extra).candies;
}

/**
 * Picks the jar to show after the jar list or the whole data changed: keeps
 * `preferred` while it exists and has candies, else the first jar with
 * candies, else the first jar. Never null while a jar exists.
 */
export function settleActiveJar(state: AppState, preferred: string | null): string | null {
  const candies = allCandies(state);
  if (preferred === ALL_JARS_ID) return resolveActiveJar(state.extra.jars, candies, preferred);
  const keep = preferred !== null && candies.some((c) => c.jarId === preferred) ? preferred : null;
  return resolveActiveJar(state.extra.jars, candies, keep);
}

function withJars(state: AppState, jars: Jar[]): AppState {
  return { ...state, extra: { ...state.extra, jars } };
}

/** Permanently applies a pending action (a completed task leaves the jar). */
function commitPending(state: AppState): AppState {
  const pending = state.pendingUndo;
  if (!pending) return state;
  // Person actions are already applied, so committing only closes the toast.
  if (!('task' in pending)) return { ...state, pendingUndo: null };
  return {
    ...state,
    tasks: state.tasks.filter((t) => t.id !== pending.task.id),
    pendingUndo: null,
  };
}

function withPersons(state: AppState, persons: PersonCandy[]): AppState {
  return { ...state, extra: { ...state.extra, persons } };
}

/** Sets, clears (null) or keeps (undefined) who a candy is for. */
function applyFor<T extends { assignedTo?: MemberRef }>(candy: T, assignedTo: MemberRef | null | undefined): T {
  if (assignedTo === undefined) return candy;
  if (assignedTo === null) {
    const { assignedTo: _drop, ...rest } = candy;
    void _drop;
    return rest as T;
  }
  return { ...candy, assignedTo };
}
/** Replaces one Person by id, or returns the same state if it is missing. */
function updatePerson(
  state: AppState,
  id: string,
  fn: (p: PersonCandy) => PersonCandy,
): AppState {
  const index = state.extra.persons.findIndex((p) => p.id === id);
  const person = state.extra.persons[index];
  if (!person) return state;
  const persons = state.extra.persons.slice();
  persons[index] = fn(person);
  return withPersons(state, persons);
}

function cleanNote(note: string | undefined): string | undefined {
  const t = (note ?? '').trim().slice(0, ENTRY_NOTE_MAX);
  return t.length > 0 ? t : undefined;
}

function logContact(
  state: AppState,
  action: Extract<AppAction, { type: 'LOG_CONTACT' }>,
): AppState {
  const base = commitPending(state); // one undo toast at a time
  const index = base.extra.persons.findIndex((p) => p.id === action.id);
  const person = base.extra.persons[index];
  if (!person) return state;
  const note = cleanNote(action.note);
  const entry = {
    id: action.entryId,
    at: action.now,
    type: action.contactType,
    ...(note !== undefined ? { note } : {}),
  };
  const updated: PersonCandy = {
    ...person,
    lastContactAt: action.now,
    snoozedUntil: null,
    history: appendEntry(person.history, entry),
  };
  const persons = base.extra.persons.slice();
  persons[index] = updated;
  // Streaks count only at real speed, or a fast clock would inflate them.
  const stats =
    base.hauntSpeed === 1 ? recordContact(base.extra.stats, action.now) : base.extra.stats;
  // The chosen type is remembered, so the next sheet preselects it.
  const settings: Settings = { ...base.extra.settings, lastContactType: action.contactType };
  return {
    ...base,
    extra: { ...base.extra, persons, stats, settings },
    pendingUndo: {
      person,
      action: 'contact',
      index,
      stats: base.extra.stats,
      settings: base.extra.settings,
    },
  };
}

function completeTask(state: AppState, taskId: string, now: number): AppState {
  const base = commitPending(state); // only one undo toast at a time (Req 5.5)
  const index = base.tasks.findIndex((t) => t.id === taskId);
  if (index < 0) return state;
  const task = base.tasks[index];
  if (!task || task.completedAt !== null) return state;
  const tasks = base.tasks.slice();
  tasks[index] = { ...task, completedAt: now };
  return {
    ...base,
    tasks,
    selectedTaskId: base.selectedTaskId === taskId ? null : base.selectedTaskId,
    // Cracking the focused candy (from the Done? panel or by holding it) ends the focus.
    focusSession: base.focusSession?.taskId === taskId ? null : base.focusSession,
    pendingUndo: { task, action: 'complete', index },
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case 'CREATE_TASK': {
      if (action.payload.title.trim().length === 0) return state;
      const task = createTask(action.payload, action.now ?? Date.now());
      // A new candy lands in the jar being looked at.
      const wanted = action.jarId ?? state.activeJarId;
      const jarId = wanted && state.extra.jars.some((j) => j.id === wanted) ? wanted : null;
      // "For" only means something in a shared jar.
      const targetJar = state.extra.jars.find((j) => j.id === (jarId ?? DEFAULT_JAR_IDS.todos));
      const created: Task =
        targetJar?.shared && action.payload.assignedTo ? { ...task, assignedTo: action.payload.assignedTo } : task;
      return {
        ...state,
        tasks: [...state.tasks, created],
        extra: jarId
          ? { ...state.extra, taskJarIds: { ...state.extra.taskJarIds, [task.id]: jarId } }
          : state.extra,
      };
    }
    case 'CREATE_PERSON': {
      if (!state.extra.jars.some((j) => j.id === action.jarId)) return state;
      const person = newPerson(state, action, action.jarId, action.now);
      if (!person) return state;
      const inShared = state.extra.jars.some((j) => j.id === action.jarId && j.shared);
      const created: PersonCandy = inShared && action.assignedTo ? { ...person, assignedTo: action.assignedTo } : person;
      return withPersons(state, [...state.extra.persons, created]);
    }
    case 'IMPORT_PEOPLE': {
      // One confirm, many people, all into one jar. Invalid or duplicate rows are skipped.
      if (!state.extra.jars.some((j) => j.id === action.jarId)) return state;
      const added: PersonCandy[] = [];
      let next = state;
      for (const row of action.people) {
        const person = newPerson(next, row, action.jarId, action.now);
        if (!person) continue;
        added.push(person);
        next = withPersons(next, [...next.extra.persons, person]);
      }
      return added.length > 0 ? next : state;
    }
    case 'EDIT_PERSON': {
      const v = validatePersonInput(action.input);
      if (!v.ok) return state;
      const contact = action.lastContact;
      const base = contact ? commitPending(state) : state; // a stale contact undo must not overwrite it
      return updatePerson(base, action.id, (p) => {
        const edited = { ...applyFor(p, action.assignedTo), ...v.value, monster: action.monster ?? p.monster };
        if (!contact || !validBackdate(contact, contact.now)) return edited;
        // Only a newer date can become Last_Contact; an older one is ignored.
        if (p.lastContactAt !== null && contact.at <= p.lastContactAt) return edited;
        const history = insertEntry(p.history, backdatedEntry(contact));
        return { ...edited, history, lastContactAt: recomputeLast(history) };
      });
    }
    case 'LOG_CONTACT':
      return logContact(state, action);
    case 'ADD_NOTE': {
      const note = cleanNote(action.note);
      if (note === undefined) return state;
      const base = commitPending(state); // a stale snapshot must never overwrite this edit
      return updatePerson(base, action.id, (p) => ({
        ...p,
        history: appendEntry(p.history, {
          id: action.entryId,
          at: action.now,
          type: 'note',
          note,
        }),
      }));
    }
    case 'EDIT_ENTRY': {
      const base = commitPending(state);
      return updatePerson(base, action.id, (p) => {
        const note = cleanNote(action.note);
        return {
          ...p,
          history: p.history.map((e) => {
            if (e.id !== action.entryId) return e;
            if (e.type === 'note' && note === undefined) return e; // a note needs text
            const next = { ...e };
            if (note === undefined) delete next.note;
            else next.note = note;
            return next;
          }),
        };
      });
    }
    case 'DELETE_HISTORY_ENTRY': {
      const base = commitPending(state);
      return updatePerson(base, action.id, (p) => {
        const gone = p.history.find((e) => e.id === action.entryId);
        if (!gone) return p;
        const history = p.history.filter((e) => e.id !== action.entryId);
        // Only deleting the newest logged contact changes Last_Contact.
        const wasNewest = newestLogged(p.history)?.id === gone.id;
        return {
          ...p,
          history,
          lastContactAt: wasNewest ? recomputeLast(history) : p.lastContactAt,
        };
      });
    }
    case 'DELETE_PERSON': {
      const base = commitPending(state);
      const index = base.extra.persons.findIndex((p) => p.id === action.id);
      const person = base.extra.persons[index];
      if (!person) return state;
      return {
        ...withPersons(
          base,
          base.extra.persons.filter((p) => p.id !== action.id),
        ),
        selectedTaskId: base.selectedTaskId === action.id ? null : base.selectedTaskId,
        focusSession: base.focusSession?.taskId === action.id ? null : base.focusSession,
        pendingUndo: { person, action: 'delete-person', index },
      };
    }
    case 'CREATE_JAR': {
      const r = createJar(state.extra.jars, action);
      return r.ok ? withJars(state, r.jars) : state;
    }
    case 'RENAME_JAR': {
      const r = renameJar(state.extra.jars, action.id, action.name);
      return r.ok ? withJars(state, r.jars) : state;
    }
    case 'SET_JAR_RHYTHM': {
      const r = setJarRhythm(state.extra.jars, action.id, action.rhythm);
      return r.ok ? withJars(state, r.jars) : state;
    }
    case 'REORDER_JARS': {
      const r = reorderJars(state.extra.jars, action.ids);
      return r.ok ? withJars(state, r.jars) : state;
    }
    case 'DELETE_JAR': {
      const r = deleteJar(state.extra.jars, allCandies(state), action.id, action.moveTo);
      if (!r.ok) return state;
      // A pending undo could restore a candy into the deleted jar, so it is committed first.
      const base = commitPending(state);
      const to = action.moveTo;
      const persons = to
        ? base.extra.persons.map((p) => (p.jarId === action.id ? { ...p, jarId: to } : p))
        : base.extra.persons;
      const taskJarIds: Record<string, string> = Object.fromEntries(
        base.tasks.map((t) => {
          const jar = taskJarIdOf(base.extra, t.id);
          return [t.id, to && jar === action.id ? to : jar];
        }),
      );
      const next = { ...base, extra: { ...base.extra, jars: r.jars, persons, taskJarIds } };
      if (base.activeJarId !== action.id) return next;
      // The shown jar went away: show where its candies went, or settle on another.
      return { ...next, activeJarId: to ?? resolveActiveJar(r.jars, allCandies(next), null) };
    }
    case 'SET_ACTIVE_JAR': {
      if (action.id !== ALL_JARS_ID && !state.extra.jars.some((j) => j.id === action.id)) return state;
      if (state.activeJarId === action.id) return state;
      // The selected candy may not be shown in the new jar, so the menu closes.
      return { ...state, activeJarId: action.id, selectedTaskId: null };
    }
    case 'SNOOZE_PERSON': {
      if (!state.extra.persons.some((p) => p.id === action.id)) return state;
      // A pending contact undo for this Person would restore its old snooze,
      // so it is committed first. Other toasts stay open.
      const pending = state.pendingUndo;
      const base =
        pending && !('task' in pending) && pending.person.id === action.id ? commitPending(state) : state;
      const until = startOfNextLocalDay(action.now);
      return {
        ...updatePerson(base, action.id, (p) => ({ ...p, snoozedUntil: until })),
        selectedTaskId: base.selectedTaskId === action.id ? null : base.selectedTaskId,
      };
    }
    case 'MOVE_CANDY': {
      // Unknown jar or unknown candy: no change. Only the jar changes, nothing else.
      const target = state.extra.jars.find((j) => j.id === action.jarId);
      if (!target) return state;
      // Leaving a shared jar for a personal one drops the bubbles; a move into a shared jar is stamped by the sync engine.
      const tidy = (s: AppState) => (target.shared ? s : stripStamps(s, action.id));
      const person = state.extra.persons.find((p) => p.id === action.id);
      if (person) {
        if (person.jarId === action.jarId) return state;
        return tidy(updatePerson(state, action.id, (p) => ({ ...p, jarId: action.jarId })));
      }
      if (!state.tasks.some((t) => t.id === action.id)) return state;
      if (taskJarIdOf(state.extra, action.id) === action.jarId) return state;
      return tidy({
        ...state,
        extra: {
          ...state.extra,
          taskJarIds: { ...state.extra.taskJarIds, [action.id]: action.jarId },
        },
      });
    }
    case 'MARK_SHARED':
      return markShared(state, action.jarId, action.roomId, action.by);
    case 'ADD_SHARED_JAR':
      return addSharedJar(state, action.id, action.name, action.roomId);
    case 'APPLY_REMOTE':
      return applyRemote(state, action.jarId, action.upserts, action.removals);
    case 'STAMP_SHARED':
      return stampShared(state, action.jarId, action.by);
    case 'UNSHARE_JAR':
      return unshareJar(state, action.jarId);
    case 'DROP_SHARED_JAR':
      return dropSharedJar(state, action.jarId);
    case 'SET_SHARED_NAME':
      return setSharedName(state, action.jarId, action.name);
    case 'COMPLETE_TASK':
      return completeTask(state, action.taskId, action.now ?? Date.now());
    case 'DELETE_TASK': {
      const base = commitPending(state);
      const index = base.tasks.findIndex((t) => t.id === action.taskId);
      if (index < 0) return state;
      const task = base.tasks[index];
      if (!task) return state;
      return {
        ...base,
        tasks: base.tasks.filter((t) => t.id !== action.taskId),
        selectedTaskId:
          base.selectedTaskId === action.taskId ? null : base.selectedTaskId,
        focusSession:
          base.focusSession?.taskId === action.taskId ? null : base.focusSession,
        pendingUndo: { task, action: 'delete', index },
      };
    }
    case 'EDIT_TASK': {
      const title = action.payload.title.trim();
      if (title.length === 0) return state;
      if (!state.tasks.some((t) => t.id === action.taskId)) return state;
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.taskId
            ? {
                ...applyFor(t, action.payload.assignedTo),
                title,
                dueDate: action.payload.dueDate,
                monster: action.payload.monster,
              }
            : t,
        ),
      };
    }
    case 'SET_DESK_POS': {
      const { x, y } = action.pos;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return state;
      // Kind-agnostic: a due Person on the desk can be dragged like a Task.
      if (state.extra.persons.some((p) => p.id === action.taskId)) {
        return updatePerson(state, action.taskId, (p) => ({ ...p, deskPos: { x, y } }));
      }
      if (!state.tasks.some((t) => t.id === action.taskId)) return state;
      return {
        ...state,
        tasks: state.tasks.map((t) =>
          t.id === action.taskId ? { ...t, deskPos: { x, y } } : t,
        ),
      };
    }
    case 'SELECT_TASK':
      // While focusing, everything but the focus controls is dimmed: no candy menu opens.
      if (state.focusSession && action.taskId !== null) return state;
      return { ...state, selectedTaskId: action.taskId };
    case 'UNDO': {
      const pending = state.pendingUndo;
      if (!pending) return state;
      if (!('task' in pending)) {
        const persons = state.extra.persons.slice();
        if (pending.action === 'contact') {
          const at = persons.findIndex((p) => p.id === pending.person.id);
          if (at >= 0) persons[at] = pending.person;
          else persons.splice(Math.min(pending.index, persons.length), 0, pending.person);
        } else {
          persons.splice(Math.min(pending.index, persons.length), 0, pending.person);
        }
        return {
          ...state,
          extra: {
            ...state.extra,
            persons,
            stats: pending.stats ?? state.extra.stats,
            settings: pending.settings ?? state.extra.settings,
          },
          pendingUndo: null,
        };
      }
      let tasks: Task[];
      if (pending.action === 'complete') {
        tasks = state.tasks.map((t) => (t.id === pending.task.id ? pending.task : t));
      } else {
        tasks = state.tasks.slice();
        tasks.splice(Math.min(pending.index, tasks.length), 0, pending.task);
      }
      return { ...state, tasks, pendingUndo: null };
    }
    case 'UNDO_EXPIRED':
      return commitPending(state);
    case 'START_FOCUS': {
      // Tasks only (Persons live in extra.persons), never a completed one, and one focus at a time.
      const task = state.tasks.find((t) => t.id === action.taskId);
      if (!task || task.completedAt !== null || state.focusSession) return state;
      return {
        ...state,
        selectedTaskId: null,
        focusSession: newFocusSession(action.taskId, action.now ?? Date.now(), action.durationMinutes),
      };
    }
    case 'PAUSE_FOCUS':
      if (!state.focusSession) return state;
      return { ...state, focusSession: pauseFocus(state.focusSession, action.now) };
    case 'RESUME_FOCUS':
      if (!state.focusSession) return state;
      return { ...state, focusSession: resumeFocus(state.focusSession, action.now) };
    case 'EXTEND_FOCUS':
      if (!state.focusSession) return state;
      return { ...state, focusSession: extendFocus(state.focusSession, action.now, action.minutes) };
    case 'END_FOCUS': {
      const session = state.focusSession;
      if (!session) return state;
      const ended: AppState = { ...state, focusSession: null };
      return action.markComplete
        ? completeTask(ended, session.taskId, action.now ?? Date.now())
        : ended;
    }
    case 'SET_SOUND':
      return { ...state, soundEnabled: action.enabled };
    case 'SET_HAUNT_SPEED':
      return { ...state, hauntSpeed: action.speed };
    case 'SET_DESK_CAP': {
      if (!isValidDeskCap(action.cap)) return state;
      if (state.extra.settings.deskCap === action.cap) return state;
      return {
        ...state,
        extra: { ...state.extra, settings: { ...state.extra.settings, deskCap: action.cap } },
      };
    }
    case 'IMPORT_TASKS': {
      const next: AppState = {
        ...state,
        tasks: action.tasks,
        selectedTaskId: null,
        pendingUndo: null,
        focusSession: null,
        importGeneration: state.importGeneration + 1,
      };
      // Show a jar that has the imported candies in it.
      return { ...next, activeJarId: settleActiveJar(next, state.activeJarId) };
    }
    case 'IMPORT_DATA': {
      // Sound and haunt speed are device preferences, not part of a backup.
      const split = splitData(action.data);
      const next: AppState = {
        ...state,
        tasks: split.tasks,
        extra: split.extra,
        selectedTaskId: null,
        pendingUndo: null,
        focusSession: null,
        importGeneration: state.importGeneration + 1,
      };
      return { ...next, activeJarId: settleActiveJar(next, state.activeJarId) };
    }
    case 'RESET_ALL': {
      // "Delete all my data": back to an empty app. A silent reset, like an import.
      const next: AppState = { ...initialAppState, importGeneration: state.importGeneration + 1 };
      return { ...next, activeJarId: settleActiveJar(next, ALL_JARS_ID) };
    }
    case 'RECORD_DESK_COUNT': {
      if (state.hauntSpeed !== 1 || state.deskCount === action.count) return state;
      return { ...state, deskCount: action.count };
    }
    case 'CLEAR_SAMPLES': {
      // Candies the user added to the sample shared jar move to a jar that stays.
      // eslint-disable-next-line no-param-reassign
      state = rescueFromSampleJars(state);
      // "Start my own jar": every sample Task and Person goes, the user's own candies stay.
      const tasks = state.tasks.filter((t) => !t.isSample);
      const persons = state.extra.persons.filter((p) => !p.isSample);
      const ids = new Set([...tasks.map((t) => t.id), ...persons.map((p) => p.id)]);
      const taskJarIds = Object.fromEntries(
        Object.entries(state.extra.taskJarIds).filter(([id]) => ids.has(id)),
      );
      // The sample shared jar ("Family chores") goes with its candies.
      const sampleJarIds = new Set(state.extra.jars.filter((j) => j.shared?.sample).map((j) => j.id));
      const jars = sampleJarIds.size > 0 ? densify(state.extra.jars.filter((j) => !sampleJarIds.has(j.id))) : state.extra.jars;
      const next: AppState = {
        ...state,
        tasks,
        // The sample streak goes with the samples, so the user's own jar starts at 0.
        extra: { ...state.extra, jars: jars.length > 0 ? jars : state.extra.jars, persons, taskJarIds, stats: { ...DEFAULT_STATS } },
        selectedTaskId:
          state.selectedTaskId && ids.has(state.selectedTaskId)
            ? state.selectedTaskId
            : null,
        pendingUndo: null,
        focusSession:
          state.focusSession && ids.has(state.focusSession.taskId)
            ? state.focusSession
            : null,
      };
      return { ...next, activeJarId: settleActiveJar(next, state.activeJarId) };
    }
  }
}
