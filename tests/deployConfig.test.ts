// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** Deploy config: CSP, Functions routes, SPA fallback, service worker never caches /api. Validates: Requirements 12.2, 12.7 */
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

describe('deploy config', () => {
  it('_headers sends the design CSP and the safety headers for every path, and no-store for /api', () => {
    const headers = read('public/_headers')
    expect(headers).toContain(
      "Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    )
    expect(headers).toContain('X-Content-Type-Options: nosniff')
    expect(headers).toContain('Referrer-Policy: no-referrer')
    expect(headers).toMatch(/\/api\/\*\n\s+Cache-Control: no-store/)
  })

  it('_routes.json runs Functions only for /api, and _redirects has no catch-all loop rule', () => {
    expect(JSON.parse(read('public/_routes.json'))).toEqual({ version: 1, include: ['/api/*'], exclude: [] })
    const rules = read('public/_redirects').split('\n').filter((l) => l.trim() !== '' && !l.trim().startsWith('#'))
    expect(rules).toEqual([])
  })

  it('the service worker never answers or caches /api', () => {
    const vite = read('vite.config.ts')
    expect(vite).toContain('navigateFallbackDenylist: [/^\\/api\\//]')
    expect(vite).toMatch(/url\.pathname\.startsWith\('\/api\/'\), handler: 'NetworkOnly'/)
  })

  it('npm run deploy builds, tests, deploys the rooms Worker, then Pages, in that order (Requirements 7.1, 7.7)', () => {
    const scripts = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts
    expect(scripts['deploy:rooms']).toBe('wrangler deploy --config worker/rooms/wrangler.toml')
    const steps = scripts.deploy!.split(' && ')
    expect(steps).toEqual([
      'npm run build',
      'npm run test:run',
      'npm run deploy:rooms',
      'wrangler pages deploy dist --project-name haunted-candy-jar --branch main',
    ])
  })

  it('the rooms Worker is SQLite-backed, has no public route, and the Pages binding points at it', () => {
    const rooms = read('worker/rooms/wrangler.toml')
    expect(rooms).toContain('name = "haunted-candy-jar-rooms"')
    expect(rooms).toContain('new_sqlite_classes = ["JarRoom"]')
    expect(rooms).toContain('workers_dev = false')
    expect(rooms).not.toMatch(/^\s*routes?\s*=/m)
    expect(rooms).not.toMatch(/secret\s*=|api[_-]?token|account_id\s*=/i)
    const pages = read('wrangler.toml')
    expect(pages).toMatch(/\[\[durable_objects\.bindings\]\]\s*\nname = "ROOMS"\s*\nclass_name = "JarRoom"\s*\nscript_name = "haunted-candy-jar-rooms"/)
  })

  it('the page title, meta description and manifest all carry the tagline', () => {
    const html = read('index.html')
    expect(html).toContain('<title>Haunted Candy Jar: a CRM that haunts you</title>')
    expect(html).toMatch(/<meta name="description" content="A CRM that haunts you\.[^"]*" \/>/)
    expect(read('vite.config.ts')).toMatch(/description: 'A CRM that haunts you\.[^']*'/)
    expect(read('src/App.tsx')).toContain("TAGLINE = 'A CRM that haunts you'")
  })

  it('wrangler.toml binds AI and the RATE KV and holds no secret', () => {
    const toml = read('wrangler.toml')
    expect(toml).toMatch(/\[ai\]\s*\nbinding = "AI"/)
    expect(toml).toMatch(/\[\[kv_namespaces\]\]\s*\nbinding = "RATE"/)
    expect(toml).toContain('AI_DAILY_LIMIT = "20"')
    expect(toml).not.toMatch(/RATE_SALT\s*=/)
    expect(toml).not.toMatch(/api[_-]?token|account_id\s*=|secret\s*=/i)
  })
})
