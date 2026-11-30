import { useId } from 'react'
import './FilePicker.css'

/**
 * A styled "Choose a file" button with the chosen file name beside it. The
 * real file input stays in the page, hidden from sight only, so it keeps its
 * label, keyboard use (Tab, then Enter or Space) and screen reader support.
 * The button is the input's label, so clicking it opens the picker.
 */
export function FilePicker({
  label,
  accept,
  file,
  onChange,
}: {
  /** The button text, which is also the input's accessible name. */
  label: string
  accept: string
  file: File | null
  onChange: (file: File | null) => void
}) {
  const id = useId()
  return (
    <div className="file-picker">
      <input
        id={id}
        type="file"
        className="file-picker__input"
        accept={accept}
        aria-describedby={`${id}-name`}
        onChange={(e) => onChange(e.target.files?.[0] ?? null)}
      />
      <label htmlFor={id} className="add-task-form__btn add-task-form__btn--ghost file-picker__button">
        {label}
      </label>
      <span id={`${id}-name`} className="file-picker__name" aria-live="polite" title={file?.name}>
        {file ? file.name : 'No file chosen'}
      </span>
    </div>
  )
}
