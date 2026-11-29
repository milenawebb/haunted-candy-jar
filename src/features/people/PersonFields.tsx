import { useId, type ReactNode } from 'react'
import { generateId } from '../../utils/idGen'
import { MonsterPicker } from '../forms/MonsterPicker'
import type { Jar } from '../jars/jarTypes'
import {
  newDateDraft,
  sortedJars,
  withJar,
  type DateDraft,
  type PersonDraft,
} from './personDraft'
import {
  DATE_LABEL_MAX,
  EMAIL_MAX,
  IMPORTANT_DATES_MAX,
  NAME_MAX,
  PHONE_MAX,
  RHYTHM_MAX,
  RHYTHM_MIN,
  type ImportantDateKind,
  type PersonInputErrors,
  type RhythmUnit,
} from './personTypes'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const

const UNIT_OPTIONS: ReadonlyArray<{ value: RhythmUnit; label: string }> = [
  { value: 'day', label: 'days' },
  { value: 'week', label: 'weeks' },
  { value: 'month', label: 'months' },
]

const DATE_KIND_OPTIONS: ReadonlyArray<{ value: ImportantDateKind; label: string }> = [
  { value: 'birthday', label: 'Birthday' },
  { value: 'home', label: 'Home anniversary' },
  { value: 'custom', label: 'Custom' },
]

export interface PersonFieldsProps {
  draft: PersonDraft
  onChange: (draft: PersonDraft) => void
  jars: readonly Jar[]
  /** Inline messages from validatePersonInput. Shown next to the field they belong to. */
  errors: PersonInputErrors
  /** The "Last contacted" field, placed right after the Rhythm (the two belong together). */
  lastContacted?: ReactNode
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null
  return (
    <p id={id} role="alert" className="add-task-form__error">
      {message}
    </p>
  )
}

/**
 * Person fields shared by the Add and Edit forms: name, phone, email, tags,
 * notes, Rhythm, Important dates, Jar and monster. The parent owns the draft
 * and the validation (validatePersonInput), this component only renders it.
 * Every field has a label, an inline error linked with aria-describedby, and
 * a 44 px target.
 */
