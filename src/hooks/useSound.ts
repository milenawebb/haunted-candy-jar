import { useCallback, useRef } from 'react'
import { playSound, type SoundName } from '../features/audio/soundPlayer'
import { useOptionalTaskStore } from '../features/tasks/taskStore'

/**
 * `play(name)` for the user's own actions. It plays only while the Sounds
 * setting is on (off by default), and is silent outside the store. The
 * function keeps the same identity across renders and always reads the
 * current setting.
 */
export function useSound(): (name: SoundName) => void {
  const store = useOptionalTaskStore()
  const on = useRef(false)
  on.current = store?.state.soundEnabled ?? false
  return useCallback((name: SoundName) => {
    if (on.current) playSound(name)
  }, [])
}
