import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CURSED_TASK_CAP, taskOverdueKey } from '../../src/features/desk/selectDesk';
import { JAR_CAPACITY } from '../../src/features/jar/jarGeometry';
import {
  advance,
  diffZoneEvents,
  enqueue,
  initialLidQueue,
  runQueue,
  type LidEvent,
  type ZoneSnapshot,
} from '../../src/features/jar/lidQueue';
import { decayFunction } from '../../src/features/tasks/decayFunction';
import type { Task } from '../../src/features/tasks/taskTypes';
import { layoutPileAt, partitionAt } from './layoutHelper';

/**
 * Cursed tasks escape the jar onto the desk, up to the Cursed Task cap of 3.
 * Validates: Requirement 7.9 (Cursed look), 5.4 and 5.16 (cap of 3), and Requirement 13.2 (jar capacity and overflow).
 * The requirements have no 7.10, so these are tagged with the closest existing ones.
 */
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const taskArb = (i: number): fc.Arbitrary<Task> =>
  fc.record({
    id: fc.constant(`task-${String(i).padStart(4, '0')}`),
    title: fc.constant(`Task ${i}`),
    dueDate: fc.option(fc.integer({ min: -10 * DAY, max: 10 * DAY }).map((d) => NOW + d), { nil: null }),
    monster: fc.constant('pumpkin' as const),
    isSample: fc.constant(false),
    createdAt: fc.integer({ min: 0, max: 40 * DAY }).map((a) => NOW - a),
    completedAt: fc.constant(null),
  });
/** Up to `max` tasks with unique ids, a mix of Cursed and not. */
const tasksUpTo = (max: number) =>
  fc
    .integer({ min: 0, max })
    .chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => taskArb(i))));
const tasksArb = tasksUpTo(120);
const isCursed = (t: Task) => decayFunction(t, NOW) === 'Cursed';
const isEscaping = (t: Task) => isCursed(t) || decayFunction(t, NOW) === 'Haunted';
/** A deterministic, input-order-independent shuffle key. */
const shuffleKey = (t: Task, seed: number) =>
  [...`${t.id}:${seed}`].reduce((h, c) => (h * 131 + c.charCodeAt(0)) % 1_000_003, 7);

/** The partition split the way these tests read it. */
function split(tasks: readonly Task[]) {
  const { inJar, spilled } = partitionAt(tasks, NOW);
  const idOf = (s: (typeof spilled)[number]) => ('candy' in s ? s.candy.id : s.celebration.id);
  return {
    inJar,
    spilled,
    escapedIds: spilled.filter((s) => s.reason === 'cursed').map(idOf),
    overflowIds: spilled.filter((s) => s.reason === 'overflow').map(idOf),
  };
}

