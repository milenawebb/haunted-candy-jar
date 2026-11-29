/**
 * Pure sample jar for a first visit (Req 9.1, 9.2). Clearly fictional people
 * (example.com emails, 555 numbers) over the default jars, covering every
 * decay stage, one with a birthday today, plus two sample to-dos. All are
 * `isSample: true`, so "Start my own jar" (CLEAR_SAMPLES) removes exactly
 * these and the AI helpers never run for them (Req 9.6).
 *
 * Stages come from r = time since the last contact / the Rhythm period
 * (Fresh under 0.5, Dull under 0.8, Spooky under 1, Haunted up to 1.5, Cursed
 * above), so `lastContactAt = now - r * period` picks the stage exactly.
 */
import type { Candy, PersonCandy, TaskCandy } from '../candy/candyTypes';
import { DEFAULT_JAR_IDS } from '../jars/jarTypes';
import type { MonsterKind } from '../tasks/taskTypes';

const DAY = 24 * 60 * 60 * 1000;

interface SampleSpec {
  name: string;
  jarId: string;
  monster: MonsterKind;
  every: number;
  /** r: how far through the Rhythm the last contact is. */
  r: number;
  phone?: string;
  email?: string;
  tags?: string[];
  notes?: string;
  birthdayToday?: boolean;
}

const PEOPLE: readonly SampleSpec[] = [
  { name: 'Mina Moonbeam', jarId: DEFAULT_JAR_IDS.friends, monster: 'vampire', every: 14, r: 1.8, phone: '555-0142', email: 'mina@example.com', tags: ['coven'], notes: 'Loves moonlit walks. New puppy named Fang.' }, // Cursed
  { name: 'Wanda Witch', jarId: DEFAULT_JAR_IDS.clients, monster: 'spider', every: 10, r: 1.2, phone: '555-0199', email: 'wanda@example.com', tags: ['vip'], notes: 'Runs the potion shop on Elm Street.' }, // Haunted
  { name: 'Boris Batley', jarId: DEFAULT_JAR_IDS.leads, monster: 'bat', every: 7, r: 1.3, email: 'boris@example.com', notes: 'Met at the pumpkin fair.' }, // Haunted
  { name: 'Luna Lantern', jarId: DEFAULT_JAR_IDS.friends, monster: 'pumpkin', every: 30, r: 0.9, phone: '555-0117', tags: ['coven'] }, // Spooky
  { name: 'Ozzy Owlsworth', jarId: DEFAULT_JAR_IDS.leads, monster: 'mummy', every: 14, r: 0.65, email: 'ozzy@example.com', notes: 'Night owl. Prefers email.' }, // Dull
  { name: 'Hazel Hexley', jarId: DEFAULT_JAR_IDS.clients, monster: 'frankenstein', every: 30, r: 0.3, phone: '555-0188', tags: ['vip'] }, // Fresh
  { name: 'Gus Gravely', jarId: DEFAULT_JAR_IDS.friends, monster: 'gravestone', every: 60, r: 0.1, email: 'gus@example.com', notes: 'Bakes the best bat cookies.' }, // Fresh
  { name: 'Casper Cobweb', jarId: DEFAULT_JAR_IDS.friends, monster: 'skeleton', every: 30, r: 0.2, phone: '555-0123', birthdayToday: true }, // Fresh, birthday today
];

/** Sample ids are stable, so tests and the intro can point at them. */
export const SAMPLE_ID_PREFIX = 'sample-';

export function sampleCandies(now: number): Candy[] {
  const today = new Date(now);
  const persons: PersonCandy[] = PEOPLE.map((p, i) => {
    const last = Math.round(now - p.r * p.every * DAY);
    return {
      kind: 'person',
      id: `${SAMPLE_ID_PREFIX}person-${i + 1}`,
      monster: p.monster,
      createdAt: now - 400 * DAY,
      jarId: p.jarId,
      isSample: true,
      name: p.name,
      phone: p.phone ?? '',
      email: p.email ?? '',
      tags: p.tags ?? [],
      notes: p.notes ?? '',
      rhythm: { n: p.every, unit: 'day' },
      importantDates: p.birthdayToday
        ? [{ id: `${SAMPLE_ID_PREFIX}date-${i + 1}`, kind: 'birthday', month: today.getMonth() + 1, day: today.getDate(), year: 1994 }]
        : [],
      lastContactAt: last,
      snoozedUntil: null,
      history: [{ id: `${SAMPLE_ID_PREFIX}contact-${i + 1}`, at: last, type: i % 2 === 0 ? 'call' : 'text' }],
    };
  });
  const tasks: TaskCandy[] = [
    { kind: 'task', id: `${SAMPLE_ID_PREFIX}task-1`, title: 'Carve the welcome pumpkin', dueDate: now + 5 * DAY, monster: 'pumpkin', isSample: true, createdAt: now - DAY, completedAt: null, jarId: DEFAULT_JAR_IDS.todos },
    { kind: 'task', id: `${SAMPLE_ID_PREFIX}task-2`, title: 'Return the haunted library book', dueDate: now - 3 * DAY, monster: 'gravestone', isSample: true, createdAt: now - 6 * DAY, completedAt: null, jarId: DEFAULT_JAR_IDS.todos },
  ];
  return [...persons, ...tasks];
}
