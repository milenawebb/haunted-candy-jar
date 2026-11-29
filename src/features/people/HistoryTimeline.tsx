import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useHauntClock } from '../../hooks/useHauntClock'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { generateId } from '../../utils/idGen'
import { stageOf } from '../candy/stageOf'
import { FormFrame } from '../forms/taskFormShared'
import { useTaskStore } from '../tasks/taskStore'
import { HISTORY_LIMIT } from './personHistory'
import { ENTRY_NOTE_MAX, type ContactEntry, type ContactType } from './personTypes'
import './HistoryTimeline.css'

const TYPE_LABEL: Record<ContactType, string> = {
  call: 'Call',
  text: 'Text',
  email: 'Email',
  other: 'Other',
  note: 'Note',
}

/** One small shape per type, so the type never rests on color alone. */
function TypeIcon({ type }: { type: ContactType }) {
  const common = { width: 16, height: 16, viewBox: '0 0 16 16', 'aria-hidden': true, focusable: false } as const
  switch (type) {
    case 'call':
      return (
        <svg {...common}>
          <path d="M3 2h3l1 3-2 1.5a8 8 0 0 0 4.500 4.500L11 9l3 1v3a1 1 0 0 1-1 1A11 11 0 0 1 2 3a1 1 0 0 1 1-1z" fill="currentColor" />
        </svg>
      )
    case 'text':
      return (
        <svg {...common}>
          <path d="M2 3h12v8H7l-3 3v-3H2z" fill="currentColor" />
        </svg>
      )
    case 'email':
      return (
        <svg {...common}>
          <path d="M2 3h12v10H2z M2 3l6 5 6-5" fill="none" stroke="currentColor" strokeWidth="1.500" />
        </svg>
      )
    case 'note':
      return (
        <svg {...common}>
          <path d="M3 2h10v12H3z M5 6h6 M5 9h6" fill="none" stroke="currentColor" strokeWidth="1.500" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <path d="M8 1l2 5 5 .5-4 3.500 1.500 5L8 12l-4.500 3L5 10 1 6.500 6 6z" fill="currentColor" />
        </svg>
      )
  }
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })
export const formatEntryDate = (at: number) => dateFormat.format(new Date(at))

/** The candy's <g> in the jar SVG, found by id (ids are never put in a selector). */
function findCandyElement(id: string): SVGGraphicsElement | null {
  const all = document.querySelectorAll<SVGGraphicsElement>('[data-testid="candy-item"]')
  for (const el of Array.from(all)) {
    if (el.getAttribute('data-task-id') === id) return el
  }
  return null
}

