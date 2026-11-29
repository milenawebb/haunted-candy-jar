import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { axe } from 'vitest-axe'
import App from '../../src/App'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../../src/features/jars/jarTypes'
import type { PersonCandy } from '../../src/features/people/personTypes'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * Accessibility pass for the new UI (task 46). jsdom has no layout, so hit
 * areas and reduced-motion rules are checked from the CSS source, and names,
 * roles, focus traps and text cues from the rendered app.
 *
 * Validates: Requirements 13.3, 13.4, 13.5, 13.6, 13.7
 */
const DAY = 86_400_000
const now = new Date()
const person = (id: string, name: string, daysAgo: number, extra: Partial<PersonCandy> = {}): PersonCandy => ({
  kind: 'person', id, monster: 'bat', createdAt: Date.now() - 90 * DAY, jarId: 'jar-clients', isSample: false,
  name, phone: '555-0100', email: `${id}@example.com`, tags: [], notes: '', rhythm: { n: 10, unit: 'day' },
  importantDates: [], lastContactAt: Date.now() - daysAgo * DAY, snoozedUntil: null,
  history: [{ id: `${id}-h`, at: Date.now() - daysAgo * DAY, type: 'call' as const }],
  ...extra,
})
function seed() {
  window.localStorage.clear()
  window.localStorage.setItem('hcj_seen_intro', 'true')
  const birthday = person('bday', 'Birdie Boo', 1, {
    importantDates: [{ id: 'd1', kind: 'birthday', label: 'Birthday', month: now.getMonth() + 1, day: now.getDate() }],
  })
  window.localStorage.setItem(
    DATA_KEY,
    JSON.stringify({
      version: 2,
      candies: [person('p1', 'Wanda Witch', 13), person('p2', 'Ghoul Gus', 2), person('p3', 'Mina Moon', 30), birthday],
      jars: DEFAULT_JARS,
      settings: DEFAULT_SETTINGS,
      stats: { ...DEFAULT_STATS, streak: 2, bestStreak: 4, lastContactDay: null },
    }),
  )
}
const noise = { rules: { 'color-contrast': { enabled: false }, region: { enabled: false } } }
async function expectClean(node: Element) {
  const results = await axe(node as HTMLElement, noise)
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 80)).join(' | ')}`)).toEqual([])
}
/** Every button, link, input, select and textarea in `root` has an accessible name. */
function expectNamed(root: Element) {
  const controls = root.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="button"]')
  expect(controls.length).toBeGreaterThan(0)
  for (const el of controls) {
    const name =
      el.getAttribute('aria-label') ||
      el.getAttribute('aria-labelledby') ||
      (el.id && root.querySelector(`label[for="${el.id}"]`)?.textContent) ||
      el.closest('label')?.textContent ||
      el.textContent?.trim() ||
      el.getAttribute('title')
    expect(name, el.outerHTML.slice(0, 120)).toBeTruthy()
  }
}

describe('new UI, rendered', () => {
  beforeEach(seed)
  afterEach(cleanup)

  it('the main view: the stats line is plain text and the desk items are named', async () => {
    const { container } = render(<App />)
    const line = screen.getByTestId('stats-line')
    expect(line.textContent).toMatch(/\d+% fresh/)
    expect(line.textContent).toMatch(/Streak \d+ days?, best \d+/)
    // The live region is polite and reads in one piece.
    const live = line.querySelector('[aria-live]')
    expect(live).toHaveAttribute('aria-live', 'polite')
    expect(live).toHaveAttribute('role', 'status')
    expectNamed(container)
    await expectClean(container)
  })

  it('stage is in the candy name, not only its color', () => {
    render(<App />)
    const wanda = document.querySelector('[data-testid="candy-item"][data-task-id="p1"]')!
    expect(wanda.getAttribute('aria-label')).toMatch(/Wanda Witch/)
    expect(wanda.getAttribute('aria-label')).toMatch(/Fresh|Dull|Spooky|Haunted|Cursed/)
  })

  it('the birthday gift is a named button with a text label', () => {
    render(<App />)
    // The gift's name says what it is in words ("Birthday today"), apart from the Person's own candy.
    const gift = screen.getByRole('button', { name: 'Birdie Boo, Birthday today' })
    expect(gift).toBeInTheDocument()
  })

  it('the Person menu is a labelled group of named buttons', async () => {
    render(<App />)
    fireEvent.click(document.querySelector('[data-testid="candy-item"][data-task-id="p1"]')!)
    const menu = screen.getByTestId('context-menu')
    expectNamed(menu)
    await expectClean(menu)
  })

  it('the Reached out sheet is a modal dialog with named, grouped choices', async () => {
    render(<App />)
    fireEvent.click(document.querySelector('[data-testid="candy-item"][data-task-id="p1"]')!)
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Reached out' }))
    const dialog = screen.getByRole('dialog', { name: 'How did you reach out?' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(within(dialog).getAllByRole('radio').length).toBe(4)
    expectNamed(dialog)
    await expectClean(dialog)
  })

  it('the Shelf is a named dialog; filters carry aria-pressed', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Shelf' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expectNamed(dialog)
    for (const t of dialog.querySelectorAll('.shelf__toggle')) expect(t).toHaveAttribute('aria-pressed')
    await expectClean(dialog)
  })

  it('the jar switcher marks the shown jar with aria-pressed, and the manager is named', async () => {
    render(<App />)
    const group = screen.getByRole('group', { name: 'Show jar' })
    const pressed = within(group).getAllByRole('button').filter((b) => b.getAttribute('aria-pressed') === 'true')
    expect(pressed).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Manage jars' }))
    const dialog = screen.getByRole('dialog', { name: 'Manage jars' })
    expectNamed(dialog)
    await expectClean(dialog)
  })

  it('the Edit form shows the history timeline with named controls', async () => {
    render(<App />)
    fireEvent.click(document.querySelector('[data-testid="candy-item"][data-task-id="p1"]')!)
    fireEvent.click(within(screen.getByTestId('context-menu')).getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog')
    expectNamed(dialog)
    await expectClean(dialog)
  })

  it('Settings, including Delete all my data, is named and its confirm is in the same trap', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete all my data' }))
    expect(within(dialog).getByRole('group', { name: 'Confirm delete' })).toBeInTheDocument()
    expectNamed(dialog)
    await expectClean(dialog)
  })

  it('the import preview dialog is named', async () => {
    render(<App />)
    fireEvent.click(screen.getByRole('button', { name: 'Manage jars' }))
    fireEvent.click(screen.getByRole('button', { name: /import/i }))
    const dialog = screen.getByRole('dialog')
    expectNamed(dialog)
    await expectClean(dialog)
  })
})

/** CSS source checks (jsdom does no layout). */
function cssFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) cssFiles(p, out)
    else if (p.endsWith('.css')) out.push(p)
  }
  return out
}
const NEW_CSS = [
  'people/ContactSheet.css', 'people/HistoryTimeline.css', 'jars/JarSwitcher.css', 'jars/JarManager.css',
  'shelf/Shelf.css', 'shelf/JarSearch.css', 'shelf/ShelfButton.css', 'ai/DraftSheet.css', 'ai/ImportPreview.css',
  'desk/LogItPrompt.css', 'desk/CelebrationCandy.css', 'desk/DeskMoreChip.css', 'stats/StatsLine.css',
  'people/StartOwnJar.css',
].map((f) => join('src/features', f))

describe('new UI, CSS source', () => {
  it('every new stylesheet exists', () => {
    const all = new Set(cssFiles('src'))
    for (const f of NEW_CSS) expect(all.has(f), f).toBe(true)
  })

  it('a stylesheet with a motion longer than 150 ms also has a prefers-reduced-motion rule (Req 13.5)', () => {
    const slow = /(animation|transition)[^;{}]*?\b(\d+(?:\.\d+)?)(ms|s)\b/g
    for (const f of NEW_CSS) {
      const css = readFileSync(f, 'utf8')
      let longMotion = false
      for (const m of css.matchAll(slow)) {
        const ms = m[3] === 's' ? Number(m[2]) * 1000 : Number(m[2])
        if (ms > 150) longMotion = true
      }
      if (longMotion) expect(css, f).toContain('prefers-reduced-motion')
    }
  })

  it('reduced-motion blocks never use a motion longer than 150 ms', () => {
    for (const f of NEW_CSS) {
      const css = readFileSync(f, 'utf8')
      const start = css.indexOf('@media (prefers-reduced-motion: reduce)')
      if (start < 0) continue
      const block = css.slice(start)
      for (const m of block.matchAll(/\b(\d+(?:\.\d+)?)(ms|s)\b/g)) {
        const ms = m[2] === 's' ? Number(m[1]) * 1000 : Number(m[1])
        expect(ms, `${f}: ${m[0]}`).toBeLessThanOrEqual(150)
      }
    }
  })

  it('interactive controls declare a 44 px minimum (Req 13.3)', () => {
    // Selectors that style a button or a tap target must set 44 px, directly or through add-task-form__btn.
    const targets: Array<[string, RegExp]> = [
      ['jars/JarSwitcher.css', /min-height:\s*44px/],
      ['desk/DeskMoreChip.css', /min-height:\s*44px/],
      ['desk/LogItPrompt.css', /min-height:\s*44px/],
      ['people/HistoryTimeline.css', /min-height:\s*44px/],
      ['ai/DraftSheet.css', /min-height:\s*44px/],
      ['ai/ImportPreview.css', /min-height:\s*44px/],
      ['shelf/JarSearch.css', /min-height:\s*44px/],
      ['people/StartOwnJar.css', /min-height:\s*44px/],
    ]
    for (const [f, re] of targets) expect(readFileSync(join('src/features', f), 'utf8'), f).toMatch(re)
    expect(readFileSync('src/styles/glass.css', 'utf8')).toMatch(/\.add-task-form__btn\s*\{[^}]*min-height:\s*44px/)
  })
})
