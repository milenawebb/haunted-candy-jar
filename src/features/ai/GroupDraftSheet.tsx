import { useEffect, useId, useRef, useState } from 'react'
import { FormFrame } from '../forms/taskFormShared'
import type { PersonCandy } from '../people/personTypes'
import { GROUP_CONTEXT_MAX, TONES, type Tone } from '../../../worker/schemas'
import { groupDraft } from './aiClient'
import { groupRequestFor } from './draftRequest'
import { DRAFT_COPY, GROUP_COPY } from './draftText'
import { mailtoBatch } from './mailtoBatch'
import { TEMPLATE_NOTICE, groupMessage, manualTemplateNotice } from './templates'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './DraftSheet.css'

const TONE_LABELS: Readonly<Record<Tone, string>> = { warm: 'Warm', playful: 'Playful', brief: 'Brief' }

export interface GroupDraftSheetProps {
  /** The jar name or "#tag" the group came from. */
  groupName: string
  /** Everyone in the group. Only those with an email are recipients. */
  people: readonly PersonCandy[]
  onClose: () => void
}

/** `manual`: the user picked a ready-made draft; its notice is built from the button label at render time. */
type Status = { kind: 'idle' } | { kind: 'loading' } | { kind: 'note'; text: string } | { kind: 'manual' }

function Body({ groupName, people, onClose, headingId }: GroupDraftSheetProps & { headingId: string }) {
  const ids = useId()
  const [context, setContext] = useState('')
  const [tone, setTone] = useState<Tone>('warm')
  const [shareNames, setShareNames] = useState(false)
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [copied, setCopied] = useState<'none' | 'addresses' | 'message'>('none')
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])
  const emails = people.map((p) => p.email).filter((e) => e.trim().length > 0)
  const batches = mailtoBatch(emails, subject, body)

  const write = async () => {
    const controller = new AbortController()
    abort.current = controller
    setStatus({ kind: 'loading' })
    const result = await groupDraft(groupRequestFor(groupName, context, tone, people, shareNames), controller.signal)
    if (controller.signal.aborted) return
    if (result.ok) {
      setSubject(result.data.subject ?? '')
      setBody(result.data.body)
      setStatus({ kind: 'idle' })
      return
    }
    if (result.reason === 'aborted') return
    // Template fallback (Req 8.4): a ready-made group email and one sentence.
    fillTemplate(TEMPLATE_NOTICE[result.reason])
  }

  const fillTemplate = (notice: string | 'manual' | null) => {
    const t = groupMessage(groupName, context)
    setSubject(t.subject)
    setBody(t.body)
    setStatus(notice === 'manual' ? { kind: 'manual' } : notice ? { kind: 'note', text: notice } : { kind: 'idle' })
  }

  const copy = async (what: 'addresses' | 'message') => {
    const text = what === 'addresses' ? batches.recipients.join(', ') : subject.trim() ? `${subject.trim()}\n\n${body}` : body
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
    } catch {
      setCopied('none')
    }
  }

  return (
    <div className="help-panel draft-sheet">
      <h2 id={headingId} className="help-panel__heading">
        Group email for {groupName}
      </h2>
      <p className="add-task-form__hint">
        {emails.length === 1 ? '1 person' : `${emails.length} people`} with an email, all in BCC so nobody sees the others.
      </p>
      <div className="add-task-form__field">
        <label htmlFor={`${ids}-context`} className="add-task-form__label">
          What is it about? (optional)
        </label>
        <textarea
          id={`${ids}-context`}
          className="add-task-form__input add-task-form__textarea"
          rows={3}
          maxLength={GROUP_CONTEXT_MAX}
          placeholder="Costume party at mine on Friday"
          value={context}
          onChange={(e) => setContext(e.target.value)}
        />
      </div>
      <div className="draft-sheet__row">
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
        <label className="draft-sheet__check">
          <input type="checkbox" checked={shareNames} onChange={(e) => setShareNames(e.target.checked)} />
          <span>Let the helper see first names</span>
        </label>
      </div>
      {status.kind === 'loading' ? (
        <div className="draft-sheet__actions">
          <p role="status" className="draft-sheet__note">
            {DRAFT_COPY.loading}
          </p>
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost"
            onClick={() => {
              abort.current?.abort()
              setStatus({ kind: 'idle' })
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <>
          <div className="draft-sheet__actions">
            <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => fillTemplate('manual')}>
              Use a ready-made draft
            </button>
            <button type="button" className="add-task-form__btn" onClick={() => void write()}>
              {body ? 'Write another' : 'Write a draft'}
            </button>
          </div>
        </>
      )}
      {(status.kind === 'note' || status.kind === 'manual') && (
        <p role="status" className="draft-sheet__note">
          {status.kind === 'manual' ? manualTemplateNotice(body ? 'Write another' : 'Write a draft') : status.text}
        </p>
      )}
      <div className="add-task-form__field">
        <label htmlFor={`${ids}-subject`} className="add-task-form__label">
          Subject
        </label>
        <input id={`${ids}-subject`} className="add-task-form__input" value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
      </div>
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
          onChange={(e) => setBody(e.target.value)}
        />
        <p className="add-task-form__hint">{DRAFT_COPY.review}</p>
      </div>
      {batches.bodyOmitted && <p className="draft-sheet__note">{GROUP_COPY.bodyOmitted}</p>}
      {batches.urls.length > 1 && <p className="add-task-form__hint">{GROUP_COPY.batches}</p>}
      <div className="draft-sheet__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" disabled={batches.recipients.length === 0} onClick={() => void copy('addresses')}>
          {copied === 'addresses' ? 'Addresses copied' : 'Copy addresses'}
        </button>
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" disabled={!body.trim()} onClick={() => void copy('message')}>
          {copied === 'message' ? 'Message copied' : 'Copy message'}
        </button>
        {batches.urls.map((url, i) => (
          <a key={url} className="add-task-form__btn" href={url}>
            {batches.urls.length === 1 ? 'Open email' : `Open email, batch ${i + 1} of ${batches.urls.length}`}
          </a>
        ))}
        {batches.urls.length === 0 && <p className="add-task-form__hint">{GROUP_COPY.noEmails}</p>}
      </div>
    </div>
  )
}

/**
 * One group email for a jar or a tag (Req 8.8 to 8.10). Everyone goes in BCC.
 * Long lists are split into batches (mailtoBatch) with "batch 1 of N" labels,
 * and "Copy addresses" and "Copy message" always work. The helper sees the
 * group name, the context the user typed, the tone and, only when allowed,
 * first names. Nothing is sent from here.
 */
export function GroupDraftSheet(props: GroupDraftSheetProps) {
  return <FormFrame onClose={props.onClose}>{(headingId) => <Body {...props} headingId={headingId} />}</FormFrame>
}
