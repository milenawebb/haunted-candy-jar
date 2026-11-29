import { useState, type FormEvent } from 'react'
import { useActiveJar } from '../../hooks/useActiveJar'
import { PersonFields } from '../people/PersonFields'
import { LastContactedField } from '../people/LastContactedField'
import { lastContactedFromDate } from '../people/lastContacted'
import { draftToInput, newPersonDraft, type PersonDraft } from '../people/personDraft'
import { validatePersonInput, type PersonInputErrors } from '../people/personTypes'
import { useTaskStore } from '../tasks/taskStore'
import type { MonsterKind } from '../tasks/taskTypes'
import { generateId } from '../../utils/idGen'
import { FormFrame, TaskFields, dateTimeInputToTimestamp } from './taskFormShared'
import './AddTaskForm.css'

export { TITLE_MAX_LENGTH, dateInputToTimestamp } from './taskFormShared'

export interface AddTaskFormProps {
  onClose: () => void
  /** Opens the people import (shown in Person mode). The Add form closes first. */
  onImport?: () => void
}

type CandyKind = 'task' | 'person'

const KIND_OPTIONS: ReadonlyArray<{ value: CandyKind; label: string }> = [
  { value: 'task', label: 'Task' },
  { value: 'person', label: 'Person' },
]

function FormBody({ onClose, headingId, onImport }: { onClose: () => void; headingId: string; onImport?: () => void }) {
  const { state, dispatch } = useTaskStore()
  const [kind, setKind] = useState<CandyKind>('task')
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [time, setTime] = useState('')
  const [monster, setMonster] = useState<MonsterKind | null>(null)
  const [error, setError] = useState<string | null>(null)
  const jars = state.extra.jars
  const activeJar = useActiveJar()
  const [draft, setDraft] = useState<PersonDraft>(() => newPersonDraft(jars, activeJar))
  const [lastContacted, setLastContacted] = useState('')
  const lastContact = lastContactedFromDate(lastContacted, Date.now())
  // Person errors show after the first Add tap and then follow the fields live.
  const [attempted, setAttempted] = useState(false)
  const validation = validatePersonInput(draftToInput(draft))
  const personErrors: PersonInputErrors = attempted && !validation.ok ? validation.errors : {}

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (kind === 'person') {
      setAttempted(true)
      if (!validation.ok || lastContact.kind === 'error') return
      dispatch({
        type: 'CREATE_PERSON',
        id: generateId(),
        input: validation.value,
        jarId: draft.jarId,
        ...(draft.monster ? { monster: draft.monster } : {}),
        now: Date.now(),
        ...(lastContact.kind === 'set' ? { lastContact: { at: lastContact.at, entryId: generateId() } } : {}),
      })
      onClose()
      return
    }
    if (title.trim().length === 0) {
      setError('Give your candy a name!')
      return
    }
    dispatch({
      type: 'CREATE_TASK',
      payload: { title: title.trim(), dueDate: dateTimeInputToTimestamp(due, time), monster },
      now: Date.now(),
      // A new task lands in the jar being looked at.
      ...(activeJar ? { jarId: activeJar } : {}),
    })
    onClose()
  }

  return (
    <form className="add-task-form" onSubmit={onSubmit} noValidate>
      <h2 id={headingId} className="add-task-form__heading">
        Add a candy
      </h2>
      <div role="radiogroup" aria-label="Candy kind" className="add-task-form__kind">
        {KIND_OPTIONS.map((o) => (
          <label
            key={o.value}
            className={
              kind === o.value
                ? 'add-task-form__kind-option add-task-form__kind-option--on'
                : 'add-task-form__kind-option'
            }
          >
            <input
              type="radio"
              className="add-task-form__kind-radio"
              name="candy-kind"
              value={o.value}
              checked={kind === o.value}
              onChange={() => setKind(o.value)}
            />
            {o.label}
          </label>
        ))}
      </div>
      {kind === 'person' && onImport && (
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost add-task-form__import" onClick={onImport}>
          Import a list instead
        </button>
      )}
      {kind === 'person' ? (
        <PersonFields
          draft={draft}
          onChange={setDraft}
          jars={jars}
          errors={personErrors}
          lastContacted={
            <LastContactedField
              value={lastContacted}
              onChange={setLastContacted}
              error={lastContact.kind === 'error' ? lastContact.message : null}
            />
          }
        />
      ) : (
        <TaskFields
          title={title}
          onTitleChange={(v) => {
            setTitle(v)
            if (error) setError(null)
          }}
          due={due}
          onDueChange={setDue}
          time={time}
          onTimeChange={setTime}
          monster={monster}
          onMonsterChange={setMonster}
          error={error}
        />
      )}
      <div className="add-task-form__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="add-task-form__btn">
          Add
        </button>
      </div>
    </form>
  )
}

/**
 * Add-a-candy form. A centered modal on desktop, a BottomSheet on mobile
 * (max-width 767px). Closes on Escape or Cancel without creating a task.
 */
export function AddTaskForm({ onClose, onImport }: AddTaskFormProps) {
  return (
    <FormFrame onClose={onClose}>
      {(headingId) => <FormBody onClose={onClose} headingId={headingId} onImport={onImport} />}
    </FormFrame>
  )
}

export default AddTaskForm
