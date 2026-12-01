/**
 * Pure sample jar for a first visit (Req 9.1, 9.2). 30 clearly fictional
 * candies over the four default jars: 18 people (a realtor's Clients, Leads
 * and Friends) and 12 to-dos. Emails are example.com, phones are 555 numbers.
 * Every decay stage shows up, and the desk is full on the first look:
 *   - 4 due people (3 Cursed, 1 Haunted),
 *   - 2 Cursed to-dos,
 *   - 1 birthday gift today.
 * That is 7 desk items, which is exactly what a phone desk holds, so no
 * "+N more" chip hides any of them on the first look.
 * Several people carry a short history (calls, texts, emails, notes) for the
 * History timeline. All are `isSample: true`, so "Start my own jar"
 * (CLEAR_SAMPLES) removes exactly these and the AI helpers never run for
 * them. They are fictional, so the AI draft helpers work on them too (same
 * daily limit, template fallback when AI is unavailable).
 *
 * Stages come from r = time since the last contact / the Rhythm period
 * (Fresh under 0.5, Dull under 0.8, Spooky under 1, Haunted up to 1.5, Cursed
 * above), so `lastContactAt = now - r * period` picks the stage exactly.
 */
import type { Candy, PersonCandy, TaskCandy } from '../candy/candyTypes';
import { DEFAULT_JAR_IDS, type Stats } from '../jars/jarTypes';
import { previousDayKey } from '../stats/streak';
import type { MonsterKind } from '../tasks/taskTypes';
import type { ContactEntry, ContactType } from './personTypes';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** An older entry, `daysBefore` days before the last contact. */
type Earlier = readonly [daysBefore: number, type: ContactType, note?: string];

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
  /** How the last contact happened, and what was said. Defaults to a call. */
  last?: readonly [type: ContactType, note?: string];
  /** Older contacts, oldest history behind the last one. */
  earlier?: readonly Earlier[];
  /** A plain note jotted down a little after the last contact. */
  jotted?: string;
}

const { clients, leads, friends, todos } = DEFAULT_JAR_IDS;

