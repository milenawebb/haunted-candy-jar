import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import fc from 'fast-check'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { canUseAi, fitSize, importContacts } from '../../src/features/ai/aiClient'
import { IMPORT_FALLBACK, IMPORT_IMAGE_NEEDS_AI } from '../../src/features/ai/importText'
import { guessContacts } from '../../src/features/ai/localImport'
import { LAST_CONTACT_NOTE, toDateValue } from '../../src/features/people/lastContacted'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { DATA_KEY } from '../../src/utils/persistence'
import { startEmpty } from './emptyJar'

/** AI client and the import preview. Validates: Requirements 8.1, 8.4, 8.5, 8.6, 8.11, 9.6 */

const DAY = 86_400_000
const fetchMock = vi.fn<typeof fetch>()
const reply = (status: number, body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

function storedPersons(): PersonCandy[] {
  const data = JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{"candies":[]}') as { candies: Array<{ kind: string }> }
  return data.candies.filter((c) => c.kind === 'person') as unknown as PersonCandy[]
}
const dialog = () => within(screen.getByRole('dialog', { name: 'Import people' }))

async function openImport() {
  fireEvent.click(screen.getByRole('button', { name: 'Add a candy' }))
  fireEvent.click(screen.getByRole('radio', { name: 'Person' }))
  fireEvent.click(screen.getByRole('button', { name: 'Import a list instead' }))
}
async function paste(text: string) {
  fireEvent.change(dialog().getByLabelText('Paste your contacts'), { target: { value: text } })
  await act(async () => {
    fireEvent.click(dialog().getByRole('button', { name: 'Find people' }))
  })
}

describe('aiClient', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('maps answers to ok, limit, error and aborted, and validates the body', async () => {
    const s = new AbortController().signal
    fetchMock.mockReturnValueOnce(reply(200, { contacts: [{ name: 'Mina' }], dropped: 0 }))
    expect(await importContacts({ text: 'Mina' }, s)).toEqual({ ok: true, data: { contacts: [{ name: 'Mina' }], dropped: 0 } })
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/import')
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'POST', credentials: 'same-origin' })
    fetchMock.mockReturnValueOnce(reply(429, { error: 'limit', message: 'x' }))
    expect(await importContacts({ text: 'x' }, s)).toEqual({ ok: false, reason: 'limit' })
    fetchMock.mockReturnValueOnce(reply(503, {}))
    expect(await importContacts({ text: 'x' }, s)).toEqual({ ok: false, reason: 'error' })
    fetchMock.mockReturnValueOnce(reply(200, { contacts: 'nope' }))
    expect(await importContacts({ text: 'x' }, s)).toEqual({ ok: false, reason: 'error' })
    fetchMock.mockRejectedValueOnce(new TypeError('network'))
    expect(await importContacts({ text: 'x' }, s)).toEqual({ ok: false, reason: 'error' })
    const c = new AbortController()
    c.abort()
    expect(await importContacts({ text: 'x' }, c.signal)).toEqual({ ok: false, reason: 'aborted' })
  })

  it('samples never use AI; images fit in 1600 px without upscaling', () => {
    expect(canUseAi({ isSample: true })).toBe(false)
    expect(canUseAi({ isSample: false })).toBe(true)
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 9000 }), fc.integer({ min: 1, max: 9000 }), (w, h) => {
        const s = fitSize(w, h)
        expect(Math.max(s.width, s.height)).toBeLessThanOrEqual(Math.max(1600, 1))
        expect(s.width).toBeLessThanOrEqual(w)
        expect(s.height).toBeLessThanOrEqual(h)
      }),
      { numRuns: 200 },
    )
  })
})

describe('guessContacts (the local fallback)', () => {
  it('one person per line, with email and phone picked out', () => {
    expect(
      guessContacts('Mina Moonbeam, mina@example.com, 555-0142\nBoris Batley <boris@example.com>\n\n+1 (555) 019-9 Wanda Witch\n12345'),
    ).toEqual([
      { name: 'Mina Moonbeam', phone: '555-0142', email: 'mina@example.com' },
      { name: 'Boris Batley', email: 'boris@example.com' },
      { name: 'Wanda Witch', phone: '+1 (555) 019-9' },
    ])
  })
  it('skips chatter lines that have no email or phone', () => {
    expect(guessContacts('Zoë Crème\nlunch on friday?\nsee you at 8\nthis is a much longer sentence than a name')).toEqual([{ name: 'Zoë Crème' }])
  })
  it('never more than the cap', () => {
    // Letters only: a line with digits and no email or phone is skipped as chatter.
    const names = Array.from({ length: 80 }, (_, i) => `Ghost ${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`)
    expect(guessContacts(names.join('\n'))).toHaveLength(50)
  })
})

describe('IMPORT_PEOPLE', () => {
  it('adds valid people into one jar with their last contact, and skips bad rows', () => {
    const now = Date.now()
    const s = appReducer(initialAppState, {
      type: 'IMPORT_PEOPLE',
      jarId: 'jar-leads',
      now,
      people: [
        { id: 'a', input: { name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 14, unit: 'day' }, importantDates: [] }, lastContact: { at: now - 5 * DAY, entryId: 'h' } },
        { id: 'b', input: { name: '', phone: '', email: '', tags: [], notes: '', rhythm: { n: 14, unit: 'day' }, importantDates: [] } },
      ],
    })
    expect(s.extra.persons.map((p) => [p.name, p.jarId, p.lastContactAt])).toEqual([['Mina', 'jar-leads', now - 5 * DAY]])
    expect(s.extra.persons[0]!.history[0]).toMatchObject({ type: 'other', note: LAST_CONTACT_NOTE })
    expect(appReducer(initialAppState, { type: 'IMPORT_PEOPLE', jarId: 'nope', now, people: [] })).toBe(initialAppState)
  })
})

