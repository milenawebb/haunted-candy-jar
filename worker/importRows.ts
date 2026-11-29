/**
 * Pure validation of model output for imports (Property 16). The model's
 * answer is untrusted: it is parsed leniently, every row goes through the
 * same Person field rules as the forms (validatePersonInput), invalid rows
 * are dropped and counted, and at most 50 come back.
 */
import { NOTES_MAX, validatePersonInput } from '../src/features/people/personTypes'
import { IMPORT_ROWS_MAX, type ImportResponse, type ImportedContact } from './schemas'

/**
 * Pulls the JSON out of a model reply: an object or array as is, or the first
 * {...} or [...] block in a string (models like to wrap JSON in prose or code
 * fences). Null when there is none.
 */
export function lenientJson(output: unknown): unknown {
  if (output === null || output === undefined) return null
  if (typeof output === 'object') {
    // Workers AI text models answer { response: string | object }.
    const response = (output as { response?: unknown }).response
    if (response !== undefined) return lenientJson(response)
    return output
  }
  if (typeof output !== 'string') return null
  const text = output.trim()
  try {
    return JSON.parse(text)
  } catch {
    // fall through to block search
  }
  // Whichever block opens first is the outer one ("[{...}]" is an array, not its first object).
  const shapes = (
    [
      ['{', '}'],
      ['[', ']'],
    ] as const
  )
    .filter(([open]) => text.includes(open))
    .sort((a, b) => text.indexOf(a[0]) - text.indexOf(b[0]))
  for (const [open, close] of shapes) {
    const start = text.indexOf(open)
    const end = text.lastIndexOf(close)
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1))
      } catch {
        // try the next shape
      }
    }
  }
  return null
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

function tagsOf(v: unknown): string[] {
  if (Array.isArray(v)) return v.map(str).filter((t) => t.trim().length > 0)
  if (typeof v === 'string') return v.split(',').filter((t) => t.trim().length > 0)
  return []
}

/** A real "yyyy-mm-dd" no later than `latest` ("yyyy-mm-dd"), else undefined. */
export function cleanDate(v: unknown, latest: string): string | undefined {
  const s = str(v).trim()
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s)
  if (!m) return undefined
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const date = new Date(Date.UTC(y, mo - 1, d))
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return undefined
  if (y < 1900 || s > latest) return undefined
  return s
}

/**
 * Validates one row with the Person form rules. Notes longer than the limit
 * are shortened rather than dropping the person. A bad lastContacted date is
 * left out, not a reason to drop the row.
 */
export function validateRow(raw: unknown, latestDay: string): ImportedContact | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const v = validatePersonInput({
    name: str(r.name),
    phone: str(r.phone),
    email: str(r.email),
    tags: tagsOf(r.tags),
    notes: str(r.notes).slice(0, NOTES_MAX),
    rhythm: { n: 30, unit: 'day' },
    importantDates: [],
  })
  if (!v.ok) return null
  const lastContacted = cleanDate(r.lastContacted, latestDay)
  return {
    name: v.value.name,
    ...(v.value.phone ? { phone: v.value.phone } : {}),
    ...(v.value.email ? { email: v.value.email } : {}),
    ...(v.value.tags.length ? { tags: v.value.tags } : {}),
    ...(v.value.notes.trim() ? { notes: v.value.notes.trim() } : {}),
    ...(lastContacted ? { lastContacted } : {}),
  }
}

/**
 * The import response from raw model output. `latestDay` is the latest
 * allowed lastContacted day; the server passes tomorrow (UTC) so a user ahead
 * of UTC is not cut off, and the client checks again against its local today.
 */
export function importRowsFrom(output: unknown, latestDay: string): ImportResponse {
  const parsed = lenientJson(output)
  const rows: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { contacts?: unknown }).contacts)
      ? ((parsed as { contacts: unknown[] }).contacts)
      : []
  const contacts: ImportedContact[] = []
  let dropped = 0
  for (const row of rows) {
    const c = validateRow(row, latestDay)
    if (c && contacts.length < IMPORT_ROWS_MAX) contacts.push(c)
    else dropped++
  }
  return { contacts, dropped }
}
