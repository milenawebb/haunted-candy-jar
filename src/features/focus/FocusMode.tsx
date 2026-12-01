import { useCallback, useEffect, useId, useRef, type RefObject } from 'react'
import { isInOtherDialog, useFocusTrap } from '../../hooks/useFocusTrap'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useNowTick } from '../../hooks/useNowTick'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useSound } from '../../hooks/useSound'
import { BottomSheet } from '../contextMenu/BottomSheet'
import { useTaskStore } from '../tasks/taskStore'
import { EXTRA_MINUTES, isPaused, minutesLabel, remainingMs } from './focusTimer'
import './FocusMode.css'

/** Set on <html> while a focus candle burns: everything but the focus controls dims (FocusMode.css). */
export const FOCUSING_CLASS = 'hcj-focusing'

/** The candy element for a task id (ids never go into a selector). */
function candyElement(taskId: string): HTMLElement | SVGElement | null {
  for (const el of Array.from(document.querySelectorAll<SVGGElement>('[data-testid="candy-item"]'))) {
    if (el.getAttribute('data-task-id') === taskId) return el
  }
  return document.querySelector<HTMLElement>('.add-candy-fab')
}

function DoneButtons({ onCrack, onMore, onBack, firstRef }: { onCrack(): void; onMore(): void; onBack(): void; firstRef?: RefObject<HTMLButtonElement> }) {
  return (
    <div className="focus-ui__row">
      <button ref={firstRef} type="button" className="focus-ui__btn focus-ui__btn--primary" onClick={onCrack}>
        Yes, crack it
      </button>
      <button type="button" className="focus-ui__btn" onClick={onMore}>
        {EXTRA_MINUTES} more minutes
      </button>
      <button type="button" className="focus-ui__btn" onClick={onBack}>
        Back in the jar
      </button>
    </div>
  )
}

/**
 * Focus mode controls. While a focus session runs, the focused task sits on
 * the desk next to the candle (JarPile draws both) and everything else dims.
 * This shows the time left ("18 min", spoken at most once a minute), Pause or
 * Resume, and Stop focus. When the time is up a soft chime plays (only with
 * sound on) and the Done? panel asks what next: Yes, crack it (completes with
 * the ghost cheer and the undo toast), 5 more minutes, or Back in the jar. On
 * mobile the Done? panel is a bottom sheet. Stop focus and Escape put the
 * candy back where it was.
 *
 * Focus is personal: the session lives only on this device (hcj_focus). In a
 * shared jar a completion syncs like any other.
 */
export function FocusMode() {
  const { state, dispatch } = useTaskStore()
  const mobile = useIsMobile()
  const reduced = useReducedMotion()
  const play = useSound()
  const session = state.focusSession
  const task = session ? state.tasks.find((t) => t.id === session.taskId && t.completedAt === null) : undefined
  const active = session !== null && task !== undefined
  const paused = session ? isPaused(session) : false
  const now = useNowTick(active && !paused)
  const left = session ? remainingMs(session, now) : 0
  const done = active && left === 0
  const sheetDone = done && mobile
  const panelRef = useRef<HTMLDivElement>(null)
  const crackRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const doneId = useId()
  const taskId = task?.id ?? null
  const restore = useCallback(() => (taskId ? candyElement(taskId) : null), [taskId])
  useFocusTrap(panelRef, active && !sheetDone, restore)

  // Dims the rest of the app.
  useEffect(() => {
    if (!active) return
    const root = document.documentElement
    root.classList.add(FOCUSING_CLASS)
    return () => root.classList.remove(FOCUSING_CLASS)
  }, [active])

  // The chime plays when the candle burns out while the app is open, not when a reload finds it out already.
  const wasDone = useRef<boolean | null>(null)
  useEffect(() => {
    if (!active) {
      wasDone.current = null
      return
    }
    if (wasDone.current === false && done) play('focusChime')
    wasDone.current = done
  }, [active, done, play])

  // The Done? panel takes the keyboard focus when it appears.
  useEffect(() => {
    if (done && !mobile) crackRef.current?.focus()
  }, [done, mobile])

  const stop = useCallback(() => dispatch({ type: 'END_FOCUS', markComplete: false }), [dispatch])
  const crack = () => {
    play('crack')
    dispatch({ type: 'END_FOCUS', markComplete: true, now: Date.now() })
  }
  const more = () => dispatch({ type: 'EXTEND_FOCUS', minutes: EXTRA_MINUTES, now: Date.now() })
  const togglePause = () => dispatch(paused ? { type: 'RESUME_FOCUS', now: Date.now() } : { type: 'PAUSE_FOCUS', now: Date.now() })

  // Escape puts the candy back (the mobile sheet handles its own Escape).
  useEffect(() => {
    if (!active || sheetDone) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (panelRef.current && isInOtherDialog(panelRef.current)) return
      e.preventDefault()
      stop()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [active, sheetDone, stop])

  if (!active || !task) return null
  const fade = reduced ? ' focus-ui--fade' : ''
  return (
    <div className="focus-ui-host" data-focus-ui="true" data-testid="focus-mode">
      {sheetDone ? (
        <BottomSheet labelledBy={doneId} onClose={stop} restoreFallback={restore}>
          <div className="focus-ui focus-ui--sheet">
            <h2 id={doneId} className="focus-ui__heading">
              Done?
            </h2>
            <p className="focus-ui__task">{task.title}</p>
            <DoneButtons onCrack={crack} onMore={more} onBack={stop} />
          </div>
        </BottomSheet>
      ) : (
        <div ref={panelRef} className={`focus-ui${fade}`} role="dialog" aria-labelledby={done ? doneId : titleId}>
          {done ? (
            <>
              <h2 id={doneId} className="focus-ui__heading">
                Done?
              </h2>
              <p className="focus-ui__task">{task.title}</p>
              <DoneButtons onCrack={crack} onMore={more} onBack={stop} firstRef={crackRef} />
            </>
          ) : (
            <>
              <h2 id={titleId} className="focus-ui__sr">
                Focus on {task.title}
              </h2>
              <p className="focus-ui__task" aria-hidden="true">
                {task.title}
              </p>
              {/* Changes at most once a minute, so screen readers hear it without chatter. */}
              <p className="focus-ui__time" role="status" aria-live="polite" data-testid="focus-time">
                {minutesLabel(left)}
                {paused ? ' (paused)' : ''}
              </p>
              <div className="focus-ui__row">
                <button type="button" className="focus-ui__btn" onClick={togglePause}>
                  {paused ? 'Resume' : 'Pause'}
                </button>
                <button type="button" className="focus-ui__btn" onClick={stop}>
                  Stop focus
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
