import { useId } from 'react'
import { DatePicker } from '../forms/DatePicker'
import { LAST_CONTACTED_HELP, toDateValue } from './lastContacted'

export interface LastContactedFieldProps {
  /** "yyyy-mm-dd", or '' for none. */
  value: string
  onChange: (value: string) => void
  /** Inline error (a future day, or before an already logged contact). */
  error?: string | null
  /** A quiet note under the help text (for example when a cleared field keeps the contact). */
  note?: string | null
  /** Today's local day is the latest pickable one. Passed in so tests can pin it. */
  now?: number
}

/**
 * Optional "Last contacted" date on the Person forms, in the themed date
 * picker. Days after today are struck through and cannot be picked, and the
 * quick picks look back (Today, Yesterday, A week ago). The help text, the
 * note and the error are linked to the trigger with aria-describedby.
 */
export function LastContactedField({ value, onChange, error, note, now = Date.now() }: LastContactedFieldProps) {
  const uid = useId()
  const helpId = `${uid}-help`
  const noteId = `${uid}-note`
  const errorId = `${uid}-error`
  const describedBy = [helpId, note ? noteId : '', error ? errorId : ''].filter(Boolean).join(' ')
  return (
    <div className="add-task-form__field">
      <DatePicker
        label="Last contacted (optional)"
        value={value}
        onChange={onChange}
        max={toDateValue(now)}
        quickPicks="past"
        describedBy={describedBy}
      />
      <p id={helpId} className="add-task-form__hint">
        {LAST_CONTACTED_HELP}
      </p>
      {note && (
        <p id={noteId} className="add-task-form__hint">
          {note}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="add-task-form__error">
          {error}
        </p>
      )}
    </div>
  )
}
