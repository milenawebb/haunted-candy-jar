/**
 * Pure file import: CSV and vCard parsing for the Import dialog. Everything
 * runs in the browser on text the user picked, with no AI call and no upload.
 * Rows come out as ImportedContact, the same shape the AI helper returns, so
 * they go through the same editable preview and the same Person validation.
 * No DOM, no clock (`now` is passed where a date needs it).
 */
import type { ImportedContact } from '../../../worker/schemas'

/** The most rows one file import reads. */
export const FILE_ROWS_MAX = 500
/** The biggest file read, in bytes. */
export const FILE_MAX_BYTES = 5 * 1024 * 1024

const EMAIL = /[^\s@,;|<>()]+@[^\s@,;|<>()]+\.[^\s@,;|<>()]+/

/** One sentence when a file has more than the limit. */
export function rowLimitNote(total: number, shown: number = FILE_ROWS_MAX): string {
  return `That file has ${total} rows. Only the first ${shown} are shown, so import the rest in another round.`
}

/* ------------------------------------------------------------------ CSV */

function detectDelimiter(text: string): string {
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 }
  let inQuotes = false
  for (const c of text) {
    if (c === '"') inQuotes = !inQuotes
    else if (!inQuotes) {
      if (c === '\n' || c === '\r') break
      if (c in counts) counts[c]!++
    }
  }
  let best = ','
  for (const d of [';', '\t']) if (counts[d]! > counts[best]!) best = d
  return best
}

/**
 * Parses CSV text into rows of cells (RFC 4180 style). Handles quoted fields,
 * delimiters and line breaks inside quotes, doubled quotes, CRLF, a BOM, and
 * the Excel flavors: a `sep=;` first line, and semicolon or tab separated
 * files. Blank rows are dropped.
 */
export function parseCsv(text: string): string[][] {
  let s = text.replace(/^\uFEFF/, '')
  let delim: string | null = null
  const sep = /^sep=(.)\r?\n/i.exec(s)
  if (sep) {
    delim = sep[1]!
    s = s.slice(sep[0].length)
  }
  delim ??= detectDelimiter(s)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (inQuotes) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"'
          i++
        } else inQuotes = false
      } else field += c
    } else if (c === '"' && field.trim() === '') {
      // A quote opens a quoted field only at the start of a field.
      field = ''
      inQuotes = true
    } else if (c === delim) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++
      row.push(field)
      field = ''
      rows.push(row)
      row = []
    } else field += c
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''))
}

/** What each CSV column can hold. */
export type CsvField = 'name' | 'first' | 'last' | 'phone' | 'email' | 'tags' | 'notes' | 'lastContacted'
export const CSV_FIELDS: readonly { field: CsvField; label: string }[] = [
  { field: 'name', label: 'Name' },
  { field: 'first', label: 'First name' },
  { field: 'last', label: 'Last name' },
  { field: 'phone', label: 'Phone' },
  { field: 'email', label: 'Email' },
  { field: 'tags', label: 'Tags' },
  { field: 'notes', label: 'Notes' },
  { field: 'lastContacted', label: 'Last contacted' },
]
/** Column index per field, or -1 for none. */
export type CsvMapping = Record<CsvField, number>

const EXACT: Record<CsvField, readonly string[]> = {
  name: ['name', 'fullname', 'contactname', 'displayname', 'person', 'contact'],
  first: ['firstname', 'first', 'givenname', 'fname', 'forename'],
  last: ['lastname', 'last', 'surname', 'familyname', 'lname'],
  phone: ['phone', 'phonenumber', 'mobile', 'mobilephone', 'mobilenumber', 'cell', 'cellphone', 'tel', 'telephone', 'phone1value', 'workphone', 'homephone'],
  email: ['email', 'emailaddress', 'mail', 'email1value', 'eaddress', 'workemail', 'homeemail'],
  tags: ['tags', 'tag', 'labels', 'label', 'groups', 'group', 'categories', 'category'],
  notes: ['notes', 'note', 'comments', 'comment', 'description', 'memo', 'remarks'],
  lastContacted: [
    'lastcontacted', 'lastcontact', 'lastcontactdate', 'lastcontactedon', 'lastcontacteddate', 'lastspoke',
    'lastspoken', 'lastcall', 'lastcalled', 'lastreachedout', 'lasttalked', 'dateoflastcontact', 'lastcheckin',
  ],
}
const LOOSE: Partial<Record<CsvField, readonly string[]>> = {
  phone: ['phone', 'mobile', 'cell'],
  email: ['email', 'mail'],
  tags: ['tag', 'label', 'categor'],
  notes: ['note', 'comment'],
  lastContacted: ['lastcontact', 'lastspoke', 'lastcall'],
}

const normalizeHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '')

