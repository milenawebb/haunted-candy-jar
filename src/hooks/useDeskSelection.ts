import { useMemo } from 'react'
import type { Candy } from '../features/candy/candyTypes'
import { selectDesk, type DeskSelection } from '../features/desk/selectDesk'
import { joinData } from '../features/tasks/stateData'
import { useTaskStore } from '../features/tasks/taskStore'
import { useHauntClock } from './useHauntClock'

export interface DeskView {
  /** Every candy (Tasks and Persons), tagged with its kind and jar. */
  candies: Candy[]
  selection: DeskSelection
  /** The logical time the selection was made at. */
  now: number
}

/**
 * Who is on the desk right now. A thin wrapper over the pure selectDesk, so
 * the jar, the menu and later the badge all read the same answer.
 */
export function useDeskSelection(): DeskView {
  const { state } = useTaskStore()
  const now = useHauntClock()
  const { tasks, extra } = state
  const candies = useMemo(() => joinData(tasks, extra).candies, [tasks, extra])
  const selection = useMemo(
    () => selectDesk(candies, extra.jars, extra.settings, now),
    [candies, extra.jars, extra.settings, now],
  )
  return { candies, selection, now }
}
