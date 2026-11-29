/**
 * TEMPORARY, DEV ONLY. Seeds demo candies for `npm run dev` with `?demo=N`.
 * Remove this file (and the demo wiring in taskStore.tsx) once task 39
 * (sampleData) lands. Loaded by dynamic import behind import.meta.env.DEV,
 * so it is not part of the production bundle.
 *
 * Jar versus desk split. Cursed candies escape the jar and sit on the desk,
 * and they do not count toward the jar capacity of 40. So the seed has two
 * kinds of extras: a few Cursed ones (the first eight already hold two, and
 * one more extra is Cursed per 25 extras) and many non-cursed ones. For N=45
 * that is 3 Cursed on the desk, 42 non-cursed of which the oldest 40 fill the
 * jar and 2 overflow onto the desk, so one URL shows a full jar, escaped
 * candies and overflow together.
 */
import { MONSTER_KINDS } from '../utils/monsterKind';
import type { PersonCandy, TaskCandy } from '../features/candy/candyTypes';
import { DEFAULT_JAR_IDS, DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS, type DataV2 } from '../features/jars/jarTypes';
import type { MonsterKind, Task } from '../features/tasks/taskTypes';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const DEMO_DEFAULT_COUNT = 8;
/** Above the jar capacity (40) so ?demo=45 shows a full jar plus a desk spill. */
export const DEMO_MAX_COUNT = 60;

interface Spec {
  title: string;
  /** Due date offset from now (ms), or null to use the age path. */
  due: number | null;
  /** Age at now (ms). Only matters for the age path. */
  age: number;
}

/** First eight: one per monster, every stage, both decay paths. */
const BASE: readonly Spec[] = [
  { title: 'Water the cobwebs', due: 5 * DAY, age: DAY }, // Fresh (due)
  { title: 'Polish the moon', due: 30 * HOUR, age: 2 * DAY }, // Dull (due)
  { title: 'Feed the ghost a snack', due: 10 * HOUR, age: 3 * DAY }, // Spooky (due), long title
  { title: 'Knit a spider sweater', due: 1 * HOUR, age: 4 * DAY }, // Haunted (due), long title
  { title: 'Return the haunted library book', due: -3 * DAY, age: 6 * DAY }, // Cursed (due), long title
  { title: 'Dust the bats', due: null, age: 5 * DAY }, // Dull (age)
  { title: 'Tune the creaky stairs', due: null, age: 17 * DAY }, // Haunted (age)
  { title: 'Hug a tombstone', due: null, age: 30 * DAY }, // Cursed (age)
];

/** Extra candies cycle these (not Cursed): due offsets (due path) and ages (age path). */
const EXTRA_DUE = [5 * DAY, 30 * HOUR, 10 * HOUR, 1 * HOUR];
const EXTRA_AGE = [DAY, 5 * DAY, 10 * DAY, 17 * DAY];
/** Every 25th extra (the 25th, 50th) is Cursed, alternating due path and age path. */
const CURSED_EVERY = 25;
const EXTRA_TITLES = [
  'Sort the candy corn',
  'Light a candle',
  'Brew a tiny potion',
  'Wave at the moon',
  'Fluff the ghost pillow',
  'Count the pumpkins',
];

/** Parses `?demo=` from a query string. Null when absent, else 8 to 60 (1 means 8). */
export function parseDemoCount(search: string): number | null {
  const raw = new URLSearchParams(search).get('demo');
  if (raw === null) return null;
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n) || n <= 1) return DEMO_DEFAULT_COUNT;
  return Math.min(n, DEMO_MAX_COUNT);
}

interface PersonSpec {
  name: string;
  jarId: string;
  monster: MonsterKind;
  /** Days between the last contact and now, against a Rhythm of `every` days. */
  ago: number;
  every: number;
  phone?: string;
  email?: string;
  tags?: string[];
  birthdayToday?: boolean;
}

/**
 * Six fake people over the three people jars. Stages from r = ago / every
 * (Fresh under 0.5, Dull under 0.8, Spooky under 1, Haunted up to 1.5, Cursed
 * above): two due (Haunted), one Cursed (both on the desk too), one Spooky,
 * one Dull, and one Fresh with a birthday today (a gift on the desk).
 */
