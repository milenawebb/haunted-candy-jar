/** Pure bridge between the stored `DataV2` document and the app state's `tasks` list. */
import type { PersonCandy, TaskCandy } from '../candy/candyTypes';
import type { DataV2, Jar, Settings, Stats } from '../jars/jarTypes';
import { DEFAULT_JAR_IDS, DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../jars/jarTypes';
import type { Task } from './taskTypes';

/** Everything in `DataV2` that the Task-only UI does not edit yet. */
export interface StateExtra {
  jars: Jar[];
  settings: Settings;
  stats: Stats;
  persons: PersonCandy[];
  /** Jar of each Task by id. A Task not listed lives in the To-dos jar. */
  taskJarIds: Record<string, string>;
}

export const emptyExtra: StateExtra = {
  jars: DEFAULT_JARS.map((j) => ({ ...j })),
  settings: { ...DEFAULT_SETTINGS },
  stats: { ...DEFAULT_STATS },
  persons: [],
  taskJarIds: {},
};

/** The jar of a Task, reading own keys only (an id such as "__proto__" is safe). To-dos when unlisted. */
export function taskJarIdOf(extra: Pick<StateExtra, 'taskJarIds'>, id: string): string {
  return Object.prototype.hasOwnProperty.call(extra.taskJarIds, id)
    ? (extra.taskJarIds[id] as string)
    : DEFAULT_JAR_IDS.todos;
}

/** Splits a stored document into the plain Task list and the rest. */
export function splitData(data: DataV2): { tasks: Task[]; extra: StateExtra } {
  const tasks: Task[] = [];
  const persons: PersonCandy[] = [];
  const jarEntries: [string, string][] = [];
  for (const c of data.candies) {
    if (c.kind === 'person') {
      persons.push(c);
      continue;
    }
    const copy: Partial<TaskCandy> = { ...c };
    delete copy.kind;
    delete copy.jarId;
    tasks.push(copy as Task);
    jarEntries.push([c.id, c.jarId]);
  }
  // fromEntries defines own keys, so an id such as "__proto__" is stored as
  // data and never replaces the prototype (plain assignment would).
  const taskJarIds: Record<string, string> = Object.fromEntries(jarEntries);
  return {
    tasks,
    extra: { jars: data.jars, settings: data.settings, stats: data.stats, persons, taskJarIds },
  };
}

/** Joins the Task list and the rest back into a stored document. */
export function joinData(tasks: Task[], extra: StateExtra): DataV2 {
  const taskCandies: TaskCandy[] = tasks.map((t) => ({
    ...t,
    kind: 'task' as const,
    jarId: taskJarIdOf(extra, t.id),
  }));
  return {
    version: 2,
    candies: [...taskCandies, ...extra.persons],
    jars: extra.jars,
    settings: extra.settings,
    stats: extra.stats,
  };
}