function Body({ personId, onClose, headingId }: { personId: string; onClose: () => void; headingId: string }) {
  const { state, dispatch } = useTaskStore()
  const now = useHauntClock()
  const reduced = useReducedMotion()
  const person = state.extra.persons.find((p) => p.id === personId)
  const [newNote, setNewNote] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editText, setEditText] = useState('')
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const keepRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (confirmId) keepRef.current?.focus()
  }, [confirmId])

  // The Person vanished (deleted or undone away): nothing left to show.
  useEffect(() => {
    if (!person) onClose()
  }, [person, onClose])
  if (!person) return null

  // Newest first. Ties keep the later stored entry on top.
  const entries = person.history
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.at - a.e.at || b.i - a.i)
    .map((x) => x.e)

  const addNote = (ev: FormEvent) => {
    ev.preventDefault()
    if (newNote.trim().length === 0) return
    dispatch({ type: 'ADD_NOTE', id: person.id, entryId: generateId(), note: newNote, now: Date.now() })
    setNewNote('')
  }

  const startEdit = (entry: ContactEntry) => {
    setConfirmId(null)
    setEditingId(entry.id)
    setEditText(entry.note ?? '')
  }

  const saveEdit = (ev: FormEvent) => {
    ev.preventDefault()
    if (!editingId) return
    dispatch({ type: 'EDIT_ENTRY', id: person.id, entryId: editingId, note: editText })
    setEditingId(null)
  }

  const remove = (entryId: string) => {
    dispatch({ type: 'DELETE_HISTORY_ENTRY', id: person.id, entryId })
    setConfirmId(null)
  }

  return (
    <div className={reduced ? 'add-task-form history history--reduced' : 'add-task-form history'}>
      <div>
        <h2 id={headingId} className="add-task-form__heading">
          {person.name}&apos;s history
        </h2>
        <p className="history__stage">Stage: {stageOf(person, now)}</p>
      </div>

      <form className="history__add" onSubmit={addNote} noValidate>
        <label htmlFor="history-new-note" className="add-task-form__label">
          Add a note
        </label>
        <textarea
          id="history-new-note"
          className="add-task-form__input add-task-form__textarea"
          rows={2}
          maxLength={ENTRY_NOTE_MAX}
          value={newNote}
          onChange={(e) => setNewNote(e.target.value)}
          data-autofocus=""
        />
        <button type="submit" className="add-task-form__btn" disabled={newNote.trim().length === 0}>
          Save
        </button>
      </form>

      {entries.length === 0 ? (
        <p className="history__empty">No visits yet. Reach out to start the story.</p>
      ) : (
        <ol className="history__list" aria-label="History, newest first">
          {entries.map((entry) => {
            const when = formatEntryDate(entry.at)
            return (
              <li key={entry.id} className="history__item" data-testid="history-entry">
                <div className="history__meta">
                  <span className="history__type">
                    <TypeIcon type={entry.type} />
                    <span>{TYPE_LABEL[entry.type]}</span>
                  </span>
                  <time className="history__date" dateTime={new Date(entry.at).toISOString()}>
                    {when}
                  </time>
                </div>
                {editingId === entry.id ? (
                  <form className="history__edit" onSubmit={saveEdit} noValidate>
                    <label htmlFor={`history-edit-${entry.id}`} className="add-task-form__label">
                      Edit note
                    </label>
                    <textarea
                      id={`history-edit-${entry.id}`}
                      className="add-task-form__input add-task-form__textarea"
                      rows={2}
                      maxLength={ENTRY_NOTE_MAX}
                      value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                    />
                    <div className="history__row">
                      <button
                        type="button"
                        className="add-task-form__btn add-task-form__btn--ghost"
                        onClick={() => setEditingId(null)}
                      >
                        Cancel
                      </button>
                      <button type="submit" className="add-task-form__btn">
                        Save
                      </button>
                    </div>
                  </form>
                ) : (
                  <>
                    {entry.note && <p className="history__note">{entry.note}</p>}
                    {confirmId === entry.id ? (
                      <div className="history__confirm" role="group" aria-label={`Confirm delete, ${when}`}>
                        <span>Wave this visit goodbye?</span>
                        <div className="history__row">
                          <button
                            ref={keepRef}
                            type="button"
                            className="add-task-form__btn add-task-form__btn--ghost"
                            onClick={() => setConfirmId(null)}
                          >
                            Keep
                          </button>
                          <button type="button" className="add-task-form__btn" onClick={() => remove(entry.id)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="history__row">
                        <button
                          type="button"
                          className="history__btn"
                          aria-label={`Edit note, ${when}`}
                          onClick={() => startEdit(entry)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="history__btn"
                          aria-label={`Delete entry, ${when}`}
                          onClick={() => {
                            setEditingId(null)
                            setConfirmId(entry.id)
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    )}
                  </>
                )}
              </li>
            )
          })}
        </ol>
      )}

      {entries.length >= HISTORY_LIMIT && <p className="history__limit">Showing the latest {HISTORY_LIMIT}</p>}

      <div className="add-task-form__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

export interface HistoryTimelineProps {
  personId: string
  onClose: () => void
}

/**
 * A Person's contact history, newest first, in a focus-trapped dialog (centered
 * on desktop, BottomSheet on mobile). Add a note, edit a note, or delete an
 * entry after an in-panel confirm. Edits apply at once through ADD_NOTE,
 * EDIT_ENTRY and DELETE_HISTORY_ENTRY. Escape or Close returns focus to the candy.
 * Reduced motion: fade only.
 *
 * Validates: Requirements 4.8, 4.9, 4.10, 13.3
 */
export function HistoryTimeline({ personId, onClose }: HistoryTimelineProps) {
  return (
    <FormFrame onClose={onClose} restoreFallback={() => findCandyElement(personId)}>
      {(headingId) => <Body personId={personId} onClose={onClose} headingId={headingId} />}
    </FormFrame>
  )
}

export default HistoryTimeline
