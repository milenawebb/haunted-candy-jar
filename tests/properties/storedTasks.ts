import type { Task } from '../../src/features/tasks/taskTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/** The Tasks currently saved in `hcj_data` (kind and jarId removed), or [] when nothing is saved. */
export function storedTasks(): Task[] {
  const raw = window.localStorage.getItem(DATA_KEY)
  if (!raw) return []
  const data = JSON.parse(raw) as { candies: Array<Task & { kind: string; jarId: string }> }
  return data.candies
    .filter((c) => c.kind === 'task')
    .map((c) => {
      const copy: Partial<typeof c> = { ...c }
      delete copy.kind
      delete copy.jarId
      return copy as Task
    })
}