describe('ImportPreview', () => {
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

  it('Validates: Requirements 8.1, 8.5 (nothing is sent before Find people, nothing saved before Add)', async () => {
    const yesterday = toDateValue(Date.now() - DAY)
    fetchMock.mockReturnValueOnce(
      reply(200, { contacts: [{ name: 'Mina Moonbeam', email: 'mina@example.com', lastContacted: yesterday }, { name: 'Boris Batley' }], dropped: 1 }),
    )
    render(<App />)
    await openImport()
    expect(fetchMock).not.toHaveBeenCalled()
    await paste('Mina Moonbeam mina@example.com\nBoris Batley\n???')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(dialog().getAllByTestId('import-row')).toHaveLength(2))
    expect(dialog().getByText('1 row did not look like people and was left out.')).toBeInTheDocument()
    // Every field that gets saved is visible and editable, notes included.
    expect(within(dialog().getAllByTestId('import-row')[0]!).getByLabelText('Notes')).toHaveValue('')
    expect(storedPersons()).toHaveLength(0)
    fireEvent.click(dialog().getByRole('button', { name: 'Add 2 people' }))
    const saved = storedPersons()
    expect(saved.map((p) => p.name)).toEqual(['Mina Moonbeam', 'Boris Batley'])
    expect(toDateValue(saved[0]!.lastContactAt!)).toBe(yesterday)
    expect(saved[0]!.history[0]).toMatchObject({ type: 'other', note: LAST_CONTACT_NOTE })
    expect(saved[1]!.lastContactAt).toBeNull()
  })

  it('Validates: Requirement 8.6 (an invalid included row blocks Add; unticking it unblocks)', async () => {
    fetchMock.mockReturnValueOnce(reply(200, { contacts: [{ name: 'Mina' }, { name: 'Zoë' }], dropped: 0 }))
    render(<App />)
    await openImport()
    await paste('Mina\nZoë')
    await waitFor(() => expect(dialog().getAllByTestId('import-row')).toHaveLength(2))
    const second = within(dialog().getAllByTestId('import-row')[1]!)
    fireEvent.change(second.getByLabelText('Email'), { target: { value: 'not-an-email' } })
    expect(dialog().getByRole('button', { name: 'Add 2 people' })).toBeDisabled()
    expect(second.getByText('Try name@example.com.')).toBeInTheDocument()
    fireEvent.click(second.getByRole('checkbox', { name: 'Include Zoë' }))
    fireEvent.click(dialog().getByRole('button', { name: 'Add 1 person' }))
    expect(storedPersons().map((p) => p.name)).toEqual(['Mina'])
  })

  it('Validates: Requirement 8.4 (offline, limit or error: a local guess and one sentence)', async () => {
    for (const [status, reason] of [[429, 'limit'], [500, 'error']] as const) {
      startEmpty()
      window.localStorage.setItem('hcj_seen_intro', 'true')
      fetchMock.mockReturnValueOnce(reply(status, {}))
      const { unmount } = render(<App />)
      await openImport()
      await paste('Mina Moonbeam, mina@example.com\nBoris Batley 555-0199')
      await waitFor(() => expect(dialog().getByText(IMPORT_FALLBACK[reason])).toBeInTheDocument())
      expect(dialog().getAllByTestId('import-row')).toHaveLength(2)
      unmount()
    }
  })

  it('Validates: Requirement 8.11 (loading state with Cancel)', async () => {
    let release: (r: Response) => void = () => {}
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((resolve, reject) => {
          release = resolve
          init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
        }),
    )
    render(<App />)
    await openImport()
    await paste('Mina')
    expect(dialog().getByText('Summoning your people...')).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(dialog().getByRole('button', { name: 'Cancel' }))
    })
    expect(dialog().queryByText('Summoning your people...')).toBeNull()
    expect(dialog().getByRole('button', { name: 'Find people' })).toBeInTheDocument()
    release(new Response('{}'))
  })

  it('a screenshot without the AI says to paste text', async () => {
    vi.stubGlobal('createImageBitmap', async () => ({ width: 10, height: 10, close: () => {} }))
    HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => {} })) as never
    HTMLCanvasElement.prototype.toDataURL = () => 'data:image/jpeg;base64,AAAA'
    fetchMock.mockReturnValueOnce(reply(503, {}))
    render(<App />)
    await openImport()
    fireEvent.click(dialog().getByRole('radio', { name: 'Screenshot' }))
    const file = new File([new Uint8Array([1, 2, 3])], 'list.png', { type: 'image/png' })
    fireEvent.change(dialog().getByLabelText('Choose a screenshot'), { target: { files: [file] } })
    await act(async () => {
      fireEvent.click(dialog().getByRole('button', { name: 'Find people' }))
    })
    await waitFor(() => expect(dialog().getByText(IMPORT_IMAGE_NEEDS_AI)).toBeInTheDocument())
    const sent = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)) as { mime: string; imageBase64: string }
    expect(sent).toEqual({ mime: 'image/jpeg', imageBase64: 'AAAA' })
  })
})
