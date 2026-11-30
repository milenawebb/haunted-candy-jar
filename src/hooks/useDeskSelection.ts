import { useMemo } from 'react'
import type { Candy } from '../features/candy/candyTypes'
import { selectDesk, selectDeskForView, type DeskSelection } from '../features/desk/selectDesk'
import { joinData } from '../features/tasks/stateData'
import { useTaskStore } from '../features/tasks/taskStore'
import { useActiveJar } from './useActiveJar'
import { useHauntClock } from './useHauntClock'
export interface DeskView {
  /** Every candy (Tasks and Persons), tagged with its kind and jar. */
  candies: Candy[]
  /** The desk of the jar being shown: everything on "All jars", one jar's items on a single jar. */
  selection: DeskSelection
  /** The desk of every jar, whatever is shown. The app icon badge and the network stats read this. */
  allSelection: DeskSelection
  /** The logical time the selection was made at. */
  now: number
}
/**
 * Who is on the desk right now. A thin wrapper over the pure selectDesk, so
 * the jar, the menu and the badge all read the same answer. `selection`
 * follows the shown jar, `allSelection` never does.
 */
export function useDeskSelection(): DeskView {
  const { state } = useTaskStore()
  const now = useHauntClock()
  const activeJar = useActiveJar()
  const { tasks, extra } = state
  const candies = useMemo(() => joinData(tasks, extra).candies, [tasks, extra])
  const allSelection = useMemo(
    () => selectDesk(candies, extra.jars, extra.settings, now),
    [candies, extra.jars, extra.settings, now],
  )
  const selection = useMemo(
    () => selectDeskForView(candies, extra.jars, extra.settings, now, activeJar),
    [candies, extra.jars, extra.settings, now, activeJar],
  )
  return { candies, selection, allSelection, now }
}
