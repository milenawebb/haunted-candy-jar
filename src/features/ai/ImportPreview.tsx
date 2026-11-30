import { memo, useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { generateId } from '../../utils/idGen'
import { DatePicker } from '../forms/DatePicker'
import { FormFrame } from '../forms/taskFormShared'
import { jarsInOrder } from '../jars/jarRules'
import { lastContactedFromDate, toDateValue } from '../people/lastContacted'
import { FALLBACK_RHYTHM, splitTags } from '../people/personDraft'
import { validatePersonInput, type PersonInput, type PersonInputErrors } from '../people/personTypes'
import { useActiveJar } from '../../hooks/useActiveJar'
import { useTaskStore } from '../tasks/taskStore'
import { useAnnounce } from '../undo/announce'
import type { ImportedContact } from '../../../worker/schemas'
import { downscaleImage, importContacts } from './aiClient'
import { IMPORT_FALLBACK, IMPORT_IMAGE_NEEDS_AI, IMPORT_NOTHING_FOUND } from './importText'
import { guessContacts } from './localImport'
import { ColumnMapping } from './ColumnMapping'
import {
  EXAMPLE_CSV,
  FILE_MAX_BYTES,
  contactsFromCsv,
  fileKindOf,
  guessMapping,
  parseVcf,
  readCsvTable,
  rowLimitNote,
  type CsvField,
  type CsvMapping,
  type CsvTable,
} from './fileImport'
import { downloadText } from '../../utils/downloadFile'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './ImportPreview.css'


interface RowDraft {
  key: string
  include: boolean
  name: string
  phone: string
  email: string
  tags: string
  notes: string
  lastContacted: string
}

function toRow(c: ImportedContact): RowDraft {
  return {
    key: generateId(),
    include: true,
    name: c.name,
    phone: c.phone ?? '',
    email: c.email ?? '',
    tags: (c.tags ?? []).join(', '),
    notes: c.notes ?? '',
    lastContacted: c.lastContacted ?? '',
  }
}

interface Checked {
  errors: PersonInputErrors
  dateError: string | null
  ok: boolean
}

type Step =
  | { kind: 'input'; message: string | null }
  | { kind: 'loading' }
  | { kind: 'mapping' }
  | { kind: 'preview'; note: string | null }

type Source = 'text' | 'image' | 'file'
const SOURCE_LABELS: Record<Source, string> = { text: 'Paste text', image: 'Screenshot', file: 'File' }

function rowInput(r: RowDraft, rhythm: PersonInput['rhythm']): PersonInput {
  return { name: r.name, phone: r.phone, email: r.email, tags: splitTags(r.tags), notes: r.notes, rhythm, importantDates: [] }
}

// Memoized: with up to 500 rows from a file, only the row being edited re-renders.
const Row = memo(function Row({
  row,
  index,
  errors,
  dateError,
  onRowChange,
}: {
  row: RowDraft
  index: number
  errors: PersonInputErrors
  dateError: string | null
  onRowChange: (key: string, patch: Partial<RowDraft>) => void
}) {
  const onChange = (patch: Partial<RowDraft>) => onRowChange(row.key, patch)
  const uid = useId()
  const label = row.name.trim() || `person ${index + 1}`
  const field = (name: 'name' | 'phone' | 'email' | 'tags' | 'notes', text: string, type = 'text') => {
    const error = errors[name]
    return (
      <div className="add-task-form__field import-row__field">
        <label htmlFor={`${uid}-${name}`} className="add-task-form__label">
          {text}
        </label>
        <input
          id={`${uid}-${name}`}
          type={type}
          className="add-task-form__input"
          value={row[name]}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${uid}-${name}-error` : undefined}
          onChange={(e) => onChange({ [name]: e.target.value })}
        />
        {error && (
          <p id={`${uid}-${name}-error`} className="add-task-form__error">
            {error}
          </p>
        )}
      </div>
    )
  }
  return (
    <li className={row.include ? 'import-row' : 'import-row import-row--skipped'} data-testid="import-row">
      <label className="import-row__include">
        <input type="checkbox" checked={row.include} onChange={(e) => onChange({ include: e.target.checked })} />
        <span>Include {label}</span>
      </label>
      <div className="import-row__fields">
        {field('name', 'Name')}
        {field('phone', 'Phone', 'tel')}
        {field('email', 'Email', 'email')}
        {field('tags', 'Tags (comma separated)')}
        {/* Notes are saved too, so they are shown and editable like the rest. */}
        {field('notes', 'Notes')}
        <div className="import-row__field">
          <DatePicker
            label="Last contacted"
            value={row.lastContacted}
            onChange={(v) => onChange({ lastContacted: v })}
            max={toDateValue(Date.now())}
            quickPicks="past"
            describedBy={dateError ? `${uid}-date-error` : undefined}
          />
          {dateError && (
            <p id={`${uid}-date-error`} className="add-task-form__error">
              {dateError}
            </p>
          )}
        </div>
      </div>
    </li>
  )
})

function Body({ onClose, headingId }: { onClose: () => void; headingId: string }) {
  const { state, dispatch } = useTaskStore()
  const { announce } = useAnnounce()
  const ids = useId()
  const activeJar = useActiveJar()
  const jars = jarsInOrder(state.extra.jars)
  const startJar = jars.find((j) => j.id === activeJar && j.defaultRhythm !== null) ?? jars.find((j) => j.defaultRhythm) ?? jars[0]
  const [jarId, setJarId] = useState(startJar?.id ?? '')
  const [source, setSource] = useState<Source>('text')
  const [text, setText] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [step, setStep] = useState<Step>({ kind: 'input', message: null })
  const [rows, setRows] = useState<RowDraft[]>([])
  // A CSV file waiting for its column mapping (and kept so Back from the preview returns to it).
  const [csv, setCsv] = useState<{ table: CsvTable; mapping: CsvMapping } | null>(null)
  const abort = useRef<AbortController | null>(null)
  useEffect(() => () => abort.current?.abort(), [])

  const jar = jars.find((j) => j.id === jarId)
  const rhythm = jar?.defaultRhythm ?? FALLBACK_RHYTHM
  const now = Date.now()
  // Validation is cached per row object, so an edit only re-checks (and re-renders) that row.
  const cache = useRef(new WeakMap<RowDraft, { rhythm: PersonInput['rhythm']; day: string; value: Checked }>())
  const day = toDateValue(now)
  const checked = rows.map((r) => {
    const hit = cache.current.get(r)
    if (hit && hit.rhythm === rhythm && hit.day === day) return hit.value
    const v = validatePersonInput(rowInput(r, rhythm))
    const d = lastContactedFromDate(r.lastContacted, now)
    const value: Checked = {
      errors: v.ok ? {} : v.errors,
      dateError: d.kind === 'error' ? d.message : null,
      ok: v.ok && d.kind !== 'error',
    }
    cache.current.set(r, { rhythm, day, value })
    return value
  })
  const onRowChange = useCallback(
    (key: string, patch: Partial<RowDraft>) => setRows((rs) => rs.map((x) => (x.key === key ? { ...x, ...patch } : x))),
    [],
  )
  const included = rows.filter((r) => r.include)
  const blocked = rows.some((r, i) => r.include && !checked[i]!.ok)

  const showRows = (contacts: ImportedContact[], note: string | null) => {
    if (contacts.length === 0) {
      setStep({ kind: 'input', message: note ?? IMPORT_NOTHING_FOUND })
      return
    }
    setRows(contacts.map(toRow))
    setStep({ kind: 'preview', note })
  }

  /** Reads a .csv or .vcf right here. No AI call and nothing is uploaded. */
  const readFile = async () => {
    setCsv(null)
    if (!file) {
      setStep({ kind: 'input', message: 'Choose a .csv or .vcf file first.' })
      return
    }
    const kind = fileKindOf(file.name)
    if (!kind) {
      setStep({ kind: 'input', message: 'Pick a .csv or .vcf file.' })
      return
    }
    if (file.size > FILE_MAX_BYTES) {
      setStep({ kind: 'input', message: 'That file is too big. Keep it under 5 MB.' })
      return
    }
    let content: string
    try {
      content = await file.text()
    } catch {
      setStep({ kind: 'input', message: 'Could not read that file.' })
      return
    }
    if (kind === 'vcf') {
      const result = parseVcf(content)
      showRows(result.contacts, result.truncated ? rowLimitNote(result.total) : null)
      return
    }
    const table = readCsvTable(content)
    if (!table || table.rows.length === 0) {
      setStep({ kind: 'input', message: IMPORT_NOTHING_FOUND })
      return
    }
    setCsv({ table, mapping: guessMapping(table.headers) })
    setStep({ kind: 'mapping' })
  }
  const continueFromMapping = () => {
    if (!csv) return
    showRows(contactsFromCsv(csv.table, csv.mapping), csv.table.truncated ? rowLimitNote(csv.table.total) : null)
  }
  const find = async (e: FormEvent) => {
    e.preventDefault()
    if (source === 'file') {
      await readFile()
      return
    }
    if (source === 'text' && text.trim() === '') {
      setStep({ kind: 'input', message: 'Paste a few names first.' })
      return
    }
    if (source === 'image' && !file) {
      setStep({ kind: 'input', message: 'Choose a screenshot first.' })
      return
    }
    const controller = new AbortController()
    abort.current = controller
    setStep({ kind: 'loading' })
    let request: Parameters<typeof importContacts>[0]
    if (source === 'text') {
      request = { text: text.trim().slice(0, 20_000) }
    } else {
      try {
        request = await downscaleImage(file!)
      } catch {
        setStep({ kind: 'input', message: 'That file does not look like a picture.' })
        return
      }
    }
    const result = await importContacts(request, controller.signal)
    if (controller.signal.aborted) return
    if (result.ok) {
      const left = result.data.dropped
      showRows(
        result.data.contacts,
        left > 0 ? `${left === 1 ? '1 row' : `${left} rows`} did not look like people and ${left === 1 ? 'was' : 'were'} left out.` : null,
      )
      return
    }
    if (result.reason === 'aborted') return
    // Template fallback: a local guess for text; screenshots need the AI.
    if (source === 'image') {
      setStep({ kind: 'input', message: IMPORT_IMAGE_NEEDS_AI })
      return
    }
    showRows(guessContacts(text), IMPORT_FALLBACK[result.reason])
  }

  const cancel = () => {
    abort.current?.abort()
    setStep({ kind: 'input', message: null })
  }

  const confirm = () => {
    if (!jar || blocked || included.length === 0) return
    const t = Date.now()
    const people = rows.flatMap((r, i) => {
      if (!r.include || !checked[i]!.ok) return []
      const d = lastContactedFromDate(r.lastContacted, t)
      return [
        {
          id: generateId(),
          input: rowInput(r, rhythm),
          ...(d.kind === 'set' ? { lastContact: { at: d.at, entryId: generateId() } } : {}),
        },
      ]
    })
    dispatch({ type: 'IMPORT_PEOPLE', jarId: jar.id, people, now: t })
    dispatch({ type: 'SET_ACTIVE_JAR', id: jar.id })
    announce(`Added ${people.length === 1 ? '1 person' : `${people.length} people`} to the ${jar.name} jar`)
    onClose()
  }

  const jarPicker = (
    <div className="add-task-form__field">
      <label htmlFor={`${ids}-jar`} className="add-task-form__label">
        Add to jar
      </label>
      <select id={`${ids}-jar`} className="add-task-form__input add-task-form__select" value={jarId} onChange={(e) => setJarId(e.target.value)}>
        {jars.map((j) => (
          <option key={j.id} value={j.id}>
            {j.name}
          </option>
        ))}
      </select>
      <p className="add-task-form__hint">
        They check in every {rhythm.n} {rhythm.unit}
        {rhythm.n === 1 ? '' : 's'}. You can change that per person later.
      </p>
    </div>
  )

  return (
    <div className="help-panel import-preview">
      <h2 id={headingId} className="help-panel__heading">
        Import people
      </h2>
      {step.kind === 'mapping' && csv ? (
        <ColumnMapping
          table={csv.table}
          mapping={csv.mapping}
          onChange={(field: CsvField, column: number) =>
            setCsv((c) => (c ? { ...c, mapping: { ...c.mapping, [field]: column } } : c))
          }
          onBack={() => setStep({ kind: 'input', message: null })}
          onContinue={continueFromMapping}
        />
      ) : step.kind === 'preview' ? (
        <>
          {step.note && (
            <p className="import-preview__note" role="status">
              {step.note}
            </p>
          )}
          {jarPicker}
          <p className="add-task-form__hint">Check each person before adding. Nothing is saved until you tap Add.</p>
          <ul className="import-preview__rows" aria-label="People found">
            {rows.map((r, i) => (
              <Row
                key={r.key}
                row={r}
                index={i}
                errors={checked[i]!.errors}
                dateError={checked[i]!.dateError}
                onRowChange={onRowChange}
              />
            ))}
          </ul>
          {blocked && (
            <p className="add-task-form__error" role="alert">
              Fix the marked fields, or untick those people.
            </p>
          )}
          <div className="help-panel__actions">
            <button
              type="button"
              className="add-task-form__btn add-task-form__btn--ghost"
              onClick={() => setStep(csv ? { kind: 'mapping' } : { kind: 'input', message: null })}
            >
              Back
            </button>
            <button type="button" className="add-task-form__btn" disabled={blocked || included.length === 0} onClick={confirm}>
              {included.length === 1 ? 'Add 1 person' : `Add ${included.length} people`}
            </button>
          </div>
        </>
      ) : (
        <form className="add-task-form" onSubmit={find} noValidate>
          <div role="radiogroup" aria-label="Import from" className="add-task-form__kind">
            {(['text', 'image', 'file'] as const).map((s) => (
              <label key={s} className={source === s ? 'add-task-form__kind-option add-task-form__kind-option--on' : 'add-task-form__kind-option'}>
                <input
                  type="radio"
                  className="add-task-form__kind-radio"
                  name={`${ids}-source`}
                  value={s}
                  checked={source === s}
                  onChange={() => {
                    setSource(s)
                    // A screenshot and a contacts file are different picks.
                    setFile(null)
                    setCsv(null)
                  }}
                />
                {SOURCE_LABELS[s]}
              </label>
            ))}
          </div>
          {source === 'text' ? (
            <div className="add-task-form__field">
              <label htmlFor={`${ids}-text`} className="add-task-form__label">
                Paste your contacts
              </label>
              <textarea
                id={`${ids}-text`}
                className="add-task-form__input add-task-form__textarea import-preview__text"
                rows={7}
                maxLength={20_000}
                placeholder={'Mina Moonbeam, mina@example.com, 555-0142\nBoris Batley 555-0199'}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
          ) : source === 'image' ? (
            <div className="add-task-form__field">
              <label htmlFor={`${ids}-file`} className="add-task-form__label">
                Choose a screenshot
              </label>
              <input
                id={`${ids}-file`}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="add-task-form__input"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
            </div>
          ) : (
            <div className="add-task-form__field">
              <label htmlFor={`${ids}-contacts-file`} className="add-task-form__label">
                Choose a CSV or vCard file
              </label>
              <input
                id={`${ids}-contacts-file`}
                type="file"
                accept=".csv,.vcf,text/csv,text/vcard,text/x-vcard"
                className="add-task-form__input"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              />
              <button
                type="button"
                className="import-preview__link"
                onClick={() => downloadText('haunted-candy-jar-example.csv', 'text/csv;charset=utf-8', EXAMPLE_CSV)}
              >
                See an example file
              </button>
            </div>
          )}
          <p className="add-task-form__hint">
            {source === 'file'
              ? 'Your file is read right here in your browser. Nothing is uploaded. Up to 500 people per import.'
              : `Tapping Find people sends this ${source === 'text' ? 'text' : 'picture'} once to the AI helper. It is not stored.`}
          </p>
          {step.kind === 'input' && step.message && (
            <p className="import-preview__note" role="status">
              {step.message}
            </p>
          )}
          {step.kind === 'loading' ? (
            <div className="help-panel__actions">
              <p className="import-preview__loading" role="status">
                Summoning your people...
              </p>
              <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={cancel}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="help-panel__actions">
              <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
                Close
              </button>
              <button type="submit" className="add-task-form__btn">
                {source === 'file' ? 'Read file' : 'Find people'}
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  )
}

/**
 * Import people from pasted text or a screenshot (Req 8.1, 8.4 to 8.6, 8.11).
 * The AI helper runs only on "Find people". The preview lists every person
 * found with editable fields, an include checkbox, inline errors from the
 * Person rules and an optional "Last contacted" date; "Add" stays disabled
 * while an included row is invalid, and nothing is saved before it. When the
 * AI is offline, over its limit or fails, pasted text gets a local
 * line-by-line guess instead, with one sentence saying so.
 */
export function ImportPreview({ onClose }: { onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <Body onClose={onClose} headingId={headingId} />}</FormFrame>
}
