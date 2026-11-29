import { useTaskStore } from '../tasks/taskStore'
import { useActiveJar } from '../../hooks/useActiveJar'
import { jarsInOrder } from './jarRules'
import './JarSwitcher.css'

/**
 * One button per jar, under the title. Exactly one jar is shown at a time;
 * the shown one has aria-pressed="true", a filled look and an underline (a
 * shape cue, not color alone). The jar name is the accessible name. On narrow
 * screens the row scrolls sideways. "Manage jars" opens the JarManager.
 *
 * Validates: Requirements 6.7, 13.3
 */
export function JarSwitcher({ onManage }: { onManage: () => void }) {
  const { state, dispatch } = useTaskStore()
  const active = useActiveJar()
  const jars = jarsInOrder(state.extra.jars)
  return (
    <nav className="jar-switcher" aria-label="Jars">
      <div className="jar-switcher__row" role="group" aria-label="Show jar">
        {jars.map((j) => (
          <button
            key={j.id}
            type="button"
            className="jar-switcher__tab"
            aria-pressed={j.id === active}
            onClick={() => dispatch({ type: 'SET_ACTIVE_JAR', id: j.id })}
          >
            {j.name}
          </button>
        ))}
        <button
          type="button"
          className="jar-switcher__tab jar-switcher__manage"
          aria-haspopup="dialog"
          onClick={onManage}
        >
          Manage jars
        </button>
      </div>
    </nav>
  )
}
