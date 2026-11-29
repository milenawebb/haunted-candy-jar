import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { addressesIn, cleanRecipients, mailtoBatch } from '../../src/features/ai/mailtoBatch'

/** Property 15: Mailto batching. Validates: Requirements 8.8, 8.9 */

const local = fc.stringMatching(/^[a-z0-9._+-]{1,30}$/)
const domain = fc.constantFrom('example.com', 'crypt.io', 'ghost-mail.example', 'very-long-subdomain.haunted.example')
const emailArb = fc.tuple(local, domain, fc.boolean()).map(([l, d, upper]) => {
  const e = `${l}@${d}`
  return upper ? e.toUpperCase() : e
})
const recipientsArb = fc.array(fc.oneof(emailArb, fc.constantFrom('  ', '', ' mina@example.com ', 'MINA@example.com')), { maxLength: 120 })

describe('Property 15: Mailto batching', () => {
  it('Validates: Requirements 8.8, 8.9 (each URL fits, each recipient appears exactly once)', () => {
    fc.assert(
      fc.property(
        recipientsArb,
        fc.string({ maxLength: 120 }),
        fc.string({ maxLength: 2500 }),
        fc.integer({ min: 120, max: 2400 }),
        (recipients, subject, body, maxLen) => {
          const res = mailtoBatch(recipients, subject, body, maxLen)
          const distinct = new Set(recipients.map((r) => r.trim().toLowerCase()).filter(Boolean))
          expect(new Set(res.recipients.map((r) => r.toLowerCase()))).toEqual(distinct)
          expect(res.recipients).toHaveLength(distinct.size)
          const seen: string[] = []
          for (const url of res.urls) {
            const addrs = addressesIn(url)
            expect(addrs.length).toBeGreaterThan(0)
            seen.push(...addrs.map((a) => a.toLowerCase()))
            // Over the limit only when one address alone cannot fit.
            if (url.length > maxLen) expect(addrs).toHaveLength(1)
            if (res.bodyOmitted) expect(url).not.toContain('body=')
          }
          expect(seen.sort()).toEqual([...distinct].sort())
          expect(new Set(seen).size).toBe(seen.length)
          if (distinct.size === 0) expect(res.urls).toEqual([])
        },
      ),
      { numRuns: 300 },
    )
  })

  it('one batch when it fits, with subject and body encoded and everyone in BCC', () => {
    const res = mailtoBatch(['mina@example.com', 'boris@example.com'], 'Boo & hello', 'Line 1\nLine 2')
    expect(res).toEqual({
      urls: ['mailto:?bcc=mina%40example.com,boris%40example.com&subject=Boo%20%26%20hello&body=Line%201%0ALine%202'],
      bodyOmitted: false,
      recipients: ['mina@example.com', 'boris@example.com'],
    })
  })

  it('splits into several batches, and drops the body when it leaves no room', () => {
    const many = Array.from({ length: 200 }, (_, i) => `ghost${i}@example.com`)
    const res = mailtoBatch(many, 'Hi', 'Short note', 1800)
    expect(res.urls.length).toBeGreaterThan(1)
    expect(res.bodyOmitted).toBe(false)
    const long = mailtoBatch(['a@b.co'], 'Hi', 'x'.repeat(3000), 1800)
    expect(long.bodyOmitted).toBe(true)
    expect(long.urls[0]).not.toContain('body=')
  })

  it('cleanRecipients trims and dedupes, first spelling wins', () => {
    expect(cleanRecipients([' Mina@Example.com', 'mina@example.com', '', 'boris@example.com '])).toEqual(['Mina@Example.com', 'boris@example.com'])
  })
})