/** Maps columns by their header names. Each column is used for at most one field. */
export function guessMapping(headers: readonly string[]): CsvMapping {
  const norm = headers.map(normalizeHeader)
  const mapping: CsvMapping = { name: -1, first: -1, last: -1, phone: -1, email: -1, tags: -1, notes: -1, lastContacted: -1 }
  const used = new Set<number>()
  const take = (field: CsvField, test: (h: string) => boolean) => {
    if (mapping[field] >= 0) return
    const at = norm.findIndex((h, i) => !used.has(i) && h !== '' && test(h))
    if (at >= 0) {
      mapping[field] = at
      used.add(at)
    }
  }
  for (const { field } of CSV_FIELDS) take(field, (h) => EXACT[field].includes(h))
  for (const { field } of CSV_FIELDS) {
    const loose = LOOSE[field]
    if (loose) take(field, (h) => loose.some((l) => h.includes(l)))
  }
  return mapping
}

/** True when the mapping gives every row a way to get a name. */
export const hasNameColumn = (m: CsvMapping) => m.name >= 0 || m.first >= 0 || m.last >= 0

export interface CsvTable {
  headers: string[]
  /** Data rows, at most FILE_ROWS_MAX. */
  rows: string[][]
  /** How many data rows the file had. */
  total: number
  truncated: boolean
}

/**
 * Reads CSV text as a header row plus data rows. A first row that holds an
 * email address is data, not a header, and gets "Column 1", "Column 2"...
 * Null when the file has no rows at all.
 */
export function readCsvTable(text: string, max: number = FILE_ROWS_MAX): CsvTable | null {
  const all = parseCsv(text)
  if (all.length === 0) return null
  const first = all[0]!
  const headerless = first.some((c) => EMAIL.test(c))
  const width = Math.max(...all.slice(0, 50).map((r) => r.length))
  const headers = headerless
    ? Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
    : first.map((h, i) => h.trim() || `Column ${i + 1}`)
  const data = headerless ? all : all.slice(1)
  return {
    headers,
    rows: data.slice(0, max),
    total: data.length,
    truncated: data.length > max,
  }
}

function validYmd(y: number, m: number, d: number): string {
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return ''
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * A date cell as "yyyy-mm-dd", or '' when it is not a date. Reads ISO dates,
 * slash/dot/dash dates (month first, unless the first number is above 12) and
 * dates with a month name such as "Oct 3, 2025".
 */
export function toIsoDate(raw: string): string {
  const s = raw.trim()
  if (s === '') return ''
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s)
  if (m) return validYmd(Number(m[1]), Number(m[2]), Number(m[3]))
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s)
  if (m) {
    const a = Number(m[1])
    const b = Number(m[2])
    let y = Number(m[3])
    if (m[3]!.length === 2) y += y < 70 ? 2000 : 1900
    return a > 12 ? validYmd(y, b, a) : validYmd(y, a, b)
  }
  if (/[a-z]{3}/i.test(s)) {
    const t = Date.parse(s)
    if (!Number.isNaN(t)) {
      const d = new Date(t)
      return validYmd(d.getFullYear(), d.getMonth() + 1, d.getDate())
    }
  }
  return ''
}

/** Splits a tags cell on commas, semicolons and bars. */
export function splitTagCell(cell: string): string[] {
  return cell
    .split(/[,;|]/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
}

/** Turns table rows into contacts with the chosen column mapping. Blank rows are skipped. */
export function contactsFromCsv(table: CsvTable, mapping: CsvMapping): ImportedContact[] {
  const out: ImportedContact[] = []
  for (const row of table.rows) {
    const cell = (field: CsvField) => (mapping[field] >= 0 ? (row[mapping[field]] ?? '').trim() : '')
    const full = cell('name')
    const name = full || [cell('first'), cell('last')].filter(Boolean).join(' ')
    const phone = cell('phone')
    const email = cell('email')
    const tags = splitTagCell(cell('tags'))
    const notes = cell('notes')
    const lastContacted = toIsoDate(cell('lastContacted'))
    if (!name && !phone && !email && tags.length === 0 && !notes) continue
    out.push({
      name,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(notes ? { notes } : {}),
      ...(lastContacted ? { lastContacted } : {}),
    })
  }
  return out
}

/** A small example people can download, open in Excel or Sheets, and edit. */
export const EXAMPLE_CSV = [
  'Name,Phone,Email,Tags,Notes,Last contacted',
  'Mina Moonbeam,555-0142,mina@example.com,coven; dog person,"Loves moonlit walks. New puppy named Fang.",2025-10-12',
  '"Hexley, Hazel",555-0188,hazel@example.com,"vip, investor","Owns two duplexes.',
  'Likes numbers first.",2025-09-30',
  'Boris Batley,555-0131,boris@example.com,open house,"Said ""call me after the fair"".",',
  '',
].join('\r\n')

/* ---------------------------------------------------------------- vCard */

export interface FileResult {
  contacts: ImportedContact[]
  /** How many contacts or rows the file had. */
  total: number
  truncated: boolean
}

function decodeQuotedPrintable(value: string): string {
  const bytes: number[] = []
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!
    if (c === '=' && /^[0-9a-f]{2}$/i.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16))
      i += 2
    } else bytes.push(c.charCodeAt(0) & 0xff)
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes))
  } catch {
    return value
  }
}

