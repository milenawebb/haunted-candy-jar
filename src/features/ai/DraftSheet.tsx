import { useEffect, useId, useRef, useState } from 'react'
import { FormFrame } from '../forms/taskFormShared'
import { mailtoLink, smsLink } from '../desk/contactLinks'
import type { LinkContactType } from '../desk/logIt'
import type { PersonCandy } from '../people/personTypes'
import { TONES, type Tone } from '../../../worker/schemas'
import { canUseAi, draftMessage } from './aiClient'
import { defaultChannel, draftRequestFor, type DraftChannel } from './draftRequest'
import { DRAFT_COPY } from './draftText'
import { TEMPLATE_NOTICE, checkInEmail, checkInText, daysSince } from './templates'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './DraftSheet.css'

const TONE_LABELS: Readonly<Record<Tone, string>> = { warm: 'Warm', playful: 'Playful', brief: 'Brief' }

export interface DraftSheetProps {
  person: PersonCandy
  onClose: () => void
  /** Called when Open text or Open email hands the draft to a device app (for "Log it?"). */
  onLinkOpen?: (personId: string, type: LinkContactType) => void
}

type Status = { kind: 'idle' } | { kind: 'loading' } | { kind: 'note'; text: string }

function Body({ person, onClose, onLinkOpen, headingId }: DraftSheetProps & { headingId: string }) {
  const ids = useId()
  const [channel, setChannel] = useState<DraftChannel>(() => defaultChannel(person))
  const [tone, setTone] = useState<Tone>('warm')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [copied, setCopied] = useState(false)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const aiAllowed = canUseAi(person)
  const request = draftRequestFor(person, channel, tone)

  const write = async () => {
    if (!aiAllowed) return
    const controller = new AbortController()
    abort.current = controller
    setStatus({ kind: 'loading' })
    const result = await draftMessage(request, controller.signal)
    if (controller.signal.aborted) return
    if (result.ok) {
      setBody(result.data.body)
      if (result.data.subject) setSubject(result.data.subject)
      setStatus({ kind: 'idle' })
      return
    }
    if (result.reason === 'aborted') return
    // Template fallback (Req 8.4): a ready-made draft and one sentence.
    fillTemplate(TEMPLATE_NOTICE[result.reason])
  }

  /** Fills in the ready-made draft for the chosen channel. */
  const fillTemplate = (notice: string | null) => {
    const days = daysSince(person.lastContactAt, Date.now())
    if (channel === 'email') {
      const t = checkInEmail(request.firstName, days, person.notes)
      setSubject(t.subject)
      setBody(t.body)
    } else {
      setBody(checkInText(request.firstName, days, person.notes))
    }
    setStatus(notice ? { kind: 'note', text: notice } : { kind: 'idle' })
  }

  const cancel = () => {
    abort.current?.abort()
    setStatus({ kind: 'idle' })
  }

  const href =
    channel === 'text'
      ? smsLink(person.phone, body.trim() || undefined)
      : mailtoLink(person.email, { subject: subject.trim(), body: body.trim() })
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(channel === 'email' && subject.trim() ? `${subject.trim()}\n\n${body}` : body)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  const sees = [
    `First name: ${request.firstName}`,
    `Notes: ${request.notes || '(none)'}`,
    `Recent: ${request.recent.length ? request.recent.map((e) => e.type).join(', ') : '(none)'}`,
  ].join('\n')

  return (
    <div className="help-panel draft-sheet">
      <h2 id={headingId} className="help-panel__heading">
        Draft for {person.name}
      </h2>
      <div className="draft-sheet__row">
        <div role="radiogroup" aria-label="Send as" className="add-task-form__kind">
          {(['text', 'email'] as const).map((c) => (
            <label key={c} className={channel === c ? 'add-task-form__kind-option add-task-form__kind-option--on' : 'add-task-form__kind-option'}>
              <input
                type="radio"
                className="add-task-form__kind-radio"
                name={`${ids}-channel`}
                value={c}
                checked={channel === c}
                onChange={() => setChannel(c)}
              />
              {c === 'text' ? 'Text' : 'Email'}
            </label>
          ))}
        </div>
        <div className="add-task-form__field">
          <label htmlFor={`${ids}-tone`} className="add-task-form__label">
            Tone
          </label>
          <select id={`${ids}-tone`} className="add-task-form__input add-task-form__select" value={tone} onChange={(e) => setTone(e.target.value as Tone)}>
            {TONES.map((t) => (
              <option key={t} value={t}>
                {TONE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {aiAllowed ? (
        <details className="draft-sheet__sees">
          <summary>What the helper sees</summary>
          <pre>{sees}</pre>
        </details>
      ) : (
        <p className="draft-sheet__note">{DRAFT_COPY.sample}</p>
      )}
      {status.kind === 'loading' ? (
        <div className="draft-sheet__actions">
          <p role="status" className="draft-sheet__note">
            {DRAFT_COPY.loading}
          </p>
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={cancel}>
            Cancel
          </button>
        </div>
      ) : (
        <div className="draft-sheet__actions">
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => fillTemplate(null)}>
            Use a ready-made draft
          </button>
          {aiAllowed && (
            <button type="button" className="add-task-form__btn" onClick={() => void write()}>
              {body ? 'Write another' : 'Write a draft'}
            </button>
          )}
        </div>
      )}
      {status.kind === 'note' && (
        <p role="status" className="draft-sheet__note">
          {status.text}
        </p>
      )}
      {channel === 'email' && (
        <div className="add-task-form__field">
          <label htmlFor={`${ids}-subject`} className="add-task-form__label">
            Subject
          </label>
          <input id={`${ids}-subject`} className="add-task-form__input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
        </div>
      )}
      <div className="add-task-form__field">
        <label htmlFor={`${ids}-body`} className="add-task-form__label">
          Message
        </label>
        <textarea
          id={`${ids}-body`}
          className="add-task-form__input add-task-form__textarea draft-sheet__body"
          rows={6}
          maxLength={2000}
          value={body}
          onChange={(e) => {
            setBody(e.target.value)
            setCopied(false)
          }}
        />
        <p className="add-task-form__hint">{DRAFT_COPY.review}</p>
      </div>
      <div className="draft-sheet__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" disabled={!body.trim()} onClick={() => void copy()}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        {href ? (
          <a className="add-task-form__btn" href={href} onClick={() => onLinkOpen?.(person.id, channel)}>
            {channel === 'text' ? 'Open text' : 'Open email'}
          </a>
        ) : (
          <p className="add-task-form__hint">{channel === 'text' ? DRAFT_COPY.noPhone : DRAFT_COPY.noEmail}</p>
        )}
      </div>
    </div>
  )
}

/**
 * A check-in draft for one Person (Req 8.7, 8.10, 8.11). The helper runs only
 * on "Write a draft" and sees only the first name, the notes and recent
 * contact types (shown under "What the helper sees"). The draft is plain text
 * in an editable field; "Open text" or "Open email" hands it to the device
 * app, where the user reviews and sends it. Nothing is ever sent from here.
 */
export function DraftSheet(props: DraftSheetProps) {
  return <FormFrame onClose={props.onClose}>{(headingId) => <Body {...props} headingId={headingId} />}</FormFrame>
}
