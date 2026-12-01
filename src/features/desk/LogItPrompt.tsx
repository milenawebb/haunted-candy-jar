import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useSound } from '../../hooks/useSound'
import { generateId } from '../../utils/idGen'
import { useTaskStore } from '../tasks/taskStore'
import { isFreshRecord, logItQuestion, type LinkOpenRecord } from './logIt'
import './LogItPrompt.css'

export interface LogItPromptProps {
  /** The last Call, Text or Email link the user opened, or null. */
  record: LinkOpenRecord | null
  /** Called when the prompt is answered or dismissed, so the record is dropped. */
  onClear: () => void
}

/**
 * "Log it?" prompt. Opening a tel:, sms: or mailto: link never logs a
 * contact (Req 5.11). When the user leaves the app (the page is hidden or the
 * window loses focus) and comes back within 30 minutes of opening the link,
 * this asks once. "Log it" logs a contact of the matching type in one tap,
 * with the usual undo toast; "Not now" dismisses it (Req 5.12).
 *
 * Listening for the user leaving first means that tapping a link that opens
 * nothing (a desktop with no phone app) does not prompt.
 *
 * role="status", so screen readers hear the question without losing focus.
 * Under reduced motion it fades in (150 ms) instead of sliding.
 */
export function LogItPrompt({ record, onClear }: LogItPromptProps) {
  const { state, dispatch } = useTaskStore()
  const play = useSound()
  const reduced = useReducedMotion()
  const [shownFor, setShownFor] = useState<LinkOpenRecord | null>(null)
  const away = useRef(false)

  useEffect(() => {
    away.current = false
    if (!record) return
    const leave = () => {
      away.current = true
    }
    const back = () => {
      if (!away.current) return
      away.current = false
      if (isFreshRecord(record, Date.now())) setShownFor(record)
    }
    const onVisibility = () => (document.visibilityState === 'hidden' ? leave() : back())
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', leave)
    window.addEventListener('focus', back)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', leave)
      window.removeEventListener('focus', back)
    }
  }, [record])

  const shown = shownFor !== null && shownFor === record ? shownFor : null
  const person = shown ? state.extra.persons.find((p) => p.id === shown.personId) : undefined
  if (!shown || !person) return null

  const done = () => {
    setShownFor(null)
    onClear()
  }
  const logIt = () => {
    dispatch({
      type: 'LOG_CONTACT',
      id: person.id,
      entryId: generateId(),
      contactType: shown.type,
      now: Date.now(),
    })
    play('warmChime')
    done()
  }

  return (
    <div className="log-it-region">
      <div
        className={reduced ? 'log-it log-it--reduced' : 'log-it'}
        role="status"
        data-testid="log-it-prompt"
      >
        <span className="log-it__text">
          {logItQuestion(shown.type, person.name)} <strong>Log it?</strong>
        </span>
        <button type="button" className="log-it__yes" onClick={logIt}>
          Log it
        </button>
        <button type="button" className="log-it__no" onClick={done}>
          Not now
        </button>
      </div>
    </div>
  )
}
