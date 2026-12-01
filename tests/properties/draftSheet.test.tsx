import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { defaultChannel, draftRequestFor, firstNameOf } from '../../src/features/ai/draftRequest'
import { DRAFT_COPY } from '../../src/features/ai/draftText'
import { TEMPLATE_NOTICE, checkInText, manualTemplateNotice } from '../../src/features/ai/templates'
import { helperSummary, SEES_NOTES_PREVIEW } from '../../src/features/ai/draftRequest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'
import { handleDraft, parseDraft } from '../../worker/handlers'
import type { Env, KvLike } from '../../worker/models'
import { DraftRequestSchema } from '../../worker/schemas'

/** Personal drafts. Validates: Requirements 8.4, 8.7, 8.10, 8.11, 12.2 */
const DAY = 86_400_000
const NOW = Date.now()

const mina = (over: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id: 'p-mina', monster: 'vampire', createdAt: NOW - 400 * DAY, jarId: 'jar-friends', isSample: false,
  name: 'Mina Moonbeam', phone: '555-0142', email: 'mina@example.com', tags: ['coven'],
  notes: 'Loves moonlit walks. New puppy named Fang.', rhythm: { n: 14, unit: 'day' }, importantDates: [],
  lastContactAt: NOW - 25 * DAY, snoozedUntil: null,
  history: Array.from({ length: 7 }, (_, i) => ({ id: `h${i}`, at: NOW - (60 - i * 5) * DAY, type: 'call' as const, note: `chat ${i}` })),
  ...over,
})

describe('draftRequestFor', () => {
  it('Validates: Requirements 8.7, 12.2 (only first name, notes and the 5 newest entries; no phone, email or tags)', () => {
    const req = draftRequestFor(mina(), 'text', 'warm')
    expect(DraftRequestSchema.safeParse(req).success).toBe(true)
    expect(req.firstName).toBe('Mina')
    expect(req.recent).toHaveLength(5)
    expect(req.recent[0]!.at).toBeGreaterThan(req.recent[4]!.at)
    const sent = JSON.stringify(req)
    for (const secret of ['555-0142', 'mina@example.com', 'coven', 'Moonbeam']) expect(sent).not.toContain(secret)
    expect(draftRequestFor(mina({ notes: 'x'.repeat(900) }), 'email', 'brief').notes).toHaveLength(500)
  })
  it('first name and default channel', () => {
    expect(firstNameOf('  Zoë  Crème ')).toBe('Zoë')
    expect(firstNameOf('')).toBe('friend')
    expect(defaultChannel({ phone: '555', email: 'a@b.co' })).toBe('text')
    expect(defaultChannel({ phone: '', email: 'a@b.co' })).toBe('email')
  })
})

describe('helperSummary', () => {
  it('lists only what is sent, cuts long notes, and is one line when there is nothing but a name', () => {
    expect(helperSummary({ firstName: 'Ozzy', notes: '', recent: [] })).toEqual([
      'Only the first name, Ozzy. Add notes to this person for a more personal draft.',
    ])
    expect(helperSummary({ firstName: 'Ozzy', notes: 'Night owl.', recent: [] })).toEqual(['First name: Ozzy', 'Notes: Night owl.'])
    const recent = [{ type: 'call' as const, at: 2 }, { type: 'call' as const, at: 1 }, { type: 'email' as const, at: 0 }]
    expect(helperSummary({ firstName: 'Ozzy', notes: '', recent })).toEqual(['First name: Ozzy', 'Recent contacts: call, email'])
    const long = 'x'.repeat(SEES_NOTES_PREVIEW + 50)
    const notesLine = helperSummary({ firstName: 'Ozzy', notes: long, recent: [] })[1]!
    expect(notesLine).toBe(`Notes: ${'x'.repeat(SEES_NOTES_PREVIEW)}...`)
    for (const line of helperSummary({ firstName: 'A', notes: 'b', recent })) expect(line).not.toContain('(none)')
  })
})

describe('parseDraft and POST /api/draft', () => {
  it('splits a Subject line, swaps dashes, and refuses an empty reply', () => {
    expect(parseDraft({ response: 'Subject: Hi there\n\nHey Mina \u2014 how is Fang?' }, true)).toEqual({ subject: 'Hi there', body: 'Hey Mina, how is Fang?' })
    expect(parseDraft({ response: 'Hey Mina!' }, true)).toEqual({ subject: 'Checking in', body: 'Hey Mina!' })
    expect(parseDraft('Subject: x\n\nHello', false)).toEqual({ body: 'Hello' })
    expect(parseDraft({ response: '   ' }, false)).toBeNull()
  })
  it('the handler sends only the request as data and answers { body }', async () => {
    const m = new Map<string, string>()
    const kv: KvLike = { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) }
    let seen: Record<string, unknown> = {}
    const env: Env = { RATE: kv, RATE_SALT: 's', AI: { run: async (_model, input) => ((seen = input), { response: 'Hey Mina, how is Fang doing?' }) } }
    const r = await handleDraft(
      new Request('https://jar.example/api/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draftRequestFor(mina(), 'text', 'playful')),
      }),
      env,
    )
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ body: 'Hey Mina, how is Fang doing?' })
    const msgs = seen.messages as { content: string }[]
    expect(msgs[1]!.content).toContain('First name: Mina')
    expect(msgs[0]!.content).toContain('No em dashes')
  })
})

