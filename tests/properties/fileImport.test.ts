import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  EXAMPLE_CSV,
  FILE_ROWS_MAX,
  contactsFromCsv,
  fileKindOf,
  guessMapping,
  parseCsv,
  parseVcf,
  readCsvTable,
  rowLimitNote,
  toIsoDate,
} from '../../src/features/ai/fileImport'
import { validatePersonInput } from '../../src/features/people/personTypes'

/** File import: CSV and vCard parsing. Validates: file import (CSV quirks, vCard, 500 row limit) */

const quote = (cell: string) => (/[",\r\n]/.test(cell) || cell.trim() !== cell ? `"${cell.replace(/"/g, '""')}"` : cell)
const toCsv = (rows: string[][], eol = '\r\n') => rows.map((r) => r.map(quote).join(',')).join(eol)

describe('parseCsv', () => {
  it('round trips any table of cells with quotes, commas and line breaks', () => {
    const cell = fc.string({ unit: fc.constantFrom('a', 'b', ' ', ',', '"', '\n', '\r', 'é', '1'), maxLength: 8 })
    fc.assert(
      fc.property(fc.array(fc.array(cell, { minLength: 2, maxLength: 4 }), { minLength: 1, maxLength: 6 }), (rows) => {
        // Rows with every cell blank are dropped, and \r\n inside a quoted cell is kept as typed.
        const expected = rows.filter((r) => r.some((c) => c.trim() !== ''))
        fc.pre(rows.every((r) => r.length === rows[0]!.length))
        expect(parseCsv(toCsv(rows))).toEqual(expected)
      }),
      { numRuns: 200 },
    )
  })

  it('handles quotes, commas inside fields, doubled quotes and multi-line fields', () => {
    const text = 'Name,Notes\r\n"Hexley, Hazel","Said ""hi"""\r\n"Two\nlines",ok\r\n'
    expect(parseCsv(text)).toEqual([
      ['Name', 'Notes'],
      ['Hexley, Hazel', 'Said "hi"'],
      ['Two\nlines', 'ok'],
    ])
  })

  it('treats a quote in the middle of a field as plain text', () => {
    expect(parseCsv('5" tall,x')).toEqual([['5" tall', 'x']])
  })

  it('reads Excel files: BOM, sep= line, semicolons, tabs, LF, CR, no final newline', () => {
    expect(parseCsv('\uFEFFName;Phone\r\nMina;555-0142')).toEqual([['Name', 'Phone'], ['Mina', '555-0142']])
    expect(parseCsv('sep=;\r\nName;Phone\r\nMina;555-0142\r\n')).toEqual([['Name', 'Phone'], ['Mina', '555-0142']])
    expect(parseCsv('Name\tPhone\nMina\t555-0142\n')).toEqual([['Name', 'Phone'], ['Mina', '555-0142']])
    expect(parseCsv('a,b\rc,d')).toEqual([['a', 'b'], ['c', 'd']])
    // A semicolon inside quotes does not make the file semicolon separated.
    expect(parseCsv('Name,Notes\n"a;b;c",x')).toEqual([['Name', 'Notes'], ['a;b;c', 'x']])
  })

  it('drops blank rows and keeps short rows', () => {
    expect(parseCsv('a,b\n\n , \nc\n')).toEqual([['a', 'b'], ['c']])
    expect(parseCsv('')).toEqual([])
  })
})

describe('column mapping', () => {
  it('maps common headers, including Google Contacts and CRM exports', () => {
    const google = guessMapping(['First Name', 'Last Name', 'E-mail 1 - Value', 'Phone 1 - Value', 'Labels', 'Notes'])
    expect(google).toEqual({ name: -1, first: 0, last: 1, email: 2, phone: 3, tags: 4, notes: 5, lastContacted: -1 })
    const crm = guessMapping(['Full Name', 'Mobile', 'Email Address', 'Tags', 'Comments', 'Last Contacted'])
    expect(crm).toEqual({ name: 0, phone: 1, email: 2, tags: 3, notes: 4, lastContacted: 5, first: -1, last: -1 })
  })

  it('uses a column for at most one field', () => {
    const m = guessMapping(['Name', 'Email', 'Phone'])
    const cols = Object.values(m).filter((c) => c >= 0)
    expect(new Set(cols).size).toBe(cols.length)
  })

  it('builds contacts from first and last name, tags and dates', () => {
    const table = readCsvTable('First Name,Last Name,Email,Tags,Last Contacted\nMina,Moonbeam,mina@example.com,"coven; vip",10/12/2025\n,,,,\nBoris,,,,')!
    const contacts = contactsFromCsv(table, guessMapping(table.headers))
    expect(contacts).toEqual([
      { name: 'Mina Moonbeam', email: 'mina@example.com', tags: ['coven', 'vip'], lastContacted: '2025-10-12' },
      { name: 'Boris' },
    ])
  })

  it('treats a first row with an email as data, not a header', () => {
    const table = readCsvTable('Mina,mina@example.com\nBoris,boris@example.com')!
    expect(table.headers).toEqual(['Column 1', 'Column 2'])
    expect(table.total).toBe(2)
  })

  it('the example file reads cleanly and passes the Person rules', () => {
    const table = readCsvTable(EXAMPLE_CSV)!
    const contacts = contactsFromCsv(table, guessMapping(table.headers))
    expect(contacts.map((c) => c.name)).toEqual(['Mina Moonbeam', 'Hexley, Hazel', 'Boris Batley'])
    expect(contacts[1]!.notes).toBe('Owns two duplexes.\r\nLikes numbers first.')
    expect(contacts[2]!.notes).toBe('Said "call me after the fair".')
    for (const c of contacts) {
      const v = validatePersonInput({
        name: c.name, phone: c.phone ?? '', email: c.email ?? '', tags: c.tags ?? [], notes: c.notes ?? '',
        rhythm: { n: 30, unit: 'day' }, importantDates: [],
      })
      expect(v.ok).toBe(true)
    }
  })

  it('Validates: 500 row limit (the contacts that reach the preview are capped at 500, with a note)', () => {
    const csv = ['Name,Email', ...Array.from({ length: 700 }, (_, i) => `Ghost ${i},g${i}@example.com`)].join('\n')
    const table = readCsvTable(csv)!
    const contacts = contactsFromCsv(table, guessMapping(table.headers))
    expect(contacts).toHaveLength(500)
    expect(contacts[499]!.name).toBe('Ghost 499')
    expect(rowLimitNote(table.total, table.rows.length)).toContain('That file has 700 rows. Only the first 500 are shown')
    // A lower cap works the same way.
    const small = readCsvTable(csv, 25)!
    expect(small.rows).toHaveLength(25)
    expect(small.truncated).toBe(true)
    expect(rowLimitNote(700, 25)).toBe('That file has 700 rows. Only the first 25 are shown, so import the rest in another round.')
  })

  it('Validates: 500 row limit (reads the first 500 and says how many there were)', () => {
    const lines = ['Name,Email', ...Array.from({ length: 612 }, (_, i) => `Ghost ${i},g${i}@example.com`)]
    const table = readCsvTable(lines.join('\n'))!
    expect(table.rows).toHaveLength(FILE_ROWS_MAX)
    expect(table.total).toBe(612)
    expect(table.truncated).toBe(true)
    expect(rowLimitNote(612)).toBe('That file has 612 rows. Only the first 500 are shown, so import the rest in another round.')
    const exact = readCsvTable(['Name', ...Array.from({ length: 500 }, (_, i) => `G${i}`)].join('\n'))!
    expect(exact.truncated).toBe(false)
  })
})

describe('toIsoDate', () => {
  it('reads ISO, slash dates (month first unless impossible) and month names', () => {
    expect(toIsoDate('2025-10-12')).toBe('2025-10-12')
    expect(toIsoDate('2025-10-12 14:30:00')).toBe('2025-10-12')
    expect(toIsoDate('10/12/2025')).toBe('2025-10-12')
    expect(toIsoDate('25/12/2025')).toBe('2025-12-25')
    expect(toIsoDate('3.4.25')).toBe('2025-03-04')
    expect(toIsoDate('Oct 3, 2025')).toBe('2025-10-03')
  })
  it('gives nothing for text that is not a real date', () => {
    for (const s of ['', 'soon', '2025-02-30', '13/13/2025', '99']) expect(toIsoDate(s)).toBe('')
  })
})

describe('parseVcf', () => {
  const card = (...lines: string[]) => ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n')

  it('reads name, phones, emails and notes', () => {
    const r = parseVcf(
      card(
        'FN:Mina Moonbeam',
        'N:Moonbeam;Mina;;;',
        'TEL;TYPE=CELL:555-0142',
        'TEL;TYPE=HOME:555-0100',
        'EMAIL;TYPE=INTERNET:mina@example.com',
        'EMAIL;TYPE=WORK:mina@work.example.com',
        'NOTE:Loves moonlit walks\\, and cats.\\nPuppy: Fang',
        'CATEGORIES:coven,dog person',
      ),
    )
    expect(r.total).toBe(1)
    expect(r.contacts[0]).toEqual({
      name: 'Mina Moonbeam',
      phone: '555-0142',
      email: 'mina@example.com',
      tags: ['coven', 'dog person'],
      notes: 'Loves moonlit walks, and cats.\nPuppy: Fang\nOther phones: 555-0100\nOther emails: mina@work.example.com',
    })
  })

  it('reads a file with many contacts (Google and iPhone styles)', () => {
    const iphone = [
      'BEGIN:VCARD', 'VERSION:3.0', 'N:Batley;Boris;;;', 'FN:Boris Batley', 'item1.EMAIL;type=INTERNET;type=pref:boris@example.com',
      'item1.X-ABLabel:_$!<Other>!$_', 'TEL;type=CELL;type=VOICE;type=pref:(555) 0199', 'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQEASABIAAD', ' /2wBDAAEBAQEBAQEBAQEBAQEBAQEB', 'END:VCARD',
    ].join('\n')
    const google = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Hazel Hexley', 'N:Hexley;Hazel;;;', 'TEL;TYPE=CELL:+1 555 0188', 'END:VCARD'].join('\r\n')
    const r = parseVcf(`${iphone}\n${google}\n`)
    expect(r.contacts.map((c) => c.name)).toEqual(['Boris Batley', 'Hazel Hexley'])
    expect(r.contacts[0]).toEqual({ name: 'Boris Batley', phone: '(555) 0199', email: 'boris@example.com' })
    expect(r.contacts[1]!.phone).toBe('+1 555 0188')
  })

  it('builds a name from N when FN is missing, and prefers a marked preferred number', () => {
    const r = parseVcf(card('N:Moonbeam;Mina;Rose;Dr.;', 'TEL;TYPE=HOME:555-0001', 'TEL;TYPE=CELL,PREF:555-0002'))
    expect(r.contacts[0]).toMatchObject({ name: 'Mina Rose Moonbeam', phone: '555-0002', notes: 'Other phones: 555-0001' })
  })

  it('unfolds long lines, decodes quoted-printable (vCard 2.1) and escapes', () => {
    const r = parseVcf(
      [
        'BEGIN:VCARD', 'VERSION:2.1', 'FN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Ren=C3=A9e =', 'Ghost',
        'NOTE:Line one', ' continues here\\; ok', 'TEL:tel:555-0123', 'END:VCARD',
      ].join('\r\n'),
    )
    expect(r.contacts[0]).toEqual({ name: 'Renée Ghost', phone: '555-0123', notes: 'Line onecontinues here; ok' })
  })

  it('skips empty cards, keeps cards with only a phone, and is case insensitive', () => {
    const r = parseVcf(['begin:vcard', 'version:3.0', 'end:vcard', 'BEGIN:VCARD', 'TEL:555-0111', 'END:VCARD'].join('\n'))
    expect(r.contacts).toEqual([{ name: '', phone: '555-0111' }])
    expect(parseVcf('not a vcard at all').contacts).toEqual([])
  })

  it('Validates: 500 row limit (keeps the first 500 and reports the total)', () => {
    const many = Array.from({ length: 530 }, (_, i) => card(`FN:Ghost ${i}`, `EMAIL:g${i}@example.com`)).join('\r\n')
    const r = parseVcf(many)
    expect(r.contacts).toHaveLength(FILE_ROWS_MAX)
    expect(r.total).toBe(530)
    expect(r.truncated).toBe(true)
  })
})

describe('fileKindOf', () => {
  it('accepts csv and vcf by extension, any case', () => {
    expect(fileKindOf('people.CSV')).toBe('csv')
    expect(fileKindOf('contacts.vcf')).toBe('vcf')
    expect(fileKindOf('photo.png')).toBeNull()
    expect(fileKindOf('noextension')).toBeNull()
  })
})
