import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  manualTemplateNotice,
  TEMPLATE_NOTICE,
  checkInEmail,
  checkInText,
  daysSince,
  groupMessage,
} from '../src/features/ai/templates'

/** Template fallbacks. Validates: Requirements 8.4, 13.2 */
const EM_DASH = /[\u2014\u2013]/

describe('templates', () => {
  const nameArb = fc.oneof(fc.constantFrom('Mina', 'Zoë', '', '  Boris  '), fc.string({ maxLength: 20 }).filter((s) => !EM_DASH.test(s)))
  const daysArb = fc.option(fc.integer({ min: 0, max: 2000 }), { nil: null })

  it('Validates: Requirements 8.4, 13.2 (non-empty, name inserted, no em dash, deterministic)', () => {
    fc.assert(
      fc.property(nameArb, daysArb, fc.string({ maxLength: 60 }), (name, days, notes) => {
        const expectedName = name.trim() || 'friend'
        const text = checkInText(name, days, notes)
        const email = checkInEmail(name, days, notes)
        for (const t of [text, email.subject, email.body]) {
          expect(t.trim().length).toBeGreaterThan(0)
          expect(t).not.toMatch(EM_DASH)
        }
        expect(text).toContain(expectedName)
        expect(email.body).toContain(expectedName)
        expect(checkInText(name, days, notes)).toBe(text)
        expect(checkInEmail(name, days, notes)).toEqual(email)
      }),
      { numRuns: 200 },
    )
  })

  it('the opener follows the gap since the last contact', () => {
    expect(checkInText('Mina', null)).toContain('Just thinking of you')
    expect(checkInText('Mina', 3)).toContain('Just thinking of you')
    expect(checkInText('Mina', 20)).toContain('It has been a little while')
    expect(checkInText('Mina', 90)).toContain('It has been ages')
    expect(checkInEmail('Mina', 90).subject).toBe('Long time, Mina!')
  })

  it('group messages never name a person and use the context when given', () => {
    const plain = groupMessage('Friends')
    expect(plain.subject).toBe('Hello, Friends!')
    expect(plain.body).toContain('Friends crew')
    const party = groupMessage('#coven', 'Costume party at mine on Friday')
    expect(party.body).toContain('Costume party at mine on Friday')
    for (const t of [plain.subject, plain.body, party.subject, party.body]) expect(t).not.toMatch(EM_DASH)
  })

  it('every notice is one short sentence without em dashes', () => {
    for (const n of [...Object.values(TEMPLATE_NOTICE), manualTemplateNotice('Write a draft'), manualTemplateNotice('Write another')]) {
      expect(n).not.toMatch(EM_DASH)
      expect(n.split(/[.!?]\s/)).toHaveLength(1)
      expect(n.endsWith('.')).toBe(true)
    }
  })

  it('daysSince', () => {
    expect(daysSince(null, 0)).toBeNull()
    expect(daysSince(0, 3.5 * 86_400_000)).toBe(3)
    expect(daysSince(10, 0)).toBe(0)
  })
})
