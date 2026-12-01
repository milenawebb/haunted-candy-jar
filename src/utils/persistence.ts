/** localStorage persistence service. Side effects live here; never throws. */
import { z } from 'zod';
import type { FocusSession, Task } from '../features/tasks/taskTypes';
import type { DataV2 } from '../features/jars/jarTypes';
import { sampleCandies, sampleStats } from '../features/people/sampleCandies';
import { sampleSharedCandies, sampleSharedJar } from '../features/people/sampleShared';
import { migrateV1, parseStored } from './migrate';
import { validateTaskList } from './taskSchema';

export const DATA_KEY = 'hcj_data';
export const TASKS_KEY = 'hcj_tasks';
export const SOUND_KEY = 'hcj_sound';
export const SEEN_INTRO_KEY = 'hcj_seen_intro';
export const ACTIVE_JAR_KEY = 'hcj_active_jar';
/** The first name and color this device uses in shared jars. */
export const ME_KEY = 'hcj_me';
/** Room ids and member keys of the shared jars on this device. Never exported in backups. */
export const SHARED_KEY = 'hcj_shared';
/** The running focus session of this device, so it survives a reload. Personal, never exported. */
export const FOCUS_KEY = 'hcj_focus';

function getStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** What `loadAll` hands back: the data to run with, and whether writes are allowed. */
export interface LoadResult {
  data: DataV2;
  /** False when this session must not write `hcj_data` (read-only or failed migration write). */
  canSave: boolean;
  /** A non-blocking message for the user, or null. */
  warning: string | null;
}

/** Outcome of `saveAll`. Only 'failed' deserves a warning. */
export type SaveOutcome = 'saved' | 'disabled' | 'failed';

export const SAVE_WARNING = 'Could not save yet. Your old candies are safe.';
export const READ_ONLY_WARNING = 'Your saved candies look different. They are safe and left untouched.';

// Session flag set by loadAll. Module-level on purpose: this is the service layer.
let writesEnabled = false;

/**
 * Loads the app data using the four-step order from the design (Req 14.4, 14.5):
 * 1. valid `hcj_data`: use it.
 * 2. `hcj_data` invalid or newer: never overwrite it. Run read-only (with the old
 *    `hcj_tasks` if they are valid) and warn.
 * 3. only `hcj_tasks`: migrate, write `hcj_data`, read it back and compare. On any
 *    failure keep the migrated data in memory, write nothing, and warn.
 * 4. neither: the empty default data.
 * `hcj_tasks` is never deleted or rewritten. Never throws.
 */
export function loadAll(): LoadResult {
  writesEnabled = false;
  const storage = getStorage();
  if (!storage) {
    return { data: migrateV1([]), canSave: false, warning: SAVE_WARNING };
  }

  let rawData: string | null;
  let rawTasks: string | null;
  try {
    rawData = storage.getItem(DATA_KEY);
    rawTasks = storage.getItem(TASKS_KEY);
  } catch (err) {
    console.warn('Could not read saved data.', err);
    return { data: migrateV1([]), canSave: false, warning: SAVE_WARNING };
  }

  const tasksOrNull = (): Task[] | null => {
    if (rawTasks === null) return null;
    try {
      return validateTaskList(JSON.parse(rawTasks));
    } catch {
      return null;
    }
  };

  // Steps 1 and 2.
  if (rawData !== null) {
    try {
      const stored = parseStored(JSON.parse(rawData));
      if (stored.version === 2) {
        writesEnabled = true;
        return { data: stored.data, canSave: true, warning: null };
      }
    } catch (err) {
      console.warn('Stored data could not be used. Leaving it untouched.', err);
    }
    const tasks = tasksOrNull();
    return {
      data: migrateV1(tasks ?? []),
      canSave: false,
      warning: READ_ONLY_WARNING,
    };
  }

  // Step 3.
  if (rawTasks !== null) {
    const tasks = tasksOrNull();
    if (tasks === null) {
      console.warn('Old task list could not be read. Leaving it untouched.');
      return { data: migrateV1([]), canSave: false, warning: READ_ONLY_WARNING };
    }
    const data = migrateV1(tasks);
    try {
      const json = JSON.stringify(data);
      storage.setItem(DATA_KEY, json);
      const back = storage.getItem(DATA_KEY);
      if (back !== json) throw new Error('Read-back did not match what was written.');
      parseStored(JSON.parse(back));
    } catch (err) {
      console.error('Could not write migrated data.', err);
      return { data, canSave: false, warning: SAVE_WARNING };
    }
    writesEnabled = true;
    return { data, canSave: true, warning: null };
  }

  // Step 4: first visit. Seed the sample jar (Req 9.1); "Start my own jar" clears it.
  writesEnabled = true;
  const now = Date.now();
  const base = migrateV1([]);
  // Someone who arrives through an invite link starts with the four empty default jars and
  // gets the shared jar when they join. No sample candies, no sample shared jar.
  if (openedWithInviteLink()) return { data: base, canSave: true, warning: null };
  return {
    data: {
      ...base,
      // The sample shared jar sits after the four default jars and never contacts the server (Req 8.2).
      jars: [...base.jars, sampleSharedJar(base.jars.length)],
      candies: [...sampleCandies(now), ...sampleSharedCandies(now)],
      // A current sample streak, so the stats line has something to show (reset by "Start my own jar").
      stats: sampleStats(now),
    },
    canSave: true,
    warning: null,
  };
}

