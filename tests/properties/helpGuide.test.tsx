import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { INTRO_CARDS, SAMPLE_CARD_TEXT } from '../../src/features/help/IntroGuide'
import { PEOPLE_LINES } from '../../src/features/help/HowItWorks'
import { loadSeenIntro, saveSeenIntro } from '../../src/utils/persistence'
import { startEmpty } from './emptyJar'

const KEY = 'hcj_seen_intro'
const EM_DASH = String.fromCharCode(0x2014)
/** The card texts in order. A first visit (sample jar) adds the sample card at the end. */
const COPY = INTRO_CARDS.map((c) => c.text)
const FIRST_VISIT = [...COPY, SAMPLE_CARD_TEXT]

function mockMedia(mobile: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: mobile && query.includes('max-width: 767px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia
}

const intro = () => screen.queryByRole('dialog', { name: 'Welcome to the jar' })
const panel = () => screen.queryByRole('dialog', { name: 'How it works' })

describe('intro guide', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.removeItem(KEY)
    mockMedia(false)
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
    window.history.pushState({}, '', '/')
  })

  it('shows on first visit and not when the key is set', () => {
    const first = render(<App />)
    expect(intro()).toBeInTheDocument()
    expect(intro()).toHaveAttribute('aria-modal', 'true')
    first.unmount()
    saveSeenIntro()
    render(<App />)
    expect(intro()).not.toBeInTheDocument()
  })

  it('Validates: Requirement 9.5 (a first visit: every card, a step indicator, and the sample jar card last)', async () => {
    const user = userEvent.setup()
    render(<App />)
    const dialog = intro()!
    const n = FIRST_VISIT.length
    // Back is not rendered on the first card.
    expect(within(dialog).queryByRole('button', { name: 'Back' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Skip' })).toBeInTheDocument()
    for (let i = 0; i < n; i++) {
      expect(within(dialog).getByText(FIRST_VISIT[i]!)).toBeInTheDocument()
      expect(within(dialog).getByText(`${i + 1} of ${n}`)).toBeInTheDocument()
      if (i < n - 1) await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    }
    expect(within(dialog).queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Back' }))
    expect(within(dialog).getByText(FIRST_VISIT[n - 2]!)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    // Keep exploring closes and keeps the samples.
    await user.click(within(dialog).getByRole('button', { name: 'Keep exploring' }))
    expect(intro()).not.toBeInTheDocument()
    expect(loadSeenIntro()).toBe(true)
    expect(window.localStorage.getItem(KEY)).toBe('true')
    expect(screen.getByRole('button', { name: 'Start my own jar' })).toBeInTheDocument()
  })

  it('Validates: Requirements 9.4, 9.5 (Start my own jar from the intro clears the samples)', async () => {
    const user = userEvent.setup()
    render(<App />)
    const dialog = intro()!
    for (let i = 0; i < FIRST_VISIT.length - 1; i++) await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    await user.click(within(dialog).getByRole('button', { name: 'Start my own jar' }))
    expect(intro()).not.toBeInTheDocument()
    expect(screen.queryAllByTestId('candy-item')).toHaveLength(0)
    expect(screen.queryByRole('button', { name: 'Start my own jar' })).toBeNull()
  })

  it('without samples the intro has no sample card and ends with Got it', async () => {
    startEmpty()
    const user = userEvent.setup()
    render(<App />)
    const dialog = intro()!
    for (let i = 0; i < COPY.length; i++) {
      expect(within(dialog).getByText(`${i + 1} of ${COPY.length}`)).toBeInTheDocument()
      if (i < COPY.length - 1) await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    }
    expect(within(dialog).queryByText(SAMPLE_CARD_TEXT)).toBeNull()
    await user.click(within(dialog).getByRole('button', { name: 'Got it' }))
    expect(intro()).not.toBeInTheDocument()
  })

  it('appears once: a reload after closing it shows no intro', async () => {
    const user = userEvent.setup()
    const { unmount } = render(<App />)
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    unmount()
    render(<App />)
    expect(intro()).not.toBeInTheDocument()
  })

  it('Skip closes and sets the key', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Skip' }))
    expect(intro()).not.toBeInTheDocument()
    expect(window.localStorage.getItem(KEY)).toBe('true')
  })

  it('slide 1 has the client, friend and task copy', () => {
    render(<App />)
    expect(within(intro()!).getByText('Every client, friend and task is a candy in your jar.')).toBeInTheDocument()
  })

  for (const mobile of [false, true]) {
    it(`opens with focus on Next, so Enter moves forward (${mobile ? 'mobile sheet' : 'desktop modal'})`, async () => {
      mockMedia(mobile)
      const user = userEvent.setup()
      render(<App />)
      const dialog = intro()!
      expect(within(dialog).getByRole('button', { name: 'Next' })).toHaveFocus()
      await user.keyboard('{Enter}')
      expect(within(dialog).getByText(`2 of ${FIRST_VISIT.length}`)).toBeInTheDocument()
    })
  }

  it('Tab from Next still reaches Skip, and Enter on Skip closes', async () => {
    const user = userEvent.setup()
    render(<App />)
    const dialog = intro()!
    await user.tab()
    expect(within(dialog).getByRole('button', { name: 'Skip' })).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(intro()).not.toBeInTheDocument()
  })

  it('Escape closes and sets the key', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.keyboard('{Escape}')
    expect(intro()).not.toBeInTheDocument()
    expect(window.localStorage.getItem(KEY)).toBe('true')
  })

  it('has no em dash in its text on any card', async () => {
    const user = userEvent.setup()
    render(<App />)
    const dialog = intro()!
    for (let i = 0; i < FIRST_VISIT.length; i++) {
      expect(dialog.textContent).not.toContain(EM_DASH)
      if (i < FIRST_VISIT.length - 1) await user.click(within(dialog).getByRole('button', { name: 'Next' }))
    }
  })

  it('renders in the BottomSheet on mobile', () => {
    mockMedia(true)
    render(<App />)
    expect(within(screen.getByTestId('bottom-sheet')).getByText(COPY[0]!)).toBeInTheDocument()
  })

  it('is skipped in demo mode and does not write the key', () => {
    window.history.pushState({}, '', '/?demo=8')
    render(<App />)
    expect(intro()).not.toBeInTheDocument()
    expect(window.localStorage.getItem(KEY)).toBeNull()
  })
})

describe('How it works panel', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(KEY, 'true')
    mockMedia(false)
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('has a help button with an accessible name that opens the panel', async () => {
    const user = userEvent.setup()
    render(<App />)
    const button = screen.getByRole('button', { name: 'How it works' })
    expect(panel()).not.toBeInTheDocument()
    await user.click(button)
    expect(panel()).toHaveAttribute('aria-modal', 'true')
    expect(within(panel()!).getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
  })

  it('lists all five stages with a candy and a line, the escape line and the gestures', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'How it works' }))
    const dialog = panel()!
    const rows = within(dialog).getAllByTestId('help-stage')
    expect(rows).toHaveLength(5)
    const lines = [
      ['Fresh', 'Due in more than 2 days, or added under 3 days ago.'],
      ['Dull', 'Due within 2 days, or 3 to 7 days old.'],
      ['Spooky', 'Due within a day, or 7 to 14 days old.'],
      ['Haunted', 'Due within 2 hours or up to a day late, or 14 to 21 days old.'],
      ['Cursed', 'More than a day late, or 21 days old or more.'],
    ] as const
    lines.forEach(([stage, line], i) => {
      expect(rows[i]).toHaveTextContent(stage)
      expect(rows[i]).toHaveTextContent(line)
      expect(rows[i]!.querySelector(`svg[data-decay-stage="${stage}"]`)).not.toBeNull()
    })
    expect(
      within(dialog).getByText('Haunted and Cursed candies escape the jar and wait on your desk until you deal with them.'),
    ).toBeInTheDocument()
    expect(within(dialog).getByText(/Tap a candy for options/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Press and hold a candy to complete it/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Drag desk candies to move them/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Undo after completing or deleting/)).toBeInTheDocument()
    expect(dialog.textContent).not.toContain(EM_DASH)
  })

  it('Validates: Requirements 13.1, 13.2 (explains Persons, the Desk, Reached out, Jars and the Shelf, with no em dash)', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'How it works' }))
    const dialog = panel()!
    for (const line of PEOPLE_LINES) expect(within(dialog).getByText(line)).toBeInTheDocument()
    for (const word of ['People', 'Desk', 'Reached out', 'Jars', 'Shelf']) {
      expect(PEOPLE_LINES.join(' ')).toContain(word)
    }
    expect(PEOPLE_LINES.join(' ')).not.toContain(EM_DASH)
    const intro = COPY.join(' ')
    for (const word of ['person', 'desk', 'reached out', 'jars', 'Shelf']) expect(intro).toContain(word)
    expect(intro).not.toContain(EM_DASH)
  })
  it('"Show the intro again" closes the panel and reopens the intro', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'How it works' }))
    await user.click(screen.getByRole('button', { name: 'Show the intro again' }))
    expect(panel()).not.toBeInTheDocument()
    expect(intro()).toBeInTheDocument()
    expect(screen.getByText(COPY[0]!)).toBeInTheDocument()
  })

  it('Escape closes it and focus returns to the help button', async () => {
    const user = userEvent.setup()
    render(<App />)
    const button = screen.getByRole('button', { name: 'How it works' })
    await user.click(button)
    await act(async () => {})
    await user.keyboard('{Escape}')
    expect(panel()).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  it('renders in the BottomSheet on mobile', async () => {
    mockMedia(true)
    const user = userEvent.setup()
    render(<App />)
    // On mobile the help button lives in the menu.
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'How it works' }))
    expect(within(screen.getByTestId('bottom-sheet')).getByRole('heading', { name: 'How it works' })).toBeInTheDocument()
  })
})
