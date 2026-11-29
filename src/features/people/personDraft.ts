/** Pure form drafts for Persons: what the user typed, and its conversion to a PersonInput. */
import type { Jar } from '../jars/jarTypes';
import type { MonsterKind } from '../tasks/taskTypes';
import type {
  ImportantDate,
  ImportantDateKind,
  PersonCandy,
  PersonInput,
  RhythmUnit,
} from './personTypes';

/** Used when no jar offers a default Rhythm. */
export const FALLBACK_RHYTHM = { n: 30, unit: 'day' } as const;

export interface DateDraft {
  id: string;
  kind: ImportantDateKind;
  /** Only used when kind is 'custom'. */
  label: string;
  month: string;
  day: string;
  /** A stored year is carried through unchanged (there is no field for it). */
  year?: number;
}

export interface PersonDraft {
  name: string;
  phone: string;
  email: string;
  /** Comma separated. */
  tags: string;
  notes: string;
  rhythmN: string;
  rhythmUnit: RhythmUnit;
  /** True once the user has typed a Rhythm, so a jar change no longer overwrites it. */
  rhythmTouched: boolean;
  jarId: string;
  dates: DateDraft[];
  /** null means auto (taskIdToMonster). */
  monster: MonsterKind | null;
}

/** Jars in display order. */
export function sortedJars(jars: readonly Jar[]): Jar[] {
  return jars.slice().sort((a, b) => a.order - b.order);
}

/** The jar a new Person starts in: the first jar that has a default Rhythm, else the first jar. */
export function defaultPersonJar(jars: readonly Jar[]): Jar | undefined {
  const sorted = sortedJars(jars);
  return sorted.find((j) => j.defaultRhythm !== null) ?? sorted[0];
}

/**
 * `preferredJarId` is the jar being shown. It is used when that jar has a
 * default Rhythm (a people jar); a jar without one (To-dos) falls back to
 * defaultPersonJar.
 */
export function newPersonDraft(jars: readonly Jar[], preferredJarId?: string | null): PersonDraft {
  const preferred = jars.find((j) => j.id === preferredJarId && j.defaultRhythm !== null);
  const jar = preferred ?? defaultPersonJar(jars);
  const rhythm = jar?.defaultRhythm ?? FALLBACK_RHYTHM;
  return {
    name: '',
    phone: '',
    email: '',
    tags: '',
    notes: '',
    rhythmN: String(rhythm.n),
    rhythmUnit: rhythm.unit,
    rhythmTouched: false,
    jarId: jar?.id ?? '',
    dates: [],
    monster: null,
  };
}

/**
 * Picks a jar. Prefills the Rhythm from the jar default unless the user has
 * already entered one, or the jar has no default.
 */
export function withJar(draft: PersonDraft, jars: readonly Jar[], jarId: string): PersonDraft {
  const rhythm = jars.find((j) => j.id === jarId)?.defaultRhythm ?? null;
  if (draft.rhythmTouched || !rhythm) return { ...draft, jarId };
  return { ...draft, jarId, rhythmN: String(rhythm.n), rhythmUnit: rhythm.unit };
}

/**
 * The draft for editing an existing Person. The Rhythm counts as touched, so
 * moving the Person to another jar never overwrites its own Rhythm.
 */
export function personToDraft(person: PersonCandy): PersonDraft {
  return {
    name: person.name,
    phone: person.phone,
    email: person.email,
    tags: person.tags.join(', '),
    notes: person.notes,
    rhythmN: String(person.rhythm.n),
    rhythmUnit: person.rhythm.unit,
    rhythmTouched: true,
    jarId: person.jarId,
    dates: person.importantDates.map((d) => ({
      id: d.id,
      kind: d.kind,
      label: d.label ?? '',
      month: String(d.month),
      day: String(d.day),
      ...(d.year !== undefined ? { year: d.year } : {}),
    })),
    monster: person.monster,
  };
}

export function newDateDraft(id: string): DateDraft {
  return { id, kind: 'birthday', label: '', month: '1', day: '' };
}

/** A whole-number string to a number. Blank or junk gives NaN (which validation rejects). */
function toNumber(text: string): number {
  return text.trim() === '' ? Number.NaN : Number(text);
}

export function splitTags(text: string): string[] {
  return text.split(',');
}

/** The draft as a PersonInput. Values are raw: validatePersonInput trims, normalizes and checks them. */
export function draftToInput(draft: PersonDraft): PersonInput {
  const importantDates: ImportantDate[] = draft.dates.map((d) => {
    const label = d.kind === 'custom' ? d.label.trim() : '';
    return {
      id: d.id,
      kind: d.kind,
      ...(label.length > 0 ? { label } : {}),
      month: toNumber(d.month),
      day: toNumber(d.day),
      ...(d.year !== undefined ? { year: d.year } : {}),
    };
  });
  return {
    name: draft.name,
    phone: draft.phone,
    email: draft.email,
    tags: splitTags(draft.tags),
    notes: draft.notes,
    rhythm: { n: toNumber(draft.rhythmN), unit: draft.rhythmUnit },
    importantDates,
  };
}
