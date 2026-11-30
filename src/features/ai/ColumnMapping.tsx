import { useId } from 'react'
import { CSV_FIELDS, hasNameColumn, type CsvField, type CsvMapping, type CsvTable } from './fileImport'

/**
 * The small mapping step for a CSV file. Columns are matched by their header
 * names first; each field has a menu to fix the match, with a sample value
 * from the first row so it is easy to tell what a column holds.
 */
export function ColumnMapping({
  table,
  mapping,
  onChange,
  onBack,
  onContinue,
}: {
  table: CsvTable
  mapping: CsvMapping
  onChange: (field: CsvField, column: number) => void
  onBack: () => void
  onContinue: () => void
}) {
  const uid = useId()
  const sample = (col: number) => {
    if (col < 0) return ''
    const hit = table.rows.find((r) => (r[col] ?? '').trim() !== '')
    const v = (hit?.[col] ?? '').trim()
    return v.length > 40 ? `${v.slice(0, 40)}...` : v
  }
  const ready = hasNameColumn(mapping)
  return (
    <div className="column-mapping">
      <p className="add-task-form__hint">
        We matched your columns. Fix any that look off, then continue. Found {table.total}{' '}
        {table.total === 1 ? 'row' : 'rows'}.
      </p>
      <div className="column-mapping__grid">
        {CSV_FIELDS.map(({ field, label }) => (
          <div key={field} className="add-task-form__field column-mapping__field">
            <label htmlFor={`${uid}-${field}`} className="add-task-form__label">
              {label}
            </label>
            <select
              id={`${uid}-${field}`}
              className="add-task-form__input add-task-form__select"
              value={mapping[field]}
              onChange={(e) => onChange(field, Number(e.target.value))}
            >
              <option value={-1}>Skip this</option>
              {table.headers.map((h, i) => (
                <option key={i} value={i}>
                  {h}
                </option>
              ))}
            </select>
            {mapping[field] >= 0 && sample(mapping[field]) && (
              <p className="add-task-form__hint column-mapping__sample">Example: {sample(mapping[field])}</p>
            )}
          </div>
        ))}
      </div>
      {!ready && (
        <p className="add-task-form__error" role="alert">
          Pick the column that has the name.
        </p>
      )}
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onBack}>
          Back
        </button>
        <button type="button" className="add-task-form__btn" disabled={!ready} onClick={onContinue}>
          Continue
        </button>
      </div>
    </div>
  )
}