/** True when the page was opened with `#join=...` (read before the join host strips the fragment). */
function openedWithInviteLink(): boolean {
  try {
    return typeof window !== 'undefined' && window.location.hash.startsWith('#join=');
  } catch {
    return false;
  }
}
/** Every key the app owns. "Delete all my data" removes each one (Req 12.6). */
export const ALL_KEYS = [DATA_KEY, TASKS_KEY, SOUND_KEY, SEEN_INTRO_KEY, ACTIVE_JAR_KEY, ME_KEY, SHARED_KEY, FOCUS_KEY] as const;
/**
 * Removes every stored key. Returns false if storage could not be cleared.
 * After a clean wipe there is nothing left to protect, so writes are allowed
 * again even if this session started read-only. Never throws.
 */
export function deleteAllStoredData(): boolean {
  try {
    const storage = getStorage();
    if (!storage) return false;
    for (const key of ALL_KEYS) storage.removeItem(key);
    writesEnabled = true;
    return true;
  } catch (err) {
    console.error('Could not delete saved data.', err);
    return false;
  }
}
/** Writes `hcj_data`. Does nothing when the session is read-only. Never throws. */
export function saveAll(data: DataV2): SaveOutcome {
  if (!writesEnabled) return 'disabled';
  try {
    const storage = getStorage();
    if (!storage) throw new Error('localStorage is unavailable');
    storage.setItem(DATA_KEY, JSON.stringify(data));
    return 'saved';
  } catch (err) {
    console.error('Could not save data.', err);
    return 'failed';
  }
}

/** Reads and validates the task list. Returns [] on any problem. */
export function loadTasks(): Task[] {
  try {
    const storage = getStorage();
    if (!storage) return [];
    const raw = storage.getItem(TASKS_KEY);
    if (raw === null) return [];
    return validateTaskList(JSON.parse(raw));
  } catch (err) {
    console.warn('Could not load tasks, starting with an empty jar.', err);
    return [];
  }
}

/** Writes the task list. Logs and swallows any failure. */
export function saveTasks(tasks: Task[]): void {
  try {
    const storage = getStorage();
    if (!storage) throw new Error('localStorage is unavailable');
    storage.setItem(TASKS_KEY, JSON.stringify(tasks));
  } catch (err) {
    console.error('Could not save tasks.', err);
  }
}

/**
 * Sound is on by default: only a saved "false" (someone turned it off) keeps
 * it off. Audio itself still waits for the first tap or key press.
 */
export function loadSoundEnabled(): boolean {
  try {
    return getStorage()?.getItem(SOUND_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveSoundEnabled(enabled: boolean): void {
  try {
    const storage = getStorage();
    if (!storage) throw new Error('localStorage is unavailable');
    storage.setItem(SOUND_KEY, enabled ? 'true' : 'false');
  } catch (err) {
    console.error('Could not save sound setting.', err);
  }
}

/** The jar last shown on this device, or null. A preference, not part of a backup. */
const FocusSessionSchema = z.object({
  taskId: z.string().min(1).max(200),
  durationSeconds: z.number().int().min(1).max(24 * 60 * 60),
  startedAt: z.number().finite(),
  pausedAt: z.number().finite().nullable().optional(),
  pausedMs: z.number().finite().min(0).optional(),
});

/** The focus session of this device, or null. Personal: never synced, never in a backup. */
export function loadFocusSession(): FocusSession | null {
  try {
    const raw = getStorage()?.getItem(FOCUS_KEY);
    if (!raw) return null;
    const parsed = FocusSessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function saveFocusSession(session: FocusSession | null): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    if (session === null) storage.removeItem(FOCUS_KEY);
    else storage.setItem(FOCUS_KEY, JSON.stringify(session));
  } catch (err) {
    console.error('Could not remember the focus candle.', err);
  }
}

export function loadActiveJarId(): string | null {
  try {
    const v = getStorage()?.getItem(ACTIVE_JAR_KEY);
    return v && v.length > 0 && v.length <= 200 ? v : null;
  } catch {
    return null;
  }
}

export function saveActiveJarId(id: string | null): void {
  try {
    const storage = getStorage();
    if (!storage) return;
    if (id === null) storage.removeItem(ACTIVE_JAR_KEY);
    else storage.setItem(ACTIVE_JAR_KEY, id);
  } catch (err) {
    console.error('Could not remember the jar.', err);
  }
}

/**
 * True once the first-visit intro was dismissed. When storage is unavailable
 * this returns true, so a visitor who cannot remember the choice is not nagged
 * on every load (the help button still reopens the intro).
 */
export function loadSeenIntro(): boolean {
  try {
    const storage = getStorage();
    if (!storage) return true;
    return storage.getItem(SEEN_INTRO_KEY) === 'true';
  } catch {
    return true;
  }
}

export function saveSeenIntro(): void {
  try {
    const storage = getStorage();
    if (!storage) throw new Error('localStorage is unavailable');
    storage.setItem(SEEN_INTRO_KEY, 'true');
  } catch (err) {
    console.error('Could not remember the intro.', err);
  }
}
