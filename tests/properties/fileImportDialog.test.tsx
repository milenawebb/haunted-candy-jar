import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'
import { startEmpty } from './emptyJar'

/** The File option in the Import dialog: CSV mapping step, vCard, limit, local only. */
const TEST_CAP = 15
vi.mock('../../src/features/ai/fileImport', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/features/ai/fileImport')>()
  // Same code, a smaller cap: 500 rendered rows would make this test slow for no extra coverage.
  return { ...real, readCsvTable: (text: string, max?: number) => real.readCsvTable(text, max ?? TEST_CAP) }
})

const fetchMock = vi.fn<typeof fetch>()
const dialog = () => within(screen.getByRole('dialog', { name: 'Import people' }))
const storedPersons = () =>
  (JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{"candies":[]}') as { candies: Array<{ kind: string }> }).candies.filter(
    (c) => c.kind === 'person',
  ) as unknown as PersonCandy[]

function fileOf(name: string, content: string): File {
  const f = new File([content], name)
  // jsdom's File has no text() in every version.
  Object.defineProperty(f, 'text', { value: () => Promise.resolve(content) })
  return f
}

async function openFileImport(name: string, content: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Person' }))
  fireEvent.click(screen.getByRole('button', { name: 'Import a list instead' }))
  fireEvent.click(dialog().getByRole('radio', { name: 'File' }))
  fireEvent.change(dialog().getByLabelText('Choose a file'), { target: { files: [fileOf(name, content)] } })
  await act(async () => {
    fireEvent.click(dialog().getByRole('button', { name: 'Read file' }))
  })
}

