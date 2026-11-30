import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { ACTIVE_JAR_KEY, DATA_KEY } from '../../src/utils/persistence'

/** Mobile header (767px and narrower): one menu button and one jar dropdown. */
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

describe('mobile header', () => {
  const originalMatchMedia = window.matchMedia
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem('hcj_seen_intro', 'true')
    window.localStorage.setItem(
      DATA_KEY,
      JSON.stringify({ version: 2, candies: [], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
    )
    mockMedia(true)
  })
  afterEach(() => {
    window.matchMedia = originalMatchMedia
  })

  it('replaces the Shelf, Settings and help buttons with one menu button', () => {
    render(<App />)
    expect(screen.getByRole('button', { name: 'Menu' })).toBeInTheDocument()
    for (const name of ['Shelf', 'Settings', 'How it works']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    }
  })

  it('the menu lists Shelf, Settings, How it works and Manage jars, and closes on Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    const button = screen.getByRole('button', { name: 'Menu' })
    await user.click(button)
    const sheet = screen.getByRole('dialog', { name: 'Menu' })
    expect(within(sheet).getAllByRole('button').map((b) => b.textContent)).toEqual([
      'Shelf',
      'Settings',
      'How it works',
      'Manage jars',
    ])
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
    expect(button).toHaveFocus()
  })

  it('a menu choice opens its panel', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Menu' }))
    await user.click(screen.getByRole('button', { name: 'Manage jars' }))
    expect(screen.getByRole('dialog', { name: 'Manage jars' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Menu' })).not.toBeInTheDocument()
  })

  it('shows one dropdown pill (All jars first) instead of the jar tabs', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(screen.queryByRole('group', { name: 'Show jar' })).not.toBeInTheDocument()
    const pill = screen.getByRole('button', { name: /^Jar: All jars/ })
    expect(pill).toHaveTextContent('All jars')
    await user.click(pill)
    const list = screen.getByRole('dialog', { name: 'Show jar' })
    expect(within(list).getAllByRole('button').map((b) => b.textContent?.replace('✓', ''))).toEqual([
      'All jars',
      'Clients',
      'Leads',
      'Friends',
      'To-dos',
    ])
    await user.click(within(list).getByRole('button', { name: 'Friends' }))
    expect(screen.queryByRole('dialog', { name: 'Show jar' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Jar: Friends/ })).toHaveTextContent('Friends')
    expect(window.localStorage.getItem(ACTIVE_JAR_KEY)).toBe('jar-friends')
  })

  it('keeps the desktop buttons above 767px', () => {
    mockMedia(false)
    render(<App />)
    expect(screen.queryByRole('button', { name: 'Menu' })).not.toBeInTheDocument()
    for (const name of ['Shelf', 'Settings', 'How it works']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument()
    }
    fireEvent.click(screen.getByRole('button', { name: 'All jars' }))
    expect(screen.getByRole('button', { name: 'All jars' })).toHaveAttribute('aria-pressed', 'true')
  })
})
