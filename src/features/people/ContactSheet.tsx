import { useState, type FormEvent } from 'react'
import { FormFrame } from '../forms/taskFormShared'
import { ENTRY_NOTE_MAX, type ContactType } from './personTypes'
import './ContactSheet.css'

export type LoggedContactType = Exclude<ContactType, 'note'>

export const CONTACT_TYPE_OPTIONS: ReadonlyArray<{ value: LoggedContactType; label: string }> = [
  { value: 'call', label: 'Call' },
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'other', label: 'Other' },
]

export interface ContactSheetProps {
  /** Name of the Person, shown under the heading. */
  name: string
  /** Preselected type (settings.lastContactType). */
  initialType: LoggedContactType
  /** Called with the chosen type and the raw note when the user confirms. */
  onConfirm: (type: LoggedContactType, note: string) => void
  /** Escape, Cancel or a tap on the backdrop. Logs nothing. */
  onClose: () => void
  /** Where focus goes on close when the previously focused element is gone. */
  restoreFallback?: () => HTMLElement | SVGElement | null
  /** Opens the message draft for this Person (the sheet closes). */
  onDraft?: () => void
}

function SheetBody({
  name,
  initialType,
  onConfirm,
  onClose,
  onDraft,
  headingId,
}: ContactSheetProps & { headingId: string }) {
  const [type, setType] = useState<LoggedContactType>(initialType)
  const [note, setNote] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    onConfirm(type, note)
  }

  return (
    <form className="add-task-form contact-sheet" onSubmit={onSubmit} noValidate>
      <div>
        <h2 id={headingId} className="add-task-form__heading">
          How did you reach out?
        </h2>
        <p className="contact-sheet__name">{name}</p>
      </div>
      <div role="radiogroup" aria-label="Contact type" className="contact-sheet__types">
        {CONTACT_TYPE_OPTIONS.map((o) => (
          <label
            key={o.value}
            className={
              type === o.value
                ? 'add-task-form__kind-option add-task-form__kind-option--on'
                : 'add-task-form__kind-option'
            }
          >
            <input
              type="radio"
              className="add-task-form__kind-radio"
              name="contact-type"
              value={o.value}
              checked={type === o.value}
              data-autofocus={type === o.value ? '' : undefined}
              onChange={() => setType(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
      <div className="add-task-form__field">
        <label htmlFor="contact-sheet-note" className="add-task-form__label">
          Note (optional)
        </label>
        <textarea
          id="contact-sheet-note"
          className="add-task-form__input add-task-form__textarea"
          rows={3}
          maxLength={ENTRY_NOTE_MAX}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
      {onDraft && (
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost contact-sheet__draft" onClick={onDraft}>
          Draft a message
        </button>
      )}
      <div className="add-task-form__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="add-task-form__btn">
          Reached out
        </button>
      </div>
    </form>
  )
}

/**
 * Asks how the user reached out (Call, Text, Email or Other) and takes an
 * optional note. One tap on "Reached out" confirms. A centered dialog on
 * desktop and a BottomSheet on mobile, both with a focus trap. Escape, Cancel
 * or a backdrop tap closes it and logs nothing; focus returns to the candy.
 *
 * Validates: Requirements 4.3, 13.3, 13.4
 */
export function ContactSheet({ restoreFallback, ...props }: ContactSheetProps) {
  return (
    <FormFrame onClose={props.onClose} restoreFallback={restoreFallback}>
      {(headingId) => <SheetBody {...props} headingId={headingId} />}
    </FormFrame>
  )
}

export default ContactSheet