const PEOPLE: readonly SampleSpec[] = [
  // Due on the desk: Cursed (r over 1.5)
  {
    name: 'Mina Moonbeam', jarId: friends, monster: 'vampire', every: 14, r: 1.8,
    phone: '555-0142', email: 'mina@example.com', tags: ['coven', 'dog person'],
    notes: 'Loves moonlit walks. New puppy named Fang. Her birthday trip is in the spring.',
    last: ['text', 'Sent puppy photos back. She wants a playdate.'],
    earlier: [[16, 'call', 'Caught up about the new job.'], [41, 'email', 'Shared the trail map.']],
    jotted: 'Ask how Fang is settling in.',
  },
  {
    name: 'Cornelius Crypt', jarId: clients, monster: 'gravestone', every: 30, r: 2.1,
    phone: '555-0166', email: 'cornelius@example.com', tags: ['seller', 'vip'],
    notes: 'Selling the old manor on Elm Street. Wants the listing live before the first frost.',
    last: ['call', 'Walked through the price range. He wants to think it over.'],
    earlier: [[24, 'email', 'Sent comparable sales.'], [55, 'call', 'First listing chat.']],
    jotted: 'Photographer is free next Tuesday.',
  },
  {
    name: 'Morticia Maple', jarId: clients, monster: 'spider', every: 21, r: 1.7,
    phone: '555-0173', email: 'morticia@example.com', tags: ['buyer', 'pre-approved'],
    notes: 'Buyer. Three bedrooms near the park, garden a must. Pre-approved up to the budget they gave.',
    last: ['email', 'Sent three new listings with gardens.'],
    earlier: [[19, 'call', 'Toured two houses on Maple Lane.'], [38, 'text', 'Confirmed the pre-approval letter.']],
  },
  // Due on the desk: Haunted (r up to 1.5), and Boris is Dull (not due yet)
  {
    name: 'Wanda Witch', jarId: clients, monster: 'pumpkin', every: 10, r: 1.2,
    phone: '555-0199', email: 'wanda@example.com', tags: ['past client', 'vip'],
    notes: 'Runs the potion shop on Elm Street. Referred two buyers last year, so a thank-you is overdue.',
    last: ['call', 'Thanked her for the referral. She offered coffee.'],
    earlier: [[12, 'text', 'Closing anniversary hello.']],
  },
  {
    name: 'Boris Batley', jarId: leads, monster: 'bat', every: 7, r: 0.7,
    phone: '555-0131', email: 'boris@example.com', tags: ['open house', 'first-time buyer'],
    notes: 'Met at the pumpkin fair open house. Renting now, lease ends in January.',
    last: ['text', 'Sent the first-time buyer checklist.'],
    earlier: [[9, 'other', 'Chatted at the open house.']],
  },
  // Fresh
  {
    name: 'Hazel Hexley', jarId: clients, monster: 'frankenstein', every: 30, r: 0.3,
    phone: '555-0188', email: 'hazel@example.com', tags: ['vip', 'investor'],
    notes: 'Investor with two duplexes. Likes numbers first, stories second.',
    last: ['call', 'Reviewed the rental yields. Wants to see the fourplex.'],
    earlier: [[33, 'email', 'Sent the market report.']],
  },
  {
    name: 'Gus Gravely', jarId: friends, monster: 'skeleton', every: 60, r: 0.1,
    email: 'gus@example.com', tags: ['neighbor'],
    notes: 'Bakes the best bat cookies. Borrowed the ladder in October.',
    last: ['text', 'Cookie swap on Saturday.'],
  },
  {
    name: 'Casper Cobweb', jarId: friends, monster: 'skeleton', every: 30, r: 0.2,
    phone: '555-0123', email: 'casper@example.com', tags: ['college'],
    notes: 'Old college roommate. Always up for a board game night.',
    birthdayToday: true,
    last: ['call', 'Planned the game night.'],
    earlier: [[28, 'text', 'Memes, mostly.']],
  },
  {
    name: 'Ivy Nightshade', jarId: leads, monster: 'spider', every: 14, r: 0.25,
    phone: '555-0152', email: 'ivy@example.com', tags: ['online inquiry', 'downsizing'],
    notes: 'Asked about a condo through the website. Downsizing from a big house in the hills.',
    last: ['email', 'Sent the condo list and a tour invite.'],
  },
  {
    name: 'Pip Pumpkinseed', jarId: clients, monster: 'pumpkin', every: 30, r: 0.4,
    phone: '555-0109', email: 'pip@example.com', tags: ['buyer', 'family'],
    notes: 'Closing next month on the yellow bungalow. Two kids, one very loud beagle.',
    last: ['call', 'Confirmed the inspection date.'],
    earlier: [[10, 'text', 'Sent the lender contact.'], [22, 'other', 'Met at the walkthrough.']],
    jotted: 'Bring a housewarming pumpkin.',
  },
  // Dull
  {
    name: 'Ozzy Owlsworth', jarId: leads, monster: 'mummy', every: 14, r: 0.65,
    email: 'ozzy@example.com', tags: ['referral'],
    notes: 'Night owl. Prefers email, never calls before noon. Referred by Wanda.',
    last: ['email', 'Introduced myself and offered a coffee chat.'],
  },
  {
    name: 'Delphine Dusk', jarId: clients, monster: 'vampire', every: 30, r: 0.7,
    phone: '555-0120', email: 'delphine@example.com', tags: ['past client'],
    notes: 'Bought the townhouse two summers ago. Mentioned a cousin who may want to sell.',
    last: ['text', 'Checked in about the cousin. She will ask around.'],
  },
  {
    name: 'Rowan Raven', jarId: friends, monster: 'bat', every: 45, r: 0.6,
    phone: '555-0177', tags: ['hiking'],
    notes: 'Trail buddy. Owes me a map of the ridge loop.',
    last: ['text', 'Picked a Sunday for the hike.'],
  },
  {
    name: 'Basil Bramble', jarId: leads, monster: 'frankenstein', every: 14, r: 0.75,
    phone: '555-0138', email: 'basil@example.com', tags: ['open house'],
    notes: 'Came to the Birch Street open house twice. Likes the kitchen, worries about the roof.',
    last: ['call', 'Explained the roof inspection report.'],
  },
  // Spooky
  {
    name: 'Luna Lantern', jarId: friends, monster: 'pumpkin', every: 30, r: 0.9,
    phone: '555-0117', tags: ['coven'],
    notes: 'Lantern maker at the night market. Sells out every October.',
    last: ['text', 'Asked about a lantern for the open house porch.'],
  },
  {
    name: 'Fenwick Fog', jarId: clients, monster: 'mummy', every: 30, r: 0.9,
    phone: '555-0184', email: 'fenwick@example.com', tags: ['seller', 'relocating'],
    notes: 'Relocating for work in spring. Wants a quick, quiet sale.',
    last: ['call', 'Talked timing. List in February.'],
    earlier: [[27, 'email', 'Sent the listing agreement draft.']],
  },
  {
    name: 'Opal Ember', jarId: leads, monster: 'gravestone', every: 14, r: 0.85,
    email: 'opal@example.com', tags: ['sphere', 'newsletter'],
    notes: 'Signed up for the market newsletter. Curious about rates, not ready yet.',
    last: ['email', 'Sent the rate update.'],
  },
  {
    name: 'Thistle Thorne', jarId: friends, monster: 'spider', every: 45, r: 0.88,
    phone: '555-0165', email: 'thistle@example.com', tags: ['book club'],
    notes: 'Book club host. Next pick is a ghost story.',
    last: ['text', 'Said I would bring snacks.'],
  },
];

