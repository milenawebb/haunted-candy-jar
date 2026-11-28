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

/** Splits a stored document into the plain Task list and the rest. */
export function splitData(data: DataV2): { tasks: Task[]; extra: StateExtra } {
  const tasks: Task[] = [];
  const persons: PersonCandy[] = [];
  const taskJarIds: Record<string, string> = {};
  for (const c of data.candies) {
    if (c.kind === 'person') {
      persons.push(c);
      continue;
    }
    const copy: Partial<TaskCandy> = { ...c };
    delete copy.kind;
    delete copy.jarId;
    tasks.push(copy as Task);
    taskJarIds[c.id] = c.jarId;
  }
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
    jarId: extra.taskJarIds[t.id] ?? DEFAULT_JAR_IDS.todos,
  }));
  return {
    version: 2,
    candies: [...taskCandies, ...extra.persons],
    jars: extra.jars,
    settings: extra.settings,
    stats: extra.stats,
  };
}
