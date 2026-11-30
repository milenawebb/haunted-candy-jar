import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { groupRequestFor } from '../../src/features/ai/draftRequest'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'
import { handleGroupDraft } from '../../worker/handlers'
import type { Env, KvLike } from '../../worker/models'
import { GroupDraftRequestSchema } from '../../worker/schemas'

/** Group email for a jar or a tag. Validates: Requirements 8.8, 8.9, 8.10 */
const DAY = 86_400_000
const NOW = Date.now()
const person = (i: number, over: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id: `p${i}`, monster: 'bat', createdAt: NOW - 400 * DAY, jarId: 'jar-friends', isSample: false,
  name: `Ghost${i} Spooky`, phone: '', email: `ghost${i}@example.com`, tags: ['coven'], notes: 'secret note',
  rhythm: { n: 30, unit: 'day' }, importantDates: [], lastContactAt: NOW - DAY, snoozedUntil: null, history: [], ...over,
})

describe('groupRequestFor', () => {
  it('sends the group name, context and tone; first names only when allowed, never notes or emails', () => {
    const people = [person(1), person(2, { isSample: true })]
    const without = groupRequestFor('#coven', 'Party Friday', 'playful', people, false)
    expect(GroupDraftRequestSchema.safeParse(without).success).toBe(true)
    expect(without.firstNames).toBeUndefined()
    // Sample people are fictional, so their first names may be sent like anyone else's.
    const withNames = groupRequestFor('#coven', 'Party Friday', 'playful', people, true)
    expect(withNames.firstNames).toEqual(['Ghost1', 'Ghost2'])
    const sent = JSON.stringify(withNames)
    for (const s of ['secret note', 'example.com', 'Spooky']) expect(sent).not.toContain(s)
  })
})

describe('POST /api/group-draft', () => {
  it('answers { subject, body } and never names one person in the prompt rules', async () => {
    const m = new Map<string, string>()
    const kv: KvLike = { get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) }
    let seen: Record<string, unknown> = {}
    const env: Env = { RATE: kv, RATE_SALT: 's', AI: { run: async (_m, input) => ((seen = input), { response: 'Subject: Party!\n\nHello coven, party Friday.' }) } }
    const r = await handleGroupDraft(
      new Request('https://jar.example/api/group-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ groupName: '#coven', context: 'Party', channel: 'email', tone: 'warm' }),
      }),
      env,
    )
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ subject: 'Party!', body: 'Hello coven, party Friday.' })
    expect((seen.messages as { content: string }[])[0]!.content).toContain('never name one person')
  })
})

describe('GroupDraftSheet from the Shelf', () => {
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
  const seed = (people: PersonCandy[]) =>
    window.localStorage.setItem(DATA_KEY, JSON.stringify({ version: 2, candies: people, jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }))
  const shelf = () => within(screen.getByRole('dialog', { name: 'The Shelf' }))

  it('Validates: Requirements 8.8, 8.10 (only with a jar or tag filter; everyone in BCC; nothing sent automatically)', async () => {
    seed([person(1), person(2), person(3, { email: '' })])
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ subject: 'Party!', body: 'Hello coven.' }), { status: 200 }))
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Shelf' }))
    expect(shelf().queryByRole('button', { name: 'Email this group' })).toBeNull()
    fireEvent.change(shelf().getByLabelText('Tag'), { target: { value: 'coven' } })
    fireEvent.click(shelf().getByRole('button', { name: 'Email this group' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Group email for #coven' }))
    expect(sheet.getByText(/2 people with an email/)).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(sheet.getByRole('button', { name: 'Write a draft' }))
    })
    await waitFor(() => expect(sheet.getByLabelText('Message')).toHaveValue('Hello coven.'))
    expect(sheet.getByRole('link', { name: 'Open email' })).toHaveAttribute(
      'href',
      'mailto:?bcc=ghost1%40example.com,ghost2%40example.com&subject=Party!&body=Hello%20coven.',
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('Validates: Requirement 8.9 (many recipients split into labelled batches, plus Copy addresses)', async () => {
    const many = Array.from({ length: 120 }, (_, i) => person(i, { email: `a-rather-long-ghost-address-${i}@haunted-example.com` }))
    seed(many)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Shelf' }))
    fireEvent.change(shelf().getByLabelText('Jar'), { target: { value: 'jar-friends' } })
    fireEvent.click(shelf().getByRole('button', { name: 'Email this group' }))
    const sheet = within(screen.getByRole('dialog', { name: 'Group email for Friends' }))
    const links = sheet.getAllByRole('link')
    expect(links.length).toBeGreaterThan(1)
    expect(links[0]).toHaveAccessibleName(`Open email, batch 1 of ${links.length}`)
    for (const l of links) expect(l.getAttribute('href')!.length).toBeLessThanOrEqual(1800)
    await act(async () => {
      fireEvent.click(sheet.getByRole('button', { name: 'Copy addresses' }))
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    const copied = String((writeText.mock.calls[0] as unknown[])[0]).split(', ')
    expect(copied.sort()).toEqual(many.map((p) => p.email).sort())
  })
})
