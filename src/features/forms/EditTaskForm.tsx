import { useId, useState, type FormEvent } from 'react'
import { generateId } from '../../utils/idGen'
import { LastContactedField } from '../people/LastContactedField'
import { lastContactedEdit, toDateValue } from '../people/lastContacted'
import { PersonFields } from '../people/PersonFields'
import { draftToInput, personToDraft, sortedJars, type PersonDraft } from '../people/personDraft'
import { validatePersonInput, type PersonCandy, type PersonInputErrors } from '../people/personTypes'
import { ForPicker } from '../shared/ForPicker'
import type { MemberRef } from '../shared/sharedTypes'
import { useJarMembers } from '../shared/useJarMembers'
import { taskJarIdOf } from '../tasks/stateData'
import { useTaskStore } from '../tasks/taskStore'
import type { MonsterKind, Task } from '../tasks/taskTypes'
import { FormFrame, TaskFields, dateTimeInputToTimestamp, timestampToDateInput, timestampToTimeInput } from './taskFormShared'
import './AddTaskForm.css'

export interface EditTaskFormProps {
  /** A Task or a Person. The kind cannot be changed here (Req 1.5). */
  task: Task | PersonCandy
  onClose: () => void
}

interface BodyProps {
  onClose: () => void
  headingId: string
}

function isPerson(c: Task | PersonCandy): c is PersonCandy {
  return 'kind' in c && c.kind === 'person'
}

function FormActions({ onClose }: { onClose: () => void }) {
  return (
    <div className="add-task-form__actions">
      <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="add-task-form__btn">
        Save
      </button>
    </div>
  )
}

function PersonFormBody({ person, onClose, headingId }: BodyProps & { person: PersonCandy }) {
  const { state, dispatch } = useTaskStore()
  const jars = state.extra.jars
  const [draft, setDraft] = useState<PersonDraft>(() => personToDraft(person))
  // Starts at the current Last_Contact day; only a newer day is logged.
  const [lastContacted, setLastContacted] = useState(() =>
    person.lastContactAt === null ? '' : toDateValue(person.lastContactAt),
  )
  const lastContact = lastContactedEdit(lastContacted, person.lastContactAt, Date.now())
  const [assignee, setAssignee] = useState<MemberRef | null>(person.assignedTo ?? null)
  const members = useJarMembers(draft.jarId)
  // A person who left stays as the choice until it is changed (see ForPicker).
  const forValue = assignee && members && (members.some((m) => m.id === assignee.id) || assignee.id === person.assignedTo?.id) ? assignee : null
  // Errors show after the first Save tap and then follow the fields live.
  const [attempted, setAttempted] = useState(false)
  const validation = validatePersonInput(draftToInput(draft))
  const errors: PersonInputErrors = attempted && !validation.ok ? validation.errors : {}

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    if (!validation.ok || lastContact.kind === 'error') return
    // History and lastContactAt only change when a newer "Last contacted" day is picked.
    const now = Date.now()
    dispatch({
      type: 'EDIT_PERSON',
      id: person.id,
      input: validation.value,
      ...(draft.monster ? { monster: draft.monster } : {}),
      ...(members ? { assignedTo: forValue } : {}),
      ...(lastContact.kind === 'set' ? { lastContact: { at: lastContact.at, entryId: generateId(), now } } : {}),
    })
    if (draft.jarId !== person.jarId) dispatch({ type: 'MOVE_CANDY', id: person.id, jarId: draft.jarId })
    onClose()
  }

  return (
    <form className="add-task-form" onSubmit={onSubmit} noValidate>
      <h2 id={headingId} className="add-task-form__heading">
        Edit candy
      </h2>
      <PersonFields
        draft={draft}
        onChange={setDraft}
        jars={jars}
        errors={errors}
        lastContacted={
          <LastContactedField
            value={lastContacted}
            onChange={setLastContacted}
            error={lastContact.kind === 'error' ? lastContact.message : null}
            note={lastContact.kind === 'keep' ? lastContact.note : null}
          />
        }
      />
      <ForPicker jarId={draft.jarId} value={forValue} onChange={setAssignee} />
      <FormActions onClose={onClose} />
    </form>
  )
}

function TaskFormBody({ task, onClose, headingId }: BodyProps & { task: Task }) {
  const { state, dispatch } = useTaskStore()
  const jars = sortedJars(state.extra.jars)
  const initialJarId = taskJarIdOf(state.extra, task.id)
  const [jarId, setJarId] = useState(initialJarId)
  const jarSelectId = useId()
  const initialDue = timestampToDateInput(task.dueDate)
  const initialTime = timestampToTimeInput(task.dueDate)
  const [title, setTitle] = useState(task.title)
  const [due, setDue] = useState(initialDue)
  const [time, setTime] = useState(initialTime)
  const [monster, setMonster] = useState<MonsterKind>(task.monster)
  const [error, setError] = useState<string | null>(null)
  const [assignee, setAssignee] = useState<MemberRef | null>(task.assignedTo ?? null)
  const members = useJarMembers(jarId)
  const forValue = assignee && members && (members.some((m) => m.id === assignee.id) || assignee.id === task.assignedTo?.id) ? assignee : null

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (title.trim().length === 0) {
      setError('Give your candy a name!')
      return
    }
    // Untouched date and time keep the original timestamp exactly (no shifting).
    const unchanged = due === initialDue && time === initialTime
    const dueDate = unchanged ? task.dueDate : dateTimeInputToTimestamp(due, time)
    dispatch({
      type: 'EDIT_TASK',
      taskId: task.id,
      payload: { title: title.trim(), dueDate, monster, ...(members ? { assignedTo: forValue } : {}) },
    })
    if (jarId !== initialJarId) dispatch({ type: 'MOVE_CANDY', id: task.id, jarId })
    onClose()
  }

  return (
    <form className="add-task-form" onSubmit={onSubmit} noValidate>
      <h2 id={headingId} className="add-task-form__heading">
        Edit candy
      </h2>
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
        // A task always has a monster, so clicking the selected one (null) keeps the current value.
        onMonsterChange={(kind) => {
          if (kind !== null) setMonster(kind)
        }}
        error={error}
      />
      <div className="add-task-form__field">
        <label htmlFor={jarSelectId} className="add-task-form__label">
          Jar
        </label>
        <select
          id={jarSelectId}
          className="add-task-form__input add-task-form__select"
          value={jarId}
          onChange={(e) => setJarId(e.target.value)}
        >
          {jars.map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </div>
      <ForPicker jarId={jarId} value={forValue} onChange={setAssignee} />
      <FormActions onClose={onClose} />
    </form>
  )
}

/**
 * Edit-a-candy form. Same layout as AddTaskForm, pre-populated from `task`.
 * Cancel, Escape and backdrop click discard changes.
 */
export function EditTaskForm({ task, onClose }: EditTaskFormProps) {
  return (
    <FormFrame onClose={onClose}>
      {(headingId) =>
        isPerson(task) ? (
          <PersonFormBody person={task} onClose={onClose} headingId={headingId} />
        ) : (
          <TaskFormBody task={task} onClose={onClose} headingId={headingId} />
        )
      }
    </FormFrame>
  )
}

export default EditTaskForm
