import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useTaskStore } from '../tasks/taskStore'
import { useActiveJar } from '../../hooks/useActiveJar'
import { useClickOutside } from '../../hooks/useClickOutside'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useIsMobile } from '../../hooks/useIsMobile'
import { SharedMark } from '../shared/SharedMark'
import { jarsInOrder } from './jarRules'
import { ALL_JARS_ID } from './jarTypes'
import './JarSwitcher.css'

/** The first choice in the switcher. */
export const ALL_JARS_LABEL = 'All jars'

/**
 * Wide screens: one button per jar under the title, "All jars" first. Exactly
 * one is shown at a time; the shown one has aria-pressed="true", a filled look
 * and an underline (a shape cue, not color alone). The name is the accessible
 * name. "Manage jars" opens the JarManager.
 *
 * Mobile (767px and narrower): one dropdown pill under the title ("Clients ▾")
 * that lists All jars and the jars. Manage jars lives in the top-right menu.
 *
 * Validates: Requirements 6.7, 13.3
 */
export function JarSwitcher({ onManage, onOptions }: { onManage: () => void; onOptions?: (jarId: string) => void }) {
  const mobile = useIsMobile()
  return mobile ? <JarDropdown onOptions={onOptions} /> : <JarTabs onManage={onManage} onOptions={onOptions} />
}

function useChoices() {
  const { state, dispatch } = useTaskStore()
  const active = useActiveJar()
  const choices: Array<{ id: string; name: string; shared?: unknown }> = [
    { id: ALL_JARS_ID, name: ALL_JARS_LABEL },
    ...jarsInOrder(state.extra.jars),
  ]
  const select = (id: string) => dispatch({ type: 'SET_ACTIVE_JAR', id })
  return { active, choices, select }
}

function JarTabs({ onManage, onOptions }: { onManage: () => void; onOptions?: (jarId: string) => void }) {
  const { active, choices, select } = useChoices()
  return (
    <nav className="jar-switcher" aria-label="Jars">
      <div className="jar-switcher__row" role="group" aria-label="Show jar">
        {choices.map((j) => (
          <button
            key={j.id}
            type="button"
            className="jar-switcher__tab"
            aria-pressed={j.id === active}
            onClick={() => select(j.id)}
          >
            {j.name}
            {j.shared ? <SharedMark /> : null}
          </button>
        ))}
        {onOptions && active && active !== ALL_JARS_ID && (
          <button
            type="button"
            className="jar-switcher__tab jar-switcher__manage"
            aria-haspopup="dialog"
            onClick={() => onOptions(active)}
          >
            Jar options
          </button>
        )}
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

function JarDropdown({ onOptions }: { onOptions?: (jarId: string) => void }) {
  const { active, choices, select } = useChoices()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const close = useCallback(() => setOpen(false), [])
  useClickOutside(wrapRef, close, { active: open })
  useFocusTrap(listRef, open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, close])
  const current = choices.find((c) => c.id === active) ?? choices[0]!
  return (
    <nav className="jar-switcher jar-switcher--dropdown" aria-label="Jars">
      <div ref={wrapRef} className="jar-dropdown">
        <button
          type="button"
          className="jar-dropdown__pill"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Jar: ${current.name}${current.shared ? ' (shared)' : ''}. Change jar`}
          onClick={() => setOpen((o) => !o)}
        >
          <span className="jar-dropdown__name">{current.name}</span>
          {current.shared ? <SharedMark /> : null}
          <span className="jar-dropdown__caret" aria-hidden="true">
            ▾
          </span>
        </button>
        {open && (
          <div ref={listRef} className="jar-dropdown__list" role="dialog" aria-labelledby={labelId}>
            <span id={labelId} className="jar-dropdown__label">
              Show jar
            </span>
            {choices.map((j) => (
              <button
                key={j.id}
                type="button"
                className="jar-dropdown__option"
                aria-pressed={j.id === active}
                onClick={() => {
                  select(j.id)
                  setOpen(false)
                }}
              >
                <span className="jar-dropdown__tick" aria-hidden="true">
                  {j.id === active ? '✓' : ''}
                </span>
                {j.name}
                {j.shared ? <SharedMark /> : null}
              </button>
            ))}
            {onOptions && active && active !== ALL_JARS_ID && (
              <button
                type="button"
                className="jar-dropdown__option"
                aria-haspopup="dialog"
                onClick={() => {
                  setOpen(false)
                  onOptions(active)
                }}
              >
                <span className="jar-dropdown__tick" aria-hidden="true" />
                Jar options
              </button>
            )}
          </div>
        )}
      </div>
    </nav>
  )
}