interface TaskSpec {
  title: string;
  monster: MonsterKind;
  /** Due date offset from now (ms), or null for the age path. */
  due: number | null;
  /** Age at now (ms). Matters for the age path, and orders the jar. */
  age: number;
}

const TASKS: readonly TaskSpec[] = [
  // Cursed (more than a day past due): these escape onto the desk
  { title: 'Return the haunted library book', monster: 'gravestone', due: -3 * DAY, age: 8 * DAY },
  { title: 'Renew the broom license', monster: 'bat', due: -5 * DAY, age: 12 * DAY },
  // Haunted (due within two hours)
  { title: 'Sign the staging contract', monster: 'mummy', due: 1 * HOUR, age: 4 * DAY },
  // Spooky (due within a day)
  { title: 'Mail the closing gifts', monster: 'pumpkin', due: 10 * HOUR, age: 3 * DAY },
  { title: 'Restock the candy bowl', monster: 'skeleton', due: 20 * HOUR, age: 2 * DAY },
  // Dull (due in one to two days)
  { title: 'Book the listing photographer', monster: 'spider', due: 30 * HOUR, age: 2 * DAY },
  { title: 'Wash the hearse', monster: 'vampire', due: 40 * HOUR, age: DAY },
  // Fresh
  { title: 'Carve the welcome pumpkin', monster: 'pumpkin', due: 5 * DAY, age: DAY },
  { title: 'Write the open house sign', monster: 'frankenstein', due: 4 * DAY, age: 2 * DAY },
  { title: 'Order cobweb spray', monster: 'spider', due: null, age: DAY },
  { title: 'Pick up the spare keys', monster: 'skeleton', due: 6 * DAY, age: DAY },
  { title: 'Plan the party playlist', monster: 'bat', due: null, age: 2 * DAY },
];

/** Sample ids are stable, so tests and the intro can point at them. */
export const SAMPLE_ID_PREFIX = 'sample-';

const HALF_HOUR = 30 * 60 * 1000;
/** Sample due times sit on the half hour ("Due 4:30 PM"), like times people actually pick. */
export const roundToHalfHour = (ms: number): number => Math.round(ms / HALF_HOUR) * HALF_HOUR;

/**
 * The sample's stats: a 6 day streak (best 14) whose last reach-out was yesterday, so the
 * streak is current but today is not "Cleared" yet (4 people are waiting on the desk).
 * "Start my own jar" resets the stats with the samples.
 */
export function sampleStats(now: number): Stats {
  return { streak: 6, bestStreak: 14, lastContactDay: previousDayKey(now) };
}

export function sampleCandies(now: number): Candy[] {
  const today = new Date(now);
  const persons: PersonCandy[] = PEOPLE.map((p, i) => {
    const n = i + 1;
    const lastAt = Math.round(now - p.r * p.every * DAY);
    const [lastType, lastNote] = p.last ?? (['call'] as const);
    const entries: ContactEntry[] = [
      ...(p.earlier ?? []).map(([daysBefore, type, note], k): ContactEntry => ({
        id: `${SAMPLE_ID_PREFIX}contact-${n}-e${k}`,
        at: Math.round(lastAt - daysBefore * DAY),
        type,
        ...(note ? { note } : {}),
      })),
      {
        id: `${SAMPLE_ID_PREFIX}contact-${n}`,
        at: lastAt,
        type: lastType,
        ...(lastNote ? { note: lastNote } : {}),
      },
    ];
    // Stored oldest first. A plain note never changes the last contact time.
    if (p.jotted) {
      entries.push({ id: `${SAMPLE_ID_PREFIX}contact-${n}-note`, at: lastAt + 6 * HOUR, type: 'note', note: p.jotted });
    }
    entries.sort((a, b) => a.at - b.at);
    return {
      kind: 'person',
      id: `${SAMPLE_ID_PREFIX}person-${n}`,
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
        ? [{ id: `${SAMPLE_ID_PREFIX}date-${n}`, kind: 'birthday', month: today.getMonth() + 1, day: today.getDate(), year: 1994 }]
        : [],
      lastContactAt: lastAt,
      snoozedUntil: null,
      history: entries,
    };
  });
  const tasks: TaskCandy[] = TASKS.map((t, i) => ({
    kind: 'task',
    id: `${SAMPLE_ID_PREFIX}task-${i + 1}`,
    title: t.title,
    dueDate: t.due === null ? null : roundToHalfHour(now + t.due),
    monster: t.monster,
    isSample: true,
    createdAt: now - t.age,
    completedAt: null,
    jarId: todos,
  }));
  return [...persons, ...tasks];
}