function unescapeValue(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))
}

/** Splits on separators that are not backslash-escaped, then unescapes each part. */
function splitValue(value: string, sep: ';' | ','): string[] {
  const parts: string[] = []
  let cur = ''
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!
    if (c === '\\' && i + 1 < value.length) {
      cur += c + value[i + 1]!
      i++
    } else if (c === sep) {
      parts.push(cur)
      cur = ''
    } else cur += c
  }
  parts.push(cur)
  return parts.map(unescapeValue)
}

/** Unfolds continuation lines, and quoted-printable soft line breaks of vCard 2.1. */
function unfoldLines(text: string): string[] {
  const raw = text.replace(/^\uFEFF/, '').replace(/\r\n|\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
  const lines: string[] = []
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i]!
    if (/ENCODING=QUOTED-PRINTABLE/i.test(line)) {
      while (line.endsWith('=') && i + 1 < raw.length) {
        line = line.slice(0, -1) + raw[++i]!
      }
    }
    lines.push(line)
  }
  return lines
}

interface Prop {
  name: string
  params: string
  value: string
}

function parseProp(line: string): Prop | null {
  const m = /^([^:;]+)((?:;[^:]*)*):(.*)$/.exec(line)
  if (!m) return null
  const name = m[1]!.replace(/^.*\./, '').toUpperCase() // drop an Apple group prefix such as "item1."
  const params = m[2]!
  let value = m[3]!
  if (/ENCODING=QUOTED-PRINTABLE/i.test(params)) value = decodeQuotedPrintable(value)
  return { name, params, value }
}

const isPref = (p: Prop) => /pref/i.test(p.params)

/** Picks the preferred (else first) value, and lists the others. */
function primaryAndRest(props: Prop[], clean: (v: string) => string): { first: string; rest: string[] } {
  const values = props.map((p) => ({ p, v: clean(p.value).trim() })).filter((x) => x.v !== '')
  if (values.length === 0) return { first: '', rest: [] }
  const at = Math.max(0, values.findIndex((x) => isPref(x.p)))
  const first = values[at]!.v
  return { first, rest: values.filter((_, i) => i !== at).map((x) => x.v) }
}

/**
 * Reads vCard text (2.1, 3.0 or 4.0, one contact or thousands, such as a
 * Google Contacts or iPhone export). Takes the name, the first phone and
 * email (the preferred one when marked), notes and categories (as tags).
 * Extra phones and emails are kept in the notes so nothing is lost.
 */
export function parseVcf(text: string, max: number = FILE_ROWS_MAX): FileResult {
  const cards: Prop[][] = []
  let current: Prop[] | null = null
  for (const line of unfoldLines(text)) {
    const upper = line.trim().toUpperCase()
    if (upper === 'BEGIN:VCARD') {
      current = []
    } else if (upper === 'END:VCARD') {
      if (current) cards.push(current)
      current = null
    } else if (current) {
      const prop = parseProp(line)
      if (prop) current.push(prop)
    }
  }
  const contacts: ImportedContact[] = []
  for (const props of cards) {
    const named = (n: string) => props.filter((p) => p.name === n)
    const fn = named('FN')[0]?.value
    let name = fn ? unescapeValue(fn).trim() : ''
    if (!name) {
      const n = named('N')[0]
      if (n) {
        const [family = '', given = '', additional = ''] = splitValue(n.value, ';')
        name = [given, additional, family].map((s) => s.trim()).filter(Boolean).join(' ')
      }
    }
    const tel = primaryAndRest(named('TEL'), (v) => v.replace(/^tel:/i, ''))
    const mail = primaryAndRest(named('EMAIL'), (v) => v)
    const noteParts = named('NOTE').map((p) => unescapeValue(p.value).trim()).filter(Boolean)
    if (tel.rest.length > 0) noteParts.push(`Other phones: ${tel.rest.join(', ')}`)
    if (mail.rest.length > 0) noteParts.push(`Other emails: ${mail.rest.join(', ')}`)
    const tags = named('CATEGORIES')
      .flatMap((p) => splitValue(p.value, ','))
      .map((t) => t.trim())
      .filter(Boolean)
    if (!name && !tel.first && !mail.first) continue
    const notes = noteParts.join('\n')
    contacts.push({
      name,
      ...(tel.first ? { phone: tel.first } : {}),
      ...(mail.first ? { email: mail.first } : {}),
      ...(tags.length > 0 ? { tags } : {}),
      ...(notes ? { notes } : {}),
    })
  }
  return { contacts: contacts.slice(0, max), total: contacts.length, truncated: contacts.length > max }
}

/** The kind of file by its name, or null when it is neither CSV nor vCard. */
export function fileKindOf(filename: string): 'csv' | 'vcf' | null {
  const ext = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase()
  if (ext === 'csv' || ext === 'tsv' || ext === 'txt') return 'csv'
  if (ext === 'vcf' || ext === 'vcard') return 'vcf'
  return null
}
