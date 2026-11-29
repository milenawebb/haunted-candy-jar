import { useMemo } from 'react'
import { resolveActiveJar } from '../features/jars/jarRules'
import { joinData } from '../features/tasks/stateData'
import { useTaskStore } from '../features/tasks/taskStore'

/** The id of the jar being shown (the saved choice, else the first jar with candies, else the first jar). */
export function useActiveJar(): string | null {
  const { state } = useTaskStore()
  const { tasks, extra, activeJarId } = state
  return useMemo(
    () => resolveActiveJar(extra.jars, joinData(tasks, extra).candies, activeJarId),
    [tasks, extra, activeJarId],
  )
}