const DEMO_PEOPLE: readonly PersonSpec[] = [
  { name: 'Mina Moonbeam', jarId: DEFAULT_JAR_IDS.friends, monster: 'vampire', ago: 25, every: 14, phone: '555-0142', email: 'mina@example.com', tags: ['coven'] }, // Cursed (1.79)
  { name: 'Wanda Witch', jarId: DEFAULT_JAR_IDS.clients, monster: 'spider', ago: 12, every: 10, phone: '555-0199', tags: ['vip'] }, // Haunted (1.2)
  { name: 'Boris Batley', jarId: DEFAULT_JAR_IDS.leads, monster: 'bat', ago: 9, every: 7, email: 'boris@example.com' }, // Haunted (1.29)
  { name: 'Luna Lantern', jarId: DEFAULT_JAR_IDS.friends, monster: 'pumpkin', ago: 27, every: 30, tags: ['coven'] }, // Spooky (0.9)
  { name: 'Ozzy Owlsworth', jarId: DEFAULT_JAR_IDS.leads, monster: 'mummy', ago: 9, every: 14 }, // Dull (0.64)
  { name: 'Casper Cobweb', jarId: DEFAULT_JAR_IDS.friends, monster: 'skeleton', ago: 2, every: 30, birthdayToday: true }, // Fresh, birthday
];

/** Pure: the six demo people relative to `now`, with stable ids demo-person-1, ... */
export function buildDemoPersons(now: number): PersonCandy[] {
  const today = new Date(now);
  return DEMO_PEOPLE.map((p, i) => {
    const last = now - p.ago * DAY;
    return {
      kind: 'person',
      id: `demo-person-${i + 1}`,
      monster: p.monster,
      createdAt: now - 400 * DAY,
      jarId: p.jarId,
      isSample: false,
      name: p.name,
      phone: p.phone ?? '',
      email: p.email ?? '',
      tags: p.tags ?? [],
      notes: '',
      rhythm: { n: p.every, unit: 'day' },
      importantDates: p.birthdayToday
        ? [{ id: `demo-date-${i + 1}`, kind: 'birthday', month: today.getMonth() + 1, day: today.getDate(), year: 1994 }]
        : [],
      lastContactAt: last,
      snoozedUntil: null,
      history: [{ id: `demo-contact-${i + 1}`, at: last, type: 'call' }],
    };
  });
}

/** Pure: the whole demo document: `count` tasks in To-dos plus the six demo people. */
export function buildDemoData(count: number, now: number): DataV2 {
  const tasks: TaskCandy[] = buildDemoTasks(count, now).map((t) => ({ ...t, kind: 'task', jarId: DEFAULT_JAR_IDS.todos }));
  return {
    version: 2,
    candies: [...tasks, ...buildDemoPersons(now)],
    jars: DEFAULT_JARS.map((j) => ({ ...j })),
    settings: { ...DEFAULT_SETTINGS },
    stats: { ...DEFAULT_STATS },
  };
}

/** Pure: builds `count` demo tasks relative to `now`, with stable ids demo-1, demo-2, ... */
export function buildDemoTasks(count: number, now: number): Task[] {
  const tasks: Task[] = [];
  for (let i = 0; i < count; i++) {
    let spec: Spec;
    if (i < BASE.length) {
      spec = BASE[i]!;
    } else {
      const k = i - BASE.length;
      const title = EXTRA_TITLES[k % EXTRA_TITLES.length]!;
      if ((k + 1) % CURSED_EVERY === 0) {
        const dueCursed = ((k + 1) / CURSED_EVERY) % 2 === 1;
        spec = { title, due: dueCursed ? -3 * DAY : null, age: dueCursed ? 6 * DAY : 30 * DAY };
      } else {
        const step = k >> 1;
        spec = {
          title,
          due: k % 2 === 0 ? EXTRA_DUE[step % EXTRA_DUE.length]! : null,
          age: EXTRA_AGE[step % EXTRA_AGE.length]!,
        };
      }
    }
    tasks.push({
      id: `demo-${i + 1}`,
      title: spec.title,
      dueDate: spec.due === null ? null : now + spec.due,
      monster: MONSTER_KINDS[i % MONSTER_KINDS.length]!,
      isSample: false,
      createdAt: now - spec.age,
      completedAt: null,
    });
  }
  return tasks;
}
