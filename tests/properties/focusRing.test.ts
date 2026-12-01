import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import fc from 'fast-check'
import { afterEach, describe, expect, it } from 'vitest'
import { INPUT_ATTR, NAVIGATION_KEYS, installInputModality } from '../../src/utils/inputModality'

const mode = () => document.documentElement.getAttribute(INPUT_ATTR)
const key = (k: string, init: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...init }))
const tap = () => document.dispatchEvent(new Event('pointerdown', { bubbles: true }))

describe('input modality (keyboard-only focus rings)', () => {
  let stop: (() => void) | null = null
  afterEach(() => {
    stop?.()
    stop = null
  })

  it('sets nothing on load, so focus moved by code paints no ring', () => {
    stop = installInputModality()
    expect(mode()).toBeNull()
  })

  it('Tab, arrows, Enter and Escape switch to keyboard; a click or tap switches back', () => {
    stop = installInputModality()
    key('Tab')
    expect(mode()).toBe('keyboard')
    tap()
    expect(mode()).toBe('pointer')
    key('ArrowDown')
    expect(mode()).toBe('keyboard')
  })

  it('typing letters or shortcuts keeps the current mode', () => {
    stop = installInputModality()
    tap()
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 1 }).filter((k) => !NAVIGATION_KEYS.has(k)), (k) => {
        key(k)
        return mode() === 'pointer'
      }),
      { numRuns: 100 },
    )
    key('Tab', { metaKey: true })
    expect(mode()).toBe('pointer')
  })

  it('stopping clears the attribute and the listeners', () => {
    stop = installInputModality()
    key('Tab')
    stop()
    stop = null
    expect(mode()).toBeNull()
    key('Tab')
    expect(mode()).toBeNull()
  })
})

function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return cssFiles(path)
    return path.endsWith('.css') ? [path] : []
  })
}

/** Every rule as [selector, body], comments stripped. */
function rules(css: string): [string, string][] {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  return Array.from(clean.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => [m[1]!.trim(), m[2]!])
}

describe('focus ring styles', () => {
  const files = cssFiles(join(__dirname, '../../src'))
  const all = files.flatMap((f) => rules(readFileSync(f, 'utf8')).map(([sel, body]) => ({ f, sel, body })))
  const focusRules = all.filter((r) => /:focus/.test(r.sel))

  it('every focus rule uses :focus-visible (or :where(:focus) to clear the default)', () => {
    for (const r of focusRules) {
      const bare = r.sel.replace(/:focus-visible/g, '').replace(':where(:focus)', '')
      expect(bare, `${r.f}: ${r.sel}`).not.toMatch(/:focus/)
    }
  })

  it('every drawn focus outline is the orange candle, 2px, and keyboard only', () => {
    const drawn = focusRules.filter((r) => /outline:/.test(r.body) && !/outline:\s*none/.test(r.body))
    expect(drawn.length).toBeGreaterThan(0)
    for (const r of drawn) {
      expect(r.body, `${r.f}: ${r.sel}`).toMatch(/outline:\s*2px solid var\(--color-candle\)/)
      expect(r.body, `${r.f}: ${r.sel}`).toMatch(/outline-offset:\s*2px/)
      expect(r.sel, `${r.f}: ${r.sel}`).toContain("html[data-input='keyboard']")
    }
  })

  it('no light-blue (moon) focus ring is left anywhere', () => {
    for (const r of focusRules) expect(r.body, `${r.f}: ${r.sel}`).not.toMatch(/--color-moon/)
  })

  it('text-style buttons and links have rounded corners, so the ring is never a square box', () => {
    const radius = (sel: string) =>
      all.some((r) => r.sel.split(',').map((s) => s.trim()).includes(sel) && /border-radius:\s*[1-9]/.test(r.body))
    for (const sel of ['.help-link', '.import-preview__link', ':where(a)']) expect(radius(sel), sel).toBe(true)
  })
})
