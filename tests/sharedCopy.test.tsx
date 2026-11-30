import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { HowItWorks } from '../src/features/help/HowItWorks'
import { INTRO_CARDS } from '../src/features/help/IntroGuide'
import { SettingsPanel } from '../src/features/settings/SettingsPanel'
import { JoinDialog } from '../src/features/shared/JoinDialog'
import { SharedJarPanel } from '../src/features/shared/SharedJarPanel'
import { INTRO_SHARE_TEXT, PRIVACY_BOTH, PRIVACY_PERSONAL, PRIVACY_SHARED, SHARING_LINES } from '../src/features/shared/sharedCopy'
import { SharedSyncProvider } from '../src/features/shared/SharedSyncProvider'
import { TaskStoreProvider } from '../src/features/tasks/taskStore'
import { DEFAULT_JARS, DEFAULT_SETTINGS, DEFAULT_STATS } from '../src/features/jars/jarTypes'
import { DATA_KEY } from '../src/utils/persistence'

/** Shared jars: copy, docs and the no em dash rule. Validates: Requirements 8.1, 7.7 */
// Vitest runs from the repo root (the jsdom environment has no file URL for this module).
const root = (p: string) => join(process.cwd(), p)
const read = (p: string) => readFileSync(root(p), 'utf8')

const wrap = (ui: React.ReactNode) =>
  render(
    <TaskStoreProvider>
      <SharedSyncProvider>{ui}</SharedSyncProvider>
    </TaskStoreProvider>,
  )

describe('privacy copy', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.localStorage.setItem(
      DATA_KEY,
      JSON.stringify({ version: 2, candies: [], jars: DEFAULT_JARS, settings: DEFAULT_SETTINGS, stats: DEFAULT_STATS }),
    )
  })

  it('says the two things plainly', () => {
    expect(PRIVACY_PERSONAL).toBe('Personal jars stay on your device.')
    expect(PRIVACY_SHARED).toBe('Shared jars are stored on Cloudflare so members can see them.')
    expect(PRIVACY_BOTH).toBe(`${PRIVACY_PERSONAL} ${PRIVACY_SHARED}`)
  })

  it('the intro has a card that says both', () => {
    const card = INTRO_CARDS.find((c) => c.text === INTRO_SHARE_TEXT)
    expect(card).toBeDefined()
    expect(INTRO_SHARE_TEXT).toContain('Personal jars stay on your device')
    expect(INTRO_SHARE_TEXT).toMatch(/stored on Cloudflare so members can see it/)
  })

  it('How it works has the sharing lines and both privacy sentences', () => {
    wrap(<HowItWorks onClose={() => undefined} onShowIntro={() => undefined} />)
    const dialog = within(screen.getByRole('dialog', { name: 'How it works' }))
    const list = within(dialog.getByRole('list', { name: 'Sharing and privacy' }))
    expect(list.getAllByRole('listitem')).toHaveLength(SHARING_LINES.length)
    expect(dialog.getByText(PRIVACY_BOTH)).toBeInTheDocument()
  })

  it('Settings has a Privacy section with both sentences', () => {
    wrap(<SettingsPanel onClose={() => undefined} />)
    const section = within(screen.getByRole('region', { name: 'Privacy' }))
    expect(section.getByText(PRIVACY_PERSONAL)).toBeInTheDocument()
    expect(section.getByText(PRIVACY_SHARED)).toBeInTheDocument()
  })

  it('the share dialog and the join dialog say both before anything is sent', () => {
    const share = wrap(<SharedJarPanel jarId="jar-todos" onClose={() => undefined} />)
    expect(screen.getByRole('dialog').textContent).toContain(PRIVACY_BOTH)
    share.unmount()
    wrap(<JoinDialog invite={{ roomId: 'R'.repeat(22), token: 'T'.repeat(22) }} onClose={() => undefined} />)
    expect(screen.getByRole('dialog').textContent).toContain(PRIVACY_BOTH)
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }))
  })

  it('README and the steering files say it too', () => {
    const readme = read('README.md')
    expect(readme).toContain(PRIVACY_PERSONAL)
    expect(readme).toContain(PRIVACY_SHARED)
    expect(readme).toContain('npm run deploy:rooms')
    expect(readme).toContain('ROOMS')
    for (const file of ['.kiro/steering/product.md', '.kiro/steering/tech.md']) {
      const text = read(file)
      expect(text, file).toMatch(/stored on Cloudflare/)
      expect(text, file).toMatch(/Personal jars/)
    }
  })

  it('the deploy docs list the rooms Worker and the Pages binding (Requirement 7.7)', () => {
    const checklist = read('docs/deploy-checklist.md')
    expect(checklist).toContain('haunted-candy-jar-rooms')
    expect(checklist).toContain('ROOMS')
    const readme = read('README.md')
    expect(readme).toContain('haunted-candy-jar-rooms')
    expect(readme).toContain('npm run deploy')
    expect(readme).not.toMatch(/^npx wrangler pages deploy/m)
  })
})

/** Every text file we write: the rule applies to code, comments, UI copy, README and docs. */
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', '.git', 'coverage', '.wrangler'].includes(name)) continue
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|css|md|toml|json|html|mjs)$/.test(name) && name !== 'package-lock.json') out.push(full)
  }
  return out
}

describe('no em dashes', () => {
  it('none in the source, workers, tests, docs, steering, specs or README', () => {
    const dash = String.fromCharCode(0x2014)
    const files = ['src', 'worker', 'functions', 'tests', 'docs', 'scripts', 'public', '.kiro'].flatMap((d) => {
      try {
        return walk(root(d))
      } catch {
        return []
      }
    })
    files.push(root('README.md'), root('wrangler.toml'), root('index.html'))
    expect(files.length).toBeGreaterThan(50)
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes(dash))
    expect(offenders).toEqual([])
  })
})