export function PersonFields({ draft, onChange, jars, errors, lastContacted }: PersonFieldsProps) {
  const uid = useId()
  const id = (name: string) => `${uid}-${name}`
  const set = (patch: Partial<PersonDraft>) => onChange({ ...draft, ...patch })
  const describedBy = (name: keyof PersonInputErrors) => (errors[name] ? id(`${name}-error`) : undefined)
  const invalid = (name: keyof PersonInputErrors) => (errors[name] ? 'true' : undefined)

  const setDate = (dateId: string, patch: Partial<DateDraft>) =>
    set({ dates: draft.dates.map((d) => (d.id === dateId ? { ...d, ...patch } : d)) })
  const removeDate = (dateId: string) => set({ dates: draft.dates.filter((d) => d.id !== dateId) })
  const addDate = () => set({ dates: [...draft.dates, newDateDraft(generateId())] })

  return (
    <>
      <div className="add-task-form__field">
        <label htmlFor={id('name')} className="add-task-form__label">
          Name
        </label>
        <input
          id={id('name')}
          className="add-task-form__input"
          type="text"
          value={draft.name}
          maxLength={NAME_MAX}
          placeholder="Who needs a hello?"
          required
          aria-required="true"
          aria-invalid={invalid('name')}
          aria-describedby={describedBy('name')}
          autoComplete="off"
          onChange={(e) => set({ name: e.target.value })}
        />
        <FieldError id={id('name-error')} message={errors.name} />
      </div>

      <div className="add-task-form__field">
        <label htmlFor={id('phone')} className="add-task-form__label">
          Phone (optional)
        </label>
        <input
          id={id('phone')}
          className="add-task-form__input"
          type="tel"
          value={draft.phone}
          maxLength={PHONE_MAX}
          aria-invalid={invalid('phone')}
          aria-describedby={describedBy('phone')}
          autoComplete="off"
          onChange={(e) => set({ phone: e.target.value })}
        />
        <FieldError id={id('phone-error')} message={errors.phone} />
      </div>

      <div className="add-task-form__field">
        <label htmlFor={id('email')} className="add-task-form__label">
          Email (optional)
        </label>
        <input
          id={id('email')}
          className="add-task-form__input"
          type="text"
          inputMode="email"
          value={draft.email}
          maxLength={EMAIL_MAX}
          placeholder="name@example.com"
          aria-invalid={invalid('email')}
          aria-describedby={describedBy('email')}
          autoComplete="off"
          onChange={(e) => set({ email: e.target.value })}
        />
        <FieldError id={id('email-error')} message={errors.email} />
      </div>

      <div className="add-task-form__field">
        <label htmlFor={id('tags')} className="add-task-form__label">
          Tags (optional)
        </label>
        <input
          id={id('tags')}
          className="add-task-form__input"
          type="text"
          value={draft.tags}
          placeholder="friend, work, book club"
          aria-invalid={invalid('tags')}
          aria-describedby={describedBy('tags')}
          autoComplete="off"
          onChange={(e) => set({ tags: e.target.value })}
        />
        <FieldError id={id('tags-error')} message={errors.tags} />
      </div>

      <div className="add-task-form__field">
        <label htmlFor={id('notes')} className="add-task-form__label">
          Notes (optional)
        </label>
        <textarea
          id={id('notes')}
          className="add-task-form__input add-task-form__textarea"
          value={draft.notes}
          rows={3}
          aria-invalid={invalid('notes')}
          aria-describedby={describedBy('notes')}
          onChange={(e) => set({ notes: e.target.value })}
        />
        <FieldError id={id('notes-error')} message={errors.notes} />
      </div>

      <div className="add-task-form__field">
        <label htmlFor={id('rhythm-n')} className="add-task-form__label">
          Check in every
        </label>
        <div className="add-task-form__row">
          <input
            id={id('rhythm-n')}
            className="add-task-form__input add-task-form__input--number"
            type="number"
            inputMode="numeric"
            min={RHYTHM_MIN}
            max={RHYTHM_MAX}
            step={1}
            value={draft.rhythmN}
            aria-invalid={invalid('rhythm')}
            aria-describedby={describedBy('rhythm')}
            onChange={(e) => set({ rhythmN: e.target.value, rhythmTouched: true })}
          />
          <select
            className="add-task-form__input add-task-form__select"
            aria-label="Rhythm unit"
            value={draft.rhythmUnit}
            onChange={(e) => set({ rhythmUnit: e.target.value as RhythmUnit, rhythmTouched: true })}
          >
            {UNIT_OPTIONS.map((u) => (
              <option key={u.value} value={u.value}>
                {u.label}
              </option>
            ))}
          </select>
        </div>
        <FieldError id={id('rhythm-error')} message={errors.rhythm} />
      </div>
      {lastContacted}

      <div className="add-task-form__field">
        <label htmlFor={id('jar')} className="add-task-form__label">
          Jar
        </label>
        <select
          id={id('jar')}
          className="add-task-form__input add-task-form__select"
          value={draft.jarId}
          onChange={(e) => onChange(withJar(draft, jars, e.target.value))}
        >
          {sortedJars(jars).map((j) => (
            <option key={j.id} value={j.id}>
              {j.name}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="add-task-form__field add-task-form__dates" aria-describedby={describedBy('importantDates')}>
        <legend className="add-task-form__label">Important dates (optional)</legend>
        {draft.dates.map((d, i) => {
          const n = i + 1
          return (
            <div key={d.id} className="add-task-form__date" role="group" aria-label={`Important date ${n}`}>
              <select
                className="add-task-form__input add-task-form__select"
                aria-label={`Date ${n} kind`}
                value={d.kind}
                onChange={(e) => setDate(d.id, { kind: e.target.value as ImportantDateKind })}
              >
                {DATE_KIND_OPTIONS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </select>
              {d.kind === 'custom' && (
                <input
                  className="add-task-form__input"
                  type="text"
                  aria-label={`Date ${n} label`}
                  placeholder="Label"
                  maxLength={DATE_LABEL_MAX}
                  value={d.label}
                  autoComplete="off"
                  onChange={(e) => setDate(d.id, { label: e.target.value })}
                />
              )}
              <select
                className="add-task-form__input add-task-form__select"
                aria-label={`Date ${n} month`}
                value={d.month}
                onChange={(e) => setDate(d.id, { month: e.target.value })}
              >
                {MONTHS.map((m, mi) => (
                  <option key={m} value={String(mi + 1)}>
                    {m}
                  </option>
                ))}
              </select>
              <input
                className="add-task-form__input add-task-form__input--number"
                type="number"
                inputMode="numeric"
                min={1}
                max={31}
                step={1}
                aria-label={`Date ${n} day`}
                placeholder="Day"
                value={d.day}
                onChange={(e) => setDate(d.id, { day: e.target.value })}
              />
              <button
                type="button"
                className="add-task-form__btn add-task-form__btn--ghost"
                aria-label={`Remove important date ${n}`}
                onClick={() => removeDate(d.id)}
              >
                Remove
              </button>
            </div>
          )
        })}
        <FieldError id={id('importantDates-error')} message={errors.importantDates} />
        <div>
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost"
            disabled={draft.dates.length >= IMPORTANT_DATES_MAX}
            onClick={addDate}
          >
            Add a date
          </button>
        </div>
      </fieldset>

      <div className="add-task-form__field">
        <MonsterPicker value={draft.monster} onChange={(monster) => set({ monster })} />
      </div>
    </>
  )
}
