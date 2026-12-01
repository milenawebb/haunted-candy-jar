import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { isInOtherDialog, useFocusTrap } from '../../hooks/useFocusTrap'
import { useDeskSelection } from '../../hooks/useDeskSelection'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useSound } from '../../hooks/useSound'
import type { Candy } from '../candy/candyTypes'
import { MonsterShape } from '../candy/MonsterShape'
import { stageOf } from '../candy/stageOf'
import { formatDueLabel } from '../forms/taskFormShared'
import { jarsInOrder } from '../jars/jarRules'
import { GroupDraftSheet } from '../ai/GroupDraftSheet'
import { useContactSheet } from '../people/ContactSheetHost'
import type { PersonCandy } from '../people/personTypes'
import { useTaskStore } from '../tasks/taskStore'
import type { Task } from '../tasks/taskTypes'
import { personMeta } from './rowText'
import { displayName } from './searchIndex'
import { SHELF_EMPTY, SHELF_EMPTY_SEARCH } from './shelfText'
import { NO_FILTER, allTags, shelfView, type ShelfFilter, type ShelfKind, type ShelfSort } from './shelfSort'
import '../forms/AddTaskForm.css'
import './Shelf.css'


const SORTS: ReadonlyArray<{ value: ShelfSort; label: string }> = [
  { value: 'overdue', label: 'Most overdue' },
  { value: 'name', label: 'Name' },
  { value: 'nextCheckIn', label: 'Next check-in' },
]
const KINDS: ReadonlyArray<{ value: ShelfKind; label: string }> = [
  { value: 'all', label: 'People and tasks' },
  { value: 'person', label: 'People' },
  { value: 'task', label: 'Tasks' },
]

export interface ShelfProps {
  onClose: () => void
  /** Filters to start with, for example `{ onDesk: true }` from the "+N more" chip. */
  initialFilter?: Partial<ShelfFilter>
  /** Opens the Edit form for a candy (the Shelf stays open underneath). */
  onEdit?: (candy: Task | PersonCandy) => void
}

/** Back to the store's shape: a Task without its kind and jar tags. */
function toStoreCandy(c: Candy): Task | PersonCandy {
  if (c.kind === 'person') return c
  const copy: Partial<typeof c> = { ...c }
  delete copy.kind
  delete copy.jarId
  return copy as Task
}

function ShelfRow({
  candy,
  jarName,
  onDesk,
  now,
  onEdit,
}: {
  candy: Candy
  jarName: string
  onDesk: boolean
  now: number
  onEdit?: (c: Task | PersonCandy) => void
}) {
  const { dispatch } = useTaskStore()
  const play = useSound()
  const { openContactSheet } = useContactSheet()
  const name = displayName(candy)
  const stage = stageOf(candy, now)
  const meta =
    candy.kind === 'person' ? personMeta(candy, now) : formatDueLabel(candy.dueDate) || 'No due date'
  return (
    <li className="shelf-row" data-testid="shelf-row" data-stage={stage}>
      <svg className="shelf-row__monster" viewBox="0 0 100 108" width="40" height="43" aria-hidden="true" focusable="false">
        <MonsterShape kind={candy.monster} decayStage={stage} nested={{ x: 0, y: 0, width: 100 }} />
      </svg>
      <div className="shelf-row__text">
        <span className="shelf-row__name">{name}</span>
        <span className="shelf-row__facts">
          <span className="shelf-row__fact">{candy.kind === 'person' ? 'Person' : 'Task'}</span>
          <span className="shelf-row__fact">{jarName}</span>
          <span className={`shelf-row__fact shelf-row__stage shelf-row__stage--${stage.toLowerCase()}`}>{stage}</span>
          {onDesk && <span className="shelf-row__fact shelf-row__desk">On the desk</span>}
          {candy.isSample && <span className="shelf-row__fact shelf-row__sample">Sample</span>}
          {candy.kind === 'person' &&
            candy.tags.map((t) => (
              <span key={t} className="shelf-row__fact shelf-row__tag">
                #{t}
              </span>
            ))}
        </span>
        <span className="shelf-row__meta">{meta}</span>
      </div>
      <div className="shelf-row__actions">
        {candy.kind === 'person' ? (
          <button
            type="button"
            className="add-task-form__btn shelf-row__btn"
            aria-label={`Reached out to ${name}`}
            onClick={() => openContactSheet(candy.id)}
          >
            Reached out
          </button>
        ) : (
          <button
            type="button"
            className="add-task-form__btn shelf-row__btn"
            aria-label={`Complete ${name}`}
            onClick={() => {
              play('crack')
              dispatch({ type: 'COMPLETE_TASK', taskId: candy.id, now: Date.now() })
            }}
          >
            Complete
          </button>
        )}
        <button
          type="button"
          className="add-task-form__btn add-task-form__btn--ghost shelf-row__btn"
          aria-label={`Edit ${name}`}
          onClick={() => onEdit?.(toStoreCandy(candy))}
        >
          Edit
        </button>
      </div>
    </li>
  )
}

