/**
 * Pure sample shared jar, "Family chores" (Req 8.2, 8.3). It looks shared (the
 * shared icon, three fake members, Bubbles, "Added by" and "For" lines) but it
 * is never sent anywhere: its marker has `sample: true`, it has no room and no
 * entry in `hcj_shared`, so no request is ever made for it. "Start my own jar"
 * (CLEAR_SAMPLES) removes the jar and every candy in it.
 *
 * Everything here is Fresh or Dull, so the first look of the desk stays as it
 * is. The members are fictional.
 */
import type { Candy, PersonCandy, TaskCandy } from '../candy/candyTypes'
import type { Jar } from '../jars/jarTypes'
import type { MemberRef } from '../../utils/memberSchema'
import type { MonsterKind } from '../tasks/taskTypes'
import { SAMPLE_ID_PREFIX, roundToHalfHour } from './sampleCandies'

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

export const SAMPLE_SHARED_JAR_ID = `${SAMPLE_ID_PREFIX}jar-family`
export const SAMPLE_SHARED_JAR_NAME = 'Family chores'
/** The room id marker of the sample jar. No room with this id exists. */
export const SAMPLE_ROOM_ID = 'sample'

export const SAMPLE_MEMBERS: readonly MemberRef[] = [
  { id: `${SAMPLE_ID_PREFIX}member-mina`, name: 'Mina', color: 'grape' },
  { id: `${SAMPLE_ID_PREFIX}member-otis`, name: 'Otis', color: 'slime' },
  { id: `${SAMPLE_ID_PREFIX}member-pearl`, name: 'Pearl', color: 'candle' },
]
const [mina, otis, pearl] = SAMPLE_MEMBERS as readonly [MemberRef, MemberRef, MemberRef]

/** The sample jar, placed after `order - 1` other jars. */
export function sampleSharedJar(order: number): Jar {
  return {
    id: SAMPLE_SHARED_JAR_ID,
    name: SAMPLE_SHARED_JAR_NAME,
    defaultRhythm: null,
    order,
    shared: { roomId: SAMPLE_ROOM_ID, role: 'member', sample: true },
  }
}

interface ChoreSpec {
  title: string
  monster: MonsterKind
  /** Due date offset from now (ms), or null. */
  due: number | null
  addedBy: MemberRef
  assignedTo?: MemberRef
}

const CHORES: readonly ChoreSpec[] = [
  { title: 'Take out the cobweb bins', monster: 'gravestone', due: 3 * DAY, addedBy: mina, assignedTo: otis },
  { title: 'Feed the ghost cat', monster: 'bat', due: null, addedBy: otis },
  { title: 'Water the moon flowers', monster: 'pumpkin', due: 4 * DAY, addedBy: pearl, assignedTo: mina },
  { title: 'Fold the capes', monster: 'mummy', due: 5 * DAY, addedBy: mina },
  { title: 'Bake bat cookies', monster: 'skeleton', due: 2 * DAY, addedBy: pearl, assignedTo: pearl },
  { title: 'Sweep the attic', monster: 'spider', due: 6 * DAY, addedBy: otis, assignedTo: mina },
  { title: 'Carve the porch pumpkins', monster: 'pumpkin', due: 3 * DAY, addedBy: mina, assignedTo: otis },
  { title: 'Polish the crystal ball', monster: 'frankenstein', due: null, addedBy: pearl },
  { title: 'Restock candle wax', monster: 'vampire', due: 4 * DAY + 12 * HOUR, addedBy: otis, assignedTo: pearl },
]

export function sampleSharedCandies(now: number): Candy[] {
  const tasks: TaskCandy[] = CHORES.map((c, i) => ({
    kind: 'task',
    id: `${SAMPLE_ID_PREFIX}shared-task-${i + 1}`,
    title: c.title,
    dueDate: c.due === null ? null : roundToHalfHour(now + c.due),
    monster: c.monster,
    isSample: true,
    createdAt: now - (i + 1) * HOUR,
    completedAt: null,
    jarId: SAMPLE_SHARED_JAR_ID,
    addedBy: c.addedBy,
    ...(c.assignedTo ? { assignedTo: c.assignedTo } : {}),
  }))
  const lastAt = Math.round(now - 0.3 * 30 * DAY)
  const grandma: PersonCandy = {
    kind: 'person',
    id: `${SAMPLE_ID_PREFIX}shared-person-1`,
    monster: 'vampire',
    createdAt: now - 60 * DAY,
    jarId: SAMPLE_SHARED_JAR_ID,
    isSample: true,
    name: 'Grandma Gloom',
    phone: '555-0101',
    email: 'grandma@example.com',
    tags: ['family'],
    notes: 'Sunday soup. Loves a postcard.',
    rhythm: { n: 30, unit: 'day' },
    importantDates: [],
    lastContactAt: lastAt,
    snoozedUntil: null,
    history: [{ id: `${SAMPLE_ID_PREFIX}shared-contact-1`, at: lastAt, type: 'call', note: 'Soup recipe swap.' }],
    addedBy: pearl,
    assignedTo: otis,
  }
  return [...tasks, grandma]
}
