import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { ALL_KEYS, DATA_KEY } from '../../src/utils/persistence'

/** Delete all my data. Validates: Requirement 12.6 */
const person = {
  kind: 'person' as const, id: 'p1', monster: 'mummy' as const, createdAt: Date.now() - 1000, jarId: 'jar-friends',
  isSample: false, name: 'Mina', phone: '', email: '', tags: [], notes: '', rhythm: { n: 2, unit: 'week' as const },
  importantDates: [], lastContactAt: null, snoozedUntil: null, history: [],
}
function seed() {
  window.localStorage.clear()
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({ version: 2, candies: [person], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
  )
  window.localStorage.setItem('hcj_tasks', '[]')
  window.localStorage.setItem('hcj_sound', 'true')
  window.localStorage.setItem('hcj_seen_intro', 'true')
  window.localStorage.setItem('hcj_active_jar', 'jar-friends')
}
async function openSettings(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  return screen.getByRole('dialog', { name: 'Settings' })
}

describe('Delete all my data', () => {
  beforeEach(seed)
  it('asks first, and Keep my data changes nothing', async () => {
    const user = userEvent.setup()
    render(<App />)
    const dialog = await openSettings(user)
    await user.click(within(dialog).getByRole('button', { name: 'Delete all my data' }))
    const confirm = within(dialog).getByRole('group', { name: 'Confirm delete' })
    expect(within(confirm).getByRole('button', { name: 'Keep my data' })).toHaveFocus()
    await user.click(within(confirm).getByRole('button', { name: 'Keep my data' }))
    expect(within(dialog).queryByRole('group', { name: 'Confirm delete' })).toBeNull()
    expect(JSON.parse(window.localStorage.getItem(DATA_KEY)!).candies).toHaveLength(1)
    expect(window.localStorage.getItem('hcj_tasks')).toBe('[]')
  })
  it('on confirm removes the old keys, clears the badge, empties the app and says Poof', async () => {
    const clear = vi.fn().mockResolvedValue(undefined)
    ;(navigator as unknown as { clearAppBadge: unknown }).clearAppBadge = clear
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getAllByTestId('candy-item').length).toBeGreaterThan(0)
    const dialog = await openSettings(user)
    await user.click(within(dialog).getByRole('button', { name: 'Delete all my data' }))
    await user.click(within(dialog).getByRole('button', { name: 'Delete it all' }))
    expect(within(dialog).getByRole('status')).toHaveTextContent('Poof, all gone.')
    expect(clear).toHaveBeenCalled()
    expect(screen.queryAllByTestId('candy-item')).toHaveLength(0)
    expect(window.localStorage.getItem('hcj_tasks')).toBeNull()
    expect(window.localStorage.getItem('hcj_seen_intro')).toBeNull()
    expect(window.localStorage.getItem('hcj_active_jar')).not.toBe('jar-friends')
    // Only an empty document may be written back, never the old people.
    expect(window.localStorage.getItem(DATA_KEY) ?? '').not.toContain('Mina')
    delete (navigator as unknown as { clearAppBadge?: unknown }).clearAppBadge
  })
  it('lists every key the app owns', () => {
    expect([...ALL_KEYS].sort()).toEqual(
      ['hcj_active_jar', 'hcj_data', 'hcj_focus', 'hcj_me', 'hcj_seen_intro', 'hcj_shared', 'hcj_sound', 'hcj_tasks'],
    )
  })
  it('RESET_ALL returns an empty app and counts as a silent reset', () => {
    const full = { ...initialAppState, extra: { ...initialAppState.extra, persons: [person] }, hauntSpeed: 60 as const }
    const next = appReducer(full, { type: 'RESET_ALL' })
    expect(next.extra.persons).toHaveLength(0)
    expect(next.tasks).toHaveLength(0)
    expect(next.hauntSpeed).toBe(1)
    expect(next.importGeneration).toBe(full.importGeneration + 1)
  })
})