describe('Import dialog: File', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    startEmpty()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    window.matchMedia = ((q: string) => ({
      matches: false, media: q, onchange: null, addEventListener: () => {}, removeEventListener: () => {},
      addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    window.matchMedia = originalMatchMedia
  })

  it('offers File next to Paste text and Screenshot, and says nothing is uploaded', () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Person' }))
    fireEvent.click(screen.getByRole('button', { name: 'Import a list instead' }))
    expect(dialog().getAllByRole('radio').map((r) => r.getAttribute('aria-label'))).toEqual(['Paste text', 'Screenshot', 'File'])
    fireEvent.click(dialog().getByRole('radio', { name: 'File' }))
    expect(dialog().getByText(/read right here in your browser/)).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'See an example file' })).toBeInTheDocument()
    expect(dialog().getByLabelText('Choose a file')).toHaveAttribute('accept', expect.stringContaining('.vcf'))
  })

  it('uses a styled picker: the real input is kept, labelled, and the chosen name shows', async () => {
    render(<App />)
    await openFileImport('people.csv', 'Name\nMina')
    fireEvent.click(dialog().getByRole('button', { name: 'Back' }))
    const input = dialog().getByLabelText('Choose a file') as HTMLInputElement
    expect(input.type).toBe('file')
    expect(dialog().getByText('Choose a file').tagName).toBe('LABEL')
    expect(dialog().getByText('people.csv')).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('radio', { name: 'Screenshot' }))
    expect(dialog().getByLabelText('Choose a screenshot')).toBeInTheDocument()
    expect(dialog().getByText('No file chosen')).toBeInTheDocument()
  })

  it('CSV: auto maps the columns, lets you fix one, then shows the editable preview and saves', async () => {
    render(<App />)
    await openFileImport('people.csv', 'Full Name,Cell,Mail Address,Notes\r\n"Moonbeam, Mina",555-0142,mina@example.com,"Loves ""moon"" walks"\r\nBoris Batley,555-0199,boris@example.com,\r\n')
    const phone = dialog().getByLabelText('Phone') as HTMLSelectElement
    const email = dialog().getByLabelText('Email') as HTMLSelectElement
    expect(dialog().getByLabelText('Name')).toHaveDisplayValue('Full Name')
    expect(phone).toHaveDisplayValue('Cell')
    expect(email).toHaveDisplayValue('Mail Address')
    expect(dialog().getByLabelText('Notes')).toHaveDisplayValue('Notes')
    // Fix a column: put the notes into Tags too.
    fireEvent.change(dialog().getByLabelText('Tags'), { target: { value: '3' } })
    fireEvent.click(dialog().getByRole('button', { name: 'Continue' }))
    const rows = dialog().getAllByTestId('import-row')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByLabelText('Name')).toHaveValue('Moonbeam, Mina')
    expect(within(rows[0]!).getByLabelText('Notes')).toHaveValue('Loves "moon" walks')
    expect(storedPersons()).toHaveLength(0)
    // Back returns to the mapping step.
    fireEvent.click(dialog().getByRole('button', { name: 'Back' }))
    expect(dialog().getByLabelText('Phone')).toBeInTheDocument()
    fireEvent.click(dialog().getByRole('button', { name: 'Continue' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Add 2 people' }))
    expect(storedPersons().map((p) => [p.name, p.phone, p.email])).toEqual([
      ['Moonbeam, Mina', '555-0142', 'mina@example.com'],
      ['Boris Batley', '555-0199', 'boris@example.com'],
    ])
    // Local only: no network call at any point.
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('CSV: same validation as the Person form (a bad email blocks Add)', async () => {
    render(<App />)
    await openFileImport('people.csv', 'Name,Email\nMina,not-an-email\nBoris,boris@example.com')
    fireEvent.click(dialog().getByRole('button', { name: 'Continue' }))
    expect(dialog().getByText('Try name@example.com.')).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: 'Add 2 people' })).toBeDisabled()
  })

  it('CSV: Continue needs a name column', async () => {
    render(<App />)
    await openFileImport('people.csv', 'Nickname,Email\nMina,mina@example.com')
    expect(dialog().getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(dialog().getByRole('alert')).toHaveTextContent('Pick the column that has the name.')
    fireEvent.change(dialog().getByLabelText('Name'), { target: { value: '0' } })
    expect(dialog().getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  // The real cap (500) is tested on the parser in fileImport.test.ts. Here the cap is lowered to
  // TEST_CAP, so the dialog wiring (cut, note, Add count) is checked without rendering 500 rows.
  it('CSV: a file over the cap shows only the capped rows and says so', async () => {
    render(<App />)
    const lines = ['Name,Email', ...Array.from({ length: 20 }, (_, i) => `Ghost ${i},g${i}@example.com`)]
    await openFileImport('big.csv', lines.join('\n'))
    fireEvent.click(dialog().getByRole('button', { name: 'Continue' }))
    expect(dialog().getAllByTestId('import-row')).toHaveLength(TEST_CAP)
    expect(dialog().getByText(`That file has 20 rows. Only the first ${TEST_CAP} are shown, so import the rest in another round.`)).toBeInTheDocument()
    expect(dialog().getByRole('button', { name: `Add ${TEST_CAP} people` })).toBeEnabled()
  })

  it('vCard: goes straight to the preview with every contact', async () => {
    render(<App />)
    await openFileImport(
      'contacts.vcf',
      'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Mina Moonbeam\r\nTEL:555-0142\r\nEMAIL:mina@example.com\r\nNOTE:Puppy named Fang\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:3.0\r\nFN:Boris Batley\r\nEND:VCARD\r\n',
    )
    const rows = dialog().getAllByTestId('import-row')
    expect(rows).toHaveLength(2)
    expect(within(rows[0]!).getByLabelText('Notes')).toHaveValue('Puppy named Fang')
    fireEvent.click(dialog().getByRole('button', { name: 'Add 2 people' }))
    expect(storedPersons().map((p) => p.name)).toEqual(['Mina Moonbeam', 'Boris Batley'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('says so for the wrong kind of file, an empty file, and no file', async () => {
    render(<App />)
    await openFileImport('photo.png', 'x')
    expect(dialog().getByText('Pick a .csv or .vcf file.')).toBeInTheDocument()
    await act(async () => {
      fireEvent.change(dialog().getByLabelText('Choose a file'), { target: { files: [fileOf('empty.csv', '')] } })
      fireEvent.click(dialog().getByRole('button', { name: 'Read file' }))
    })
    expect(dialog().getByText(/No people found/)).toBeInTheDocument()
  })
})