describe('DraftSheet', () => {
  const fetchMock = vi.fn<typeof fetch>()
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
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
  const seed = (p: PersonCandy) =>
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: [p], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  const openFromDesk = () => {
    fireEvent.click(document.querySelector('[data-testid="candy-item"][data-task-id="p-mina"]')!)
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Draft' }))
  }
  const sheet = () => within(screen.getByRole('dialog', { name: 'Draft for Mina Moonbeam' }))

  it('Validates: Requirements 8.7, 8.10 (a draft only on tap; editable; Open text carries it)', async () => {
    seed(mina())
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ body: 'Hey Mina, how is Fang?' }), { status: 200 }))
    render(<App />)
    openFromDesk()
    expect(fetchMock).not.toHaveBeenCalled()
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Write a draft' }))
    })
    await waitFor(() => expect(sheet().getByLabelText('Message')).toHaveValue('Hey Mina, how is Fang?'))
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/draft')
    fireEvent.change(sheet().getByLabelText('Message'), { target: { value: 'Hey Mina! Walk soon?' } })
    expect(sheet().getByRole('link', { name: 'Open text' })).toHaveAttribute('href', `sms:5550142?&body=${encodeURIComponent('Hey Mina! Walk soon?')}`)
    fireEvent.click(sheet().getByRole('radio', { name: 'Email' }))
    expect(sheet().getByRole('link', { name: 'Open email' }).getAttribute('href')).toMatch(/^mailto:mina@example\.com\?/)
  })

  it('Validates: Requirement 8.11 (loading with Cancel), and an error keeps the sheet usable', async () => {
    seed(mina())
    fetchMock.mockImplementationOnce(
      (_u, init) => new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('a', 'AbortError')))),
    )
    render(<App />)
    openFromDesk()
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Write a draft' }))
    })
    expect(sheet().getByText(DRAFT_COPY.loading)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Cancel' }))
    })
    expect(sheet().getByRole('button', { name: 'Write a draft' })).toBeInTheDocument()
  })

  it('Validates: Requirement 9.6 (sample people can use the helper, and the limit still falls back to a template)', async () => {
    seed(mina({ isSample: true }))
    render(<App />)
    openFromDesk()
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ body: 'Hi Mina, thinking of you!' }), { status: 200 }))
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Write a draft' }))
    })
    await waitFor(() => expect(sheet().getByLabelText('Message')).toHaveValue('Hi Mina, thinking of you!'))
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }))
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Write another' }))
    })
    await waitFor(() => expect(sheet().getByText(TEMPLATE_NOTICE.limit)).toBeInTheDocument())
    expect(sheet().getByLabelText('Message')).toHaveValue(checkInText('Mina', 25, mina().notes))
  })

  it('Validates: Requirement 8.4 (limit, error or offline: a ready-made draft and one sentence)', async () => {
    seed(mina())
    render(<App />)
    openFromDesk()
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }))
    await act(async () => {
      fireEvent.click(sheet().getByRole('button', { name: 'Write a draft' }))
    })
    await waitFor(() => expect(sheet().getByText(TEMPLATE_NOTICE.limit)).toBeInTheDocument())
    expect(sheet().getByLabelText('Message')).toHaveValue(checkInText('Mina', 25, mina().notes))
    // Offline: no request at all, still a draft.
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true })
    try {
      fireEvent.click(sheet().getByRole('radio', { name: 'Email' }))
      await act(async () => {
        fireEvent.click(sheet().getByRole('button', { name: 'Write another' }))
      })
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(sheet().getByText(TEMPLATE_NOTICE.offline)).toBeInTheDocument()
      expect(sheet().getByLabelText('Subject')).toHaveValue('Long time, Mina!')
    } finally {
      Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
    }
  })

  it('samples can still use a ready-made draft, and the sheet says so', () => {
    seed(mina({ isSample: true }))
    render(<App />)
    openFromDesk()
    fireEvent.click(sheet().getByRole('button', { name: 'Use a ready-made draft' }))
    expect(sheet().getByLabelText('Message')).toHaveValue(checkInText('Mina', 25, mina().notes))
    // The notice names the button exactly as it now reads.
    const writeButton = sheet().getByRole('button', { name: /^Write / })
    expect(writeButton).toHaveTextContent('Write another')
    expect(sheet().getByText(manualTemplateNotice('Write another'))).toBeInTheDocument()
    expect(sheet().queryByText(/tap Write a draft/)).toBeNull()
    // Clearing the message turns the button back into "Write a draft", and the notice follows.
    fireEvent.change(sheet().getByLabelText('Message'), { target: { value: '' } })
    expect(sheet().getByRole('button', { name: 'Write a draft' })).toBeInTheDocument()
    expect(sheet().getByText(manualTemplateNotice('Write a draft'))).toBeInTheDocument()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('"What the helper sees" is always shown, with what is actually sent', () => {
    seed(mina())
    render(<App />)
    openFromDesk()
    const sees = within(sheet().getByRole('region', { name: 'What the helper sees' }))
    expect(sees.getByText('First name: Mina')).toBeInTheDocument()
    expect(sees.getByText(/^Notes: /)).toBeInTheDocument()
  })

  it('the contact sheet offers Draft a message', () => {
    seed(mina())
    render(<App />)
    fireEvent.click(document.querySelector('[data-testid="candy-item"][data-task-id="p-mina"]')!)
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Reached out' }))
    fireEvent.click(screen.getByRole('button', { name: 'Draft a message' }))
    expect(screen.getByRole('dialog', { name: 'Draft for Mina Moonbeam' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'How did you reach out?' })).toBeNull()
  })
})
