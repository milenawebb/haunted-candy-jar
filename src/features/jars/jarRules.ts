/**
 * Pure jar rules (Req 6.3 to 6.6). No DOM, no clock, no ids generated here:
 * a new jar's id comes in from the caller. Every function returns a new list
 * or an error and never mutates its input.
 */
import type { Candy } from '../candy/candyTypes';
import { isValidRhythm, type Rhythm } from '../people/personTypes';
import { ALL_JARS_ID, type Jar } from './jarTypes';

export const JAR_NAME_MAX = 30;

export type JarResult = { ok: true; jars: Jar[] } | { ok: false; error: string };

/** Jars in display order (by `order`, ties by id). */
export function jarsInOrder(jars: readonly Jar[]): Jar[] {
  return jars.slice().sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Renumbers `order` to 0, 1, 2, ... in display order. */
export function densify(jars: readonly Jar[]): Jar[] {
  return jarsInOrder(jars).map((j, i) => (j.order === i ? j : { ...j, order: i }));
}

/**
 * Checks a jar name: 1 to 30 characters after trimming and not equal to
 * another jar's name ignoring case. `exceptId` is the jar being renamed.
 */
export function validateJarName(
  name: string,
  jars: readonly Jar[],
  exceptId?: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const value = name.trim();
  if (value.length === 0) return { ok: false, error: 'Every jar needs a name.' };
  if (value.length > JAR_NAME_MAX) return { ok: false, error: `Keep the name under ${JAR_NAME_MAX} characters.` };
  const lower = value.toLowerCase();
  if (jars.some((j) => j.id !== exceptId && j.name.trim().toLowerCase() === lower)) {
    return { ok: false, error: 'A jar with that name already exists.' };
  }
  return { ok: true, value };
}

function validRhythmOrNull(r: Rhythm | null): boolean {
  return r === null || isValidRhythm(r);
}

/**
 * Jars whose shared marker has no credentials on this device (storage cleared, a
 * restored backup, another browser) are personal jars. The sample jar needs none.
 */
export function sanitizeSharedJars(jars: readonly Jar[], hasCredentials: (jarId: string) => boolean): Jar[] {
  return jars.map((j) => {
    if (!j.shared || j.shared.sample || hasCredentials(j.id)) return j;
    const { shared: _shared, ...personal } = j;
    void _shared;
    return personal;
  });
}

/** True when a candy of jar `jarId` belongs in the view `shown` ("All jars" holds every candy). */
export function isInShownJar(jarId: string, shown: string | null): boolean {
  return shown === ALL_JARS_ID || jarId === shown;
}

/** Adds a jar at the end. */
export function createJar(
  jars: readonly Jar[],
  input: { id: string; name: string; defaultRhythm: Rhythm | null },
): JarResult {
  if (input.id.length === 0 || jars.some((j) => j.id === input.id)) {
    return { ok: false, error: 'That jar already exists.' };
  }
  const name = validateJarName(input.name, jars);
  if (!name.ok) return name;
  if (!validRhythmOrNull(input.defaultRhythm)) return { ok: false, error: 'Pick a whole number from 1 to 365.' };
  const dense = densify(jars);
  return {
    ok: true,
    jars: [...dense, { id: input.id, name: name.value, defaultRhythm: input.defaultRhythm, order: dense.length }],
  };
}

export function renameJar(jars: readonly Jar[], id: string, name: string): JarResult {
  if (!jars.some((j) => j.id === id)) return { ok: false, error: 'That jar is gone.' };
  const v = validateJarName(name, jars, id);
  if (!v.ok) return v;
  return { ok: true, jars: jars.map((j) => (j.id === id ? { ...j, name: v.value } : j)) };
}

export function setJarRhythm(jars: readonly Jar[], id: string, rhythm: Rhythm | null): JarResult {
  if (!jars.some((j) => j.id === id)) return { ok: false, error: 'That jar is gone.' };
  if (!validRhythmOrNull(rhythm)) return { ok: false, error: 'Pick a whole number from 1 to 365.' };
  return {
    ok: true,
    jars: jars.map((j) => (j.id === id ? { ...j, defaultRhythm: rhythm ? { n: rhythm.n, unit: rhythm.unit } : null } : j)),
  };
}

/** How many candies live in a jar. */
export function countInJar(candies: readonly Pick<Candy, 'jarId'>[], jarId: string): number {
  let n = 0;
  for (const c of candies) if (c.jarId === jarId) n++;
  return n;
}

/**
 * Why a jar cannot be deleted right now (with `moveTo` given, its candies
 * would move there first), or null when it can.
 */
export function deleteBlocker(
  jars: readonly Jar[],
  candies: readonly Pick<Candy, 'jarId'>[],
  id: string,
  moveTo?: string,
): string | null {
  const jar = jars.find((j) => j.id === id);
  if (!jar) return 'That jar is gone.';
  if (jar.shared?.sample) return 'Use "Start my own jar" to clear it.';
  if (jar.shared) return jar.shared.role === 'owner' ? 'Stop sharing it first.' : 'Leave it first.';
  if (jars.length <= 1) return 'Keep at least one jar.';
  if (moveTo !== undefined) {
    if (moveTo === id || !jars.some((j) => j.id === moveTo)) return 'Pick another jar for its candies.';
    return null;
  }
  const n = countInJar(candies, id);
  if (n > 0) return `Move its ${n === 1 ? 'candy' : `${n} candies`} to another jar first.`;
  return null;
}

/** Removes a jar (see deleteBlocker) and keeps `order` dense. Moving candies is the caller's part. */
export function deleteJar(
  jars: readonly Jar[],
  candies: readonly Pick<Candy, 'jarId'>[],
  id: string,
  moveTo?: string,
): JarResult {
  const blocker = deleteBlocker(jars, candies, id, moveTo);
  if (blocker) return { ok: false, error: blocker };
  return { ok: true, jars: densify(jars.filter((j) => j.id !== id)) };
}

/** Puts the jars in the order of `ids`, which must list every jar exactly once. */
export function reorderJars(jars: readonly Jar[], ids: readonly string[]): JarResult {
  const byId = new Map(jars.map((j) => [j.id, j] as const));
  if (ids.length !== jars.length || new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id))) {
    return { ok: false, error: 'That order is missing a jar.' };
  }
  return { ok: true, jars: ids.map((id, i) => ({ ...byId.get(id)!, order: i })) };
}

/** Moves one jar up (-1) or down (+1) in display order. At an end it is a no-op. */
export function moveJar(jars: readonly Jar[], id: string, delta: -1 | 1): JarResult {
  const ids = jarsInOrder(jars).map((j) => j.id);
  const at = ids.indexOf(id);
  if (at < 0) return { ok: false, error: 'That jar is gone.' };
  const to = at + delta;
  if (to < 0 || to >= ids.length) return { ok: true, jars: densify(jars) };
  [ids[at], ids[to]] = [ids[to]!, ids[at]!];
  return reorderJars(jars, ids);
}

/**
 * The jar to show: `preferred` if it exists, else the first jar (in order)
 * that has candies, else the first jar. Null only when there are no jars.
 */
export function resolveActiveJar(
  jars: readonly Jar[],
  candies: readonly Pick<Candy, 'jarId'>[],
  preferred: string | null,
): string | null {
  if (preferred === ALL_JARS_ID && jars.length > 0) return ALL_JARS_ID;
  if (preferred !== null && jars.some((j) => j.id === preferred)) return preferred;
  const ordered = jarsInOrder(jars);
  const withCandy = ordered.find((j) => countInJar(candies, j.id) > 0);
  return (withCandy ?? ordered[0])?.id ?? null;
}