describe('partitionJar with Cursed tasks', () => {
  it('Validates: Requirements 5.4, 5.16, 7.9, 13.2 (the 3 most overdue Cursed tasks escape, the rest stay in the pile)', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const { inJar, spilled, escapedIds, overflowIds } = split(tasks);
        const cursed = tasks.filter(isEscaping);
        const expected = cursed
          .slice()
          .sort(
            (a, b) =>
              Number(isCursed(b)) - Number(isCursed(a)) ||
              taskOverdueKey(a) - taskOverdueKey(b) ||
              a.createdAt - b.createdAt ||
              (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
          )
          .slice(0, CURSED_TASK_CAP)
          .map((t) => t.id);
        expect(escapedIds).toEqual(expected);
        // The rest fill the jar (oldest first), then overflow onto the desk.
        const rest = tasks.length - expected.length;
        expect(inJar).toHaveLength(Math.min(rest, JAR_CAPACITY));
        expect(overflowIds).toHaveLength(Math.max(0, rest - JAR_CAPACITY));
        // Escaped first in spill order, each candy placed exactly once.
        expect(spilled.map((s) => s.reason)).toEqual([
          ...escapedIds.map(() => 'cursed'),
          ...overflowIds.map(() => 'overflow'),
        ]);
        expect(new Set([...inJar.map((t) => t.id), ...escapedIds, ...overflowIds]).size).toBe(tasks.length);
      }),
      { numRuns: 100 },
    );
  });
  it('Validates: Requirement 13.2 (the oldest non-escaped candies stay in the jar)', () => {
    fc.assert(
      fc.property(tasksArb, (tasks) => {
        const { inJar } = split(tasks);
        const inJarIds = new Set(inJar.map((t) => t.id));
        const newestInJar = Math.max(-Infinity, ...inJar.map((t) => t.createdAt));
        for (const s of partitionAt(tasks, NOW).spilled) {
          if (s.reason === 'overflow') expect(s.candy.createdAt).toBeGreaterThanOrEqual(newestInJar);
        }
        expect(inJarIds.size).toBe(inJar.length);
      }),
      { numRuns: 100 },
    );
  });
  it('Validates: Requirements 7.9, 13.2 (deterministic, whatever the input order)', () => {
    fc.assert(
      fc.property(tasksArb, fc.integer(), (tasks, seed) => {
        const shuffled = tasks.slice().sort((a, b) => shuffleKey(a, seed) - shuffleKey(b, seed));
        const reversed = tasks.slice().reverse();
        const ids = (ts: Task[]) => {
          const p = partitionAt(ts, NOW);
          return {
            inJar: p.inJar.map((t) => t.id),
            spilled: p.spilled.map((s) => ('candy' in s ? s.candy.id : s.celebration.id)),
          };
        };
        const base = ids(tasks);
        expect(ids(tasks)).toEqual(base);
        expect(ids(shuffled)).toEqual(base);
        expect(ids(reversed)).toEqual(base);
      }),
      { numRuns: 100 },
    );
  });
  it('Validates: Requirements 5.4, 5.16, 7.9, 13.2 (layoutPile puts escaped tasks on the desk, flagged, and keeps the rest in the jar)', () => {
    // Up to 60 tasks keeps the 100 runs fast (the desk scatter sweeps a grid per candy).
    fc.assert(
      fc.property(tasksUpTo(60), fc.boolean(), (tasks, compact) => {
        const entries = layoutPileAt(tasks, compact, NOW);
        const { escapedIds } = split(tasks);
        expect(entries).toHaveLength(tasks.length);
        for (const e of entries) {
          const escaped = escapedIds.includes(e.task.id);
          expect(e.escaped).toBe(escaped);
          if (escaped) {
            expect(e.zone).toBe('desk');
            expect(e.reason).toBe('cursed');
          }
        }
        const stay = tasks.length - escapedIds.length;
        expect(entries.filter((e) => e.zone === 'jar')).toHaveLength(Math.min(stay, JAR_CAPACITY));
      }),
      { numRuns: 100 },
    );
  });
  it('a fourth Cursed task stays in the jar with the Cursed look', () => {
    const cursedTask = (i: number): Task => ({
      id: `c${i}`,
      title: `Old ${i}`,
      dueDate: NOW - (5 + i) * DAY,
      monster: 'bat',
      isSample: false,
      createdAt: NOW - 20 * DAY,
      completedAt: null,
    });
    const entries = layoutPileAt([0, 1, 2, 3].map(cursedTask), false, NOW);
    const onDesk = entries.filter((e) => e.zone === 'desk').map((e) => e.task.id);
    // The most overdue (earliest due date) three escape.
    expect(onDesk.sort()).toEqual(['c1', 'c2', 'c3']);
    expect(entries.find((e) => e.task.id === 'c0')?.zone).toBe('jar');
  });
  it('a saved deskPos pins an escaped candy', () => {
    const cursed: Task = {
      id: 'c',
      title: 'Old one',
      dueDate: NOW - 5 * DAY,
      monster: 'bat',
      isSample: false,
      createdAt: NOW - 9 * DAY,
      completedAt: null,
      deskPos: { x: 300, y: 690 },
    };
    const [entry] = layoutPileAt([cursed], false, NOW);
    expect(entry).toMatchObject({ zone: 'desk', escaped: true, x: 300, y: 690 });
  });
  it('without a clock nothing is due', () => {
    const old: Task = {
      id: 'o',
      title: 'Ancient',
      dueDate: null,
      monster: 'bat',
      isSample: false,
      createdAt: 0,
      completedAt: null,
    };
    expect(partitionAt([old]).inJar).toHaveLength(1);
  });
});
describe('lid queue escape events', () => {
  it('Validates: Requirement 1.7 (an escape opens the lid once and runs in order with adds and removes)', () => {
    const events: LidEvent[] = [
      { kind: 'add', id: 'a' },
      { kind: 'escape', id: 'b' },
      { kind: 'remove', id: 'c' },
    ];
    const trace = runQueue(events);
    expect(trace.filter((t) => t.phase === 'opening').map((t) => t.event)).toEqual(events);
    expect(trace.filter((t) => t.phase === 'closing').map((t) => t.event)).toEqual(events);
    expect(trace.map((t) => t.phase)).toEqual(events.flatMap(() => ['opening', 'open', 'closing']));
  });
  it('holds an escaping candy until the lid is open, then releases it', () => {
    let s = enqueue(initialLidQueue, [{ kind: 'escape', id: 'b' }]);
    expect(s.phase).toBe('opening');
    expect(s.waiting).toEqual(['b']);
    s = advance(s);
    expect(s.phase).toBe('open');
    expect(s.waiting).toEqual([]);
  });
  it('cancels a queued escape when the candy is removed before its turn', () => {
    const s = enqueue(initialLidQueue, [
      { kind: 'add', id: 'a' },
      { kind: 'escape', id: 'b' },
      { kind: 'remove', id: 'b' },
    ]);
    expect(s.pending).toEqual([]);
    expect(s.waiting).toEqual(['a']);
  });
});
describe('diffZoneEvents', () => {
  const snap = (entries: Record<string, ['jar' | 'desk', boolean]>): ZoneSnapshot =>
    new Map(Object.entries(entries).map(([id, [zone, escaped]]) => [id, { zone, escaped }]));
  it('a jar candy that is escaped now on the desk escapes', () => {
    expect(diffZoneEvents(snap({ a: ['jar', false] }), snap({ a: ['desk', true] }))).toEqual([
      { kind: 'escape', id: 'a' },
    ]);
  });
  it('an escaped desk candy that is not any more and is in the jar comes back as an add', () => {
    expect(diffZoneEvents(snap({ a: ['desk', true] }), snap({ a: ['jar', false] }))).toEqual([
      { kind: 'add', id: 'a' },
    ]);
  });
  it('is silent for new candies, overflow shuffles and unchanged zones', () => {
    expect(diffZoneEvents(snap({}), snap({ a: ['desk', true] }))).toEqual([]);
    // Pushed out by an import, not escaped: not an escape.
    expect(diffZoneEvents(snap({ a: ['jar', false] }), snap({ a: ['desk', false] }))).toEqual([]);
    // Overflow candy moves into the jar because room opened up: not a return.
    expect(diffZoneEvents(snap({ a: ['desk', false] }), snap({ a: ['jar', false] }))).toEqual([]);
    expect(diffZoneEvents(snap({ a: ['desk', true] }), snap({ a: ['desk', true] }))).toEqual([]);
  });
});
