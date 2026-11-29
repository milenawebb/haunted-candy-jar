import { useTaskStore } from '../tasks/taskStore'
import { useAnnounce } from '../undo/announce'
import './StartOwnJar.css'

export const SAMPLES_CLEARED = 'Samples cleared. The jar is all yours!'

/**
 * "Start my own jar" (Req 9.4): shown while sample candies exist. One tap
 * removes every sample (CLEAR_SAMPLES) and keeps anything the user added.
 * Bottom left, opposite the "Add a candy" button.
 */
export function StartOwnJar() {
  const { state, dispatch } = useTaskStore()
  const { announce } = useAnnounce()
  const hasSamples = state.tasks.some((t) => t.isSample) || state.extra.persons.some((p) => p.isSample)
  if (!hasSamples) return null
  return (
    <div className="start-own-jar">
      <span className="start-own-jar__note">You are looking at a sample jar.</span>
      <button
        type="button"
        className="start-own-jar__btn"
        onClick={() => {
          dispatch({ type: 'CLEAR_SAMPLES' })
          announce(SAMPLES_CLEARED)
        }}
      >
        Start my own jar
      </button>
    </div>
  )
}
