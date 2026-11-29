/** Task list export and import helpers. Serialize and deserialize are pure. */
import type { Task } from '../features/tasks/taskTypes';
import type { DataV2 } from '../features/jars/jarTypes';
import { fromImport, toExport } from './migrate';
import { validateTaskList } from './taskSchema';

export function serializeTaskList(tasks: Task[]): string {
  return JSON.stringify(tasks);
}

/** Parses and validates a JSON string. Throws a descriptive Error on failure. */
export function deserializeTaskList(raw: string): Task[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    throw new Error(`Could not read file as JSON: ${reason}`);
  }
  return validateTaskList(parsed);
}

/** Shown when a file cannot be read as a backup. */
export const IMPORT_ERROR = 'That file is not a candy jar backup.';

/** Serializes the full v2 document (candies, jars, settings, stats) for a backup file. */
export function serializeData(data: DataV2): string {
  return toExport(data);
}

/**
 * Parses a backup file (a v2 object or a v1 task array). Pure. Throws an Error
 * with the friendly IMPORT_ERROR message on anything invalid.
 */
export function parseBackup(raw: string): DataV2 {
  try {
    return fromImport(raw);
  } catch {
    throw new Error(IMPORT_ERROR);
  }
}

/** `haunted-candy-jar-YYYY-MM-DD.json` using the local date of `now`. */
export function backupFilename(now: number): string {
  const d = new Date(now);
  const y = String(d.getFullYear()).padStart(4, '0');
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `haunted-candy-jar-${y}-${m}-${day}.json`;
}

/** DOM-touching helper. Only touches the DOM when called. */
export function downloadJson(filename: string, data: string): void {
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
