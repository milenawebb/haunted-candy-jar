/** Pure types for tasks. Decay stage is derived, never stored on a Task. */
import type { MemberRef } from '../../utils/memberSchema';

export type DecayStage = 'Fresh' | 'Dull' | 'Spooky' | 'Haunted' | 'Cursed';

export type MonsterKind =
  | 'pumpkin'
  | 'mummy'
  | 'skeleton'
  | 'spider'
  | 'frankenstein'
  | 'vampire'
  | 'bat'
  | 'gravestone';

/** A position in jar SVG user units. */
export interface DeskPos {
  x: number;
  y: number;
}

export interface Task {
  id: string; // crypto.randomUUID()
  title: string; // non-empty after trim
  dueDate: number | null; // Unix timestamp ms (real wall-clock), or null
  monster: MonsterKind; // user-chosen or auto-assigned at creation; always set
  isSample: boolean; // true for seeded demo candies
  createdAt: number; // real wall-clock timestamp at creation (ms)
  completedAt: number | null; // real wall-clock timestamp on completion, or null
  /** Where the user dropped this candy on the desk. Only used while it is spilled. */
  deskPos?: DeskPos;
  /** Shared jars only: who added this candy, and who it is for. */
  addedBy?: MemberRef;
  assignedTo?: MemberRef;
}

export interface FocusSession {
  taskId: string;
  durationSeconds: number;
  startedAt: number; // wall-clock Date.now()
  /** Wall-clock time of the current pause, or null (or absent) while the candle burns. */
  pausedAt?: number | null;
  /** Total time (ms) spent in earlier pauses. */
  pausedMs?: number;
}

export interface CreateTaskInput {
  title: string;
  dueDate: number | null;
  monster: MonsterKind | null; // null means auto-assign via taskIdToMonster(id)
  /** Shared jars only: who the candy is for. Ignored in a personal jar. */
  assignedTo?: MemberRef;
}

export interface EditTaskInput {
  title: string;
  dueDate: number | null;
  monster: MonsterKind;
  /** Shared jars only: a member sets it, null clears it, undefined leaves it. */
  assignedTo?: MemberRef | null;
}

/** Ascending severity order. */
export const DECAY_STAGE_ORDER: DecayStage[] = [
  'Fresh',
  'Dull',
  'Spooky',
  'Haunted',
  'Cursed',
];
