import { useId, useState, type DragEvent, type FormEvent } from 'react'
import { generateId } from '../../utils/idGen'
import { FormFrame } from '../forms/taskFormShared'
import { RHYTHM_MAX, RHYTHM_MIN, isValidRhythm, type Rhythm, type RhythmUnit } from '../people/personTypes'
import { joinData } from '../tasks/stateData'
import { useTaskStore } from '../tasks/taskStore'
import { countInJar, deleteBlocker, jarsInOrder, validateJarName } from './jarRules'
import type { Jar } from './jarTypes'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './JarManager.css'

const UNITS: ReadonlyArray<{ value: RhythmUnit; label: string }> = [
  { value: 'day', label: 'days' },
  { value: 'week', label: 'weeks' },
  { value: 'month', label: 'months' },
]

/** One jar's row: name, default Rhythm, move up and down, delete (or move its candies, then delete). */
function JarRow({
  jar,
  index,
  total,
  jars,
  count,
  onMove,
  onShare,
  dragHandlers,
}: {
  jar: Jar
  index: number
  total: number
  jars: Jar[]
  count: number
  onMove: (delta: -1 | 1) => void
  onShare?: () => void
  dragHandlers: {
    draggable: boolean
    onDragStart: (e: DragEvent<HTMLLIElement>) => void
    onDragOver: (e: DragEvent<HTMLLIElement>) => void
    onDrop: (e: DragEvent<HTMLLIElement>) => void
    onDragEnd: () => void
  }
}) {
  const { state, dispatch } = useTaskStore()
  const id = useId()
  const [name, setName] = useState(jar.name)
  const [nameError, setNameError] = useState<string | null>(null)
  const [rhythmN, setRhythmN] = useState(jar.defaultRhythm ? String(jar.defaultRhythm.n) : '')
  const [unit, setUnit] = useState<RhythmUnit>(jar.defaultRhythm?.unit ?? 'day')
  const [rhythmError, setRhythmError] = useState<string | null>(null)
  const others = jars.filter((j) => j.id !== jar.id)
  const [moveTo, setMoveTo] = useState(others[0]?.id ?? '')
  const candies = joinData(state.tasks, state.extra).candies
  const blocker = count > 0 ? deleteBlocker(jars, candies, jar.id, moveTo || undefined) : deleteBlocker(jars, candies, jar.id)

  const commitName = () => {
    if (name.trim() === jar.name) {
      setName(jar.name)
      setNameError(null)
      return
    }
    const v = validateJarName(name, jars, jar.id)
    if (!v.ok) {
      setNameError(v.error)
      return
    }
    setNameError(null)
    setName(v.value)
    dispatch({ type: 'RENAME_JAR', id: jar.id, name: v.value })
  }

  const commitRhythm = (nText: string, u: RhythmUnit) => {
    if (nText.trim() === '') {
      setRhythmError(null)
      if (jar.defaultRhythm !== null) dispatch({ type: 'SET_JAR_RHYTHM', id: jar.id, rhythm: null })
      return
    }
    const rhythm: Rhythm = { n: Number(nText), unit: u }
    if (!isValidRhythm(rhythm)) {
      setRhythmError(`Pick a whole number from ${RHYTHM_MIN} to ${RHYTHM_MAX}, or leave it empty.`)
      return
    }
    setRhythmError(null)
    dispatch({ type: 'SET_JAR_RHYTHM', id: jar.id, rhythm })
  }

  return (
    <li className="jar-manager__row" data-testid="jar-manager-row" {...dragHandlers}>
      <span className="jar-manager__grip" aria-hidden="true" title="Drag to reorder">
        ⋮⋮
      </span>
      <div className="jar-manager__fields">
        <label htmlFor={`${id}-name`} className="add-task-form__label">
          Name
        </label>
        <input
          id={`${id}-name`}
          className="add-task-form__input"
          value={name}
          maxLength={40}
          aria-invalid={nameError !== null}
          aria-describedby={nameError ? `${id}-name-error` : undefined}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              commitName()
            }
          }}
        />
        {nameError && (
          <p id={`${id}-name-error`} role="alert" className="add-task-form__error">
            {nameError}
          </p>
        )}
        <label htmlFor={`${id}-rhythm`} className="add-task-form__label">
          New people check in every
        </label>
        <div className="add-task-form__row">
          <input
            id={`${id}-rhythm`}
            className="add-task-form__input add-task-form__input--number"
            type="number"
            inputMode="numeric"
            min={RHYTHM_MIN}
            max={RHYTHM_MAX}
            step={1}
            placeholder="none"
            value={rhythmN}
            aria-invalid={rhythmError !== null}
            aria-describedby={rhythmError ? `${id}-rhythm-error` : `${id}-rhythm-hint`}
            onChange={(e) => {
              setRhythmN(e.target.value)
              commitRhythm(e.target.value, unit)
            }}
          />
          <select
            className="add-task-form__input add-task-form__select"
            aria-label={`Rhythm unit for ${jar.name}`}
            value={unit}
            onChange={(e) => {
              const u = e.target.value as RhythmUnit
              setUnit(u)
              commitRhythm(rhythmN, u)
            }}
          >
            {UNITS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
        <p id={`${id}-rhythm-hint`} className="jar-manager__hint">
          {count === 1 ? '1 candy inside.' : `${count} candies inside.`} Leave empty for no default.
        </p>
        {rhythmError && (
          <p id={`${id}-rhythm-error`} role="alert" className="add-task-form__error">
            {rhythmError}
          </p>
        )}
        <div className="jar-manager__actions">
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost jar-manager__small"
            aria-label={`Move ${jar.name} up`}
            disabled={index === 0}
            onClick={() => onMove(-1)}
          >
            Up
          </button>
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost jar-manager__small"
            aria-label={`Move ${jar.name} down`}
            disabled={index === total - 1}
            onClick={() => onMove(1)}
          >
            Down
          </button>
          {onShare && (
            <button
              type="button"
              className="add-task-form__btn add-task-form__btn--ghost jar-manager__small"
              aria-label={jar.shared ? `Sharing options for ${jar.name}` : `Share ${jar.name}`}
              aria-haspopup="dialog"
              onClick={onShare}
            >
              {jar.shared ? 'Sharing' : 'Share this jar'}
            </button>
          )}
          {count > 0 && others.length > 0 && (
            <select
              className="add-task-form__input add-task-form__select jar-manager__move"
              aria-label={`Move the candies of ${jar.name} to`}
              value={moveTo}
              onChange={(e) => setMoveTo(e.target.value)}
            >
              {others.map((j) => (
                <option key={j.id} value={j.id}>
                  Move to {j.name}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost jar-manager__delete"
            aria-label={count > 0 ? `Move candies and delete ${jar.name}` : `Delete ${jar.name}`}
            aria-describedby={blocker ? `${id}-delete-reason` : undefined}
            disabled={blocker !== null}
            onClick={() =>
              dispatch(count > 0 ? { type: 'DELETE_JAR', id: jar.id, moveTo } : { type: 'DELETE_JAR', id: jar.id })
            }
          >
            {count > 0 ? 'Move and delete' : 'Delete'}
          </button>
        </div>
        {blocker && (
          <p id={`${id}-delete-reason`} className="jar-manager__hint">
            {blocker}
          </p>
        )}
      </div>
    </li>
  )
}

function Body({
  onClose,
  headingId,
  onImport,
  onShare,
}: {
  onClose: () => void
  headingId: string
  onImport?: () => void
  onShare?: (jarId: string) => void
}) {
  const { state, dispatch } = useTaskStore()
  const id = useId()
  const jars = jarsInOrder(state.extra.jars)
  const candies = joinData(state.tasks, state.extra).candies
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)

  const ids = jars.map((j) => j.id)
  const move = (jarId: string, delta: -1 | 1) => {
    const at = ids.indexOf(jarId)
    const to = at + delta
    if (at < 0 || to < 0 || to >= ids.length) return
    const next = ids.slice()
    ;[next[at], next[to]] = [next[to]!, next[at]!]
    dispatch({ type: 'REORDER_JARS', ids: next })
  }
  const dropOn = (targetId: string) => {
    if (!dragId || dragId === targetId) return
    const next = ids.filter((x) => x !== dragId)
    next.splice(next.indexOf(targetId) + (ids.indexOf(dragId) < ids.indexOf(targetId) ? 1 : 0), 0, dragId)
    dispatch({ type: 'REORDER_JARS', ids: next })
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    const v = validateJarName(newName, jars)
    if (!v.ok) {
      setError(v.error)
      return
    }
    dispatch({ type: 'CREATE_JAR', id: `jar-${generateId()}`, name: v.value, defaultRhythm: null })
    setNewName('')
    setError(null)
  }

  return (
    <div className="help-panel jar-manager">
      <h2 id={headingId} className="help-panel__heading">
        Manage jars
      </h2>
      {onImport && (
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost jar-manager__import" onClick={onImport}>
          Import people
        </button>
      )}
      <p className="jar-manager__hint">Use Up and Down, or drag a jar by its grip, to change the order.</p>
      <ol className="jar-manager__list">
        {jars.map((jar, i) => (
          <JarRow
            key={jar.id}
            jar={jar}
            index={i}
            total={jars.length}
            jars={jars}
            count={countInJar(candies, jar.id)}
            onMove={(d) => move(jar.id, d)}
            onShare={onShare ? () => onShare(jar.id) : undefined}
            dragHandlers={{
              draggable: true,
              onDragStart: (e) => {
                // Only start a drag from the row itself, never from its fields.
                const tag = (e.target as HTMLElement).tagName
                if (tag === 'INPUT' || tag === 'SELECT') {
                  e.preventDefault()
                  return
                }
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', jar.name)
                setDragId(jar.id)
              },
              onDragOver: (e) => {
                if (dragId) e.preventDefault()
              },
              onDrop: (e) => {
                e.preventDefault()
                dropOn(jar.id)
                setDragId(null)
              },
              onDragEnd: () => setDragId(null),
            }}
          />
        ))}
      </ol>
      <form className="jar-manager__add" onSubmit={add} noValidate>
        <label htmlFor={`${id}-new`} className="add-task-form__label">
          New jar
        </label>
        <div className="add-task-form__row">
          <input
            id={`${id}-new`}
            className="add-task-form__input"
            value={newName}
            maxLength={40}
            placeholder="Ghost friends"
            aria-invalid={error !== null}
            aria-describedby={error ? `${id}-new-error` : undefined}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button type="submit" className="add-task-form__btn">
            Add jar
          </button>
        </div>
        {error && (
          <p id={`${id}-new-error`} role="alert" className="add-task-form__error">
            {error}
          </p>
        )}
      </form>
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}

/**
 * Create, rename, set the default Rhythm, reorder (Up and Down buttons or
 * drag), and delete jars. A jar with candies can only be deleted by moving
 * them to another jar first, and the last jar cannot be deleted. Modal on
 * desktop, bottom sheet on mobile, both focus-trapped.
 *
 * Validates: Requirements 6.3, 6.4, 6.5, 6.6, 13.3, 13.4
 */
export function JarManager({
  onClose,
  onImport,
  onShare,
}: {
  onClose: () => void
  onImport?: () => void
  onShare?: (jarId: string) => void
}) {
  return (
    <FormFrame onClose={onClose}>
      {(headingId) => <Body onClose={onClose} headingId={headingId} onImport={onImport} onShare={onShare} />}
    </FormFrame>
  )
}