/**
 * The Shelf: every Person and Task from every jar in one searchable,
 * sortable, filterable list (Req 7.1 to 7.6, 7.9, 7.10). It is the
 * accessible list view of the app: each row reads its name, kind, jar and
 * stage as text, and the actions are plain buttons.
 *
 * A focus-trapped dialog over the scene (a side panel on desktop, full
 * screen on mobile). Escape, the Close button or a press on the backdrop
 * closes it. Edit and Reached out open their own dialogs on top; the Shelf
 * stays open underneath and keeps its search.
 *
 * The base spec's ListView was never built, so these rows are the Shelf's
 * own; there is no separate list screen to replace.
 */
export function Shelf({ onClose, initialFilter, onEdit }: ShelfProps) {
  const { state } = useTaskStore()
  // The Shelf lists every jar, so it reads the whole desk, not the shown jar's.
  const { candies, allSelection: selection, now } = useDeskSelection()
  const reduced = useReducedMotion()
  const ids = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<ShelfSort>('overdue')
  const [filter, setFilter] = useState<ShelfFilter>({ ...NO_FILTER, ...initialFilter })
  useFocusTrap(panelRef, true)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !panelRef.current || isInOtherDialog(panelRef.current)) return
      e.preventDefault()
      onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const jars = jarsInOrder(state.extra.jars)
  const jarNames = useMemo(() => new Map(jars.map((j) => [j.id, j.name] as const)), [jars])
  // Everything that sits on the desk: due Persons, escaped Cursed Tasks,
  // overflow from any jar, and Persons with a celebration today.
  const deskIds = useMemo(() => {
    const s = new Set<string>()
    for (const c of [...selection.personDesk, ...selection.cursedTasks]) s.add(c.id)
    for (const list of Object.values(selection.overflow)) for (const c of list) s.add(c.id)
    for (const c of selection.celebrations) s.add(c.personId)
    return s
  }, [selection])
  const live = useMemo(() => candies.filter((c) => c.kind === 'person' || c.completedAt === null), [candies])
  const tags = useMemo(() => allTags(live), [live])
  const rows = useMemo(
    () => shelfView(live, { query, filter, sort }, now, deskIds),
    [live, query, filter, sort, now, deskIds],
  )
  // A group email for the people shown, when the Shelf is filtered to a jar or a tag.
  const [groupOpen, setGroupOpen] = useState(false)
  const groupName =
    filter.jarId !== null ? jarNames.get(filter.jarId) ?? null : filter.tag !== null ? `#${filter.tag}` : null
  const groupPeople = rows.filter((c): c is PersonCandy => c.kind === 'person')
  const group = groupName !== null && groupPeople.some((p) => p.email.trim()) ? { name: groupName, people: groupPeople } : null
  const filtered = query.trim() !== '' || filter.jarId !== null || filter.tag !== null || filter.kind !== 'all' || filter.onDesk
  const set = (patch: Partial<ShelfFilter>) => setFilter((f) => ({ ...f, ...patch }))

  return (
    <div
      className={reduced ? 'shelf-backdrop shelf-backdrop--fade' : 'shelf-backdrop'}
      data-testid="shelf-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        className="shelf glass-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${ids}-heading`}
        data-testid="shelf"
      >
        <div className="shelf__header">
          <h2 id={`${ids}-heading`} className="shelf__heading">
            The Shelf
          </h2>
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="shelf__controls">
          <div className="shelf__search">
            <label htmlFor={`${ids}-q`} className="add-task-form__label">
              Search
            </label>
            <input
              id={`${ids}-q`}
              type="search"
              className="add-task-form__input"
              placeholder="Name, tag, note, email or phone"
              value={query}
              data-autofocus
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="shelf__row">
            <label className="shelf__select">
              <span className="add-task-form__label">Sort by</span>
              <select className="add-task-form__input add-task-form__select" value={sort} onChange={(e) => setSort(e.target.value as ShelfSort)}>
                {SORTS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="shelf__select">
              <span className="add-task-form__label">Jar</span>
              <select
                className="add-task-form__input add-task-form__select"
                value={filter.jarId ?? ''}
                onChange={(e) => set({ jarId: e.target.value || null })}
              >
                <option value="">All jars</option>
                {jars.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="shelf__select">
              <span className="add-task-form__label">Show</span>
              <select
                className="add-task-form__input add-task-form__select"
                value={filter.kind}
                onChange={(e) => set({ kind: e.target.value as ShelfKind })}
              >
                {KINDS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {tags.length > 0 && (
              <label className="shelf__select">
                <span className="add-task-form__label">Tag</span>
                <select
                  className="add-task-form__input add-task-form__select"
                  value={filter.tag ?? ''}
                  onChange={(e) => set({ tag: e.target.value || null })}
                >
                  <option value="">All tags</option>
                  {tags.map((t) => (
                    <option key={t} value={t}>
                      #{t}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="shelf__row">
            <button
              type="button"
              className="add-task-form__btn add-task-form__btn--ghost shelf__toggle"
              aria-pressed={filter.onDesk}
              onClick={() => set({ onDesk: !filter.onDesk })}
            >
              On the desk
            </button>
            {filtered && (
              <button
                type="button"
                className="add-task-form__btn add-task-form__btn--ghost"
                onClick={() => {
                  setQuery('')
                  setFilter({ ...NO_FILTER })
                }}
              >
                Show all
              </button>
            )}
            {group && (
              <button
                type="button"
                className="add-task-form__btn add-task-form__btn--ghost"
                aria-haspopup="dialog"
                onClick={() => setGroupOpen(true)}
              >
                Email this group
              </button>
            )}
            <p className="shelf__count" role="status">
              {rows.length === 1 ? '1 candy' : `${rows.length} candies`}
            </p>
          </div>
        </div>
        {rows.length === 0 ? (
          <p className="shelf__empty" data-testid="shelf-empty">
            {live.length === 0 ? SHELF_EMPTY : SHELF_EMPTY_SEARCH}
          </p>
        ) : (
          <ul className="shelf__list" aria-label="Candies">
            {rows.map((c) => (
              <ShelfRow
                key={c.id}
                candy={c}
                jarName={jarNames.get(c.jarId) ?? 'No jar'}
                onDesk={deskIds.has(c.id)}
                now={now}
                onEdit={onEdit}
              />
            ))}
          </ul>
        )}
      </div>
      {groupOpen && group && (
        <GroupDraftSheet groupName={group.name} people={group.people} onClose={() => setGroupOpen(false)} />
      )}
    </div>
  )
}
