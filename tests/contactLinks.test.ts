import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  hasDialablePhone,
  mailtoLink,
  sanitizePhone,
  smsLink,
  telLink,
} from '../src/features/desk/contactLinks'
import { menuItemsFor } from '../src/features/contextMenu/menuItems'
import type { PersonCandy } from '../src/features/people/personTypes'
import type { Task } from '../src/features/tasks/taskTypes'

const person = (phone: string, email: string): PersonCandy => ({
  kind: 'person',
  id: 'p',
  monster: 'bat',
  createdAt: 0,
  jarId: 'jar-friends',
  isSample: false,
  name: 'Mina',
  phone,
  email,
  tags: [],
  notes: '',
  rhythm: { n: 1, unit: 'week' },
  importantDates: [],
  lastContactAt: null,
  snoozedUntil: null,
  history: [],
})

describe('contactLinks', () => {
  it('Validates: Requirement 5.10 (phone keeps only digits, +, * and #)', () => {
    expect(sanitizePhone('+1 (555) 014-2 ext *9#')).toBe('+15550142*9#')
    fc.assert(
      fc.property(fc.string(), (s) => {
        expect(sanitizePhone(s)).toMatch(/^[0-9+*#]*$/)
        expect(sanitizePhone(sanitizePhone(s))).toBe(sanitizePhone(s))
      }),
      { numRuns: 200 },
    )
  })

  it('Validates: Requirement 5.10 (tel: and sms: are encoded and cannot carry extra URL parts)', () => {
    expect(telLink('555-0142')).toBe('tel:5550142')
    expect(smsLink('+1 555 0142')).toBe('sms:%2B15550142')
    expect(telLink('*21#')).toBe('tel:*21%23')
    // Injection attempts lose everything but the dialable characters.
    expect(telLink('555?body=hi&x=1')).toBe('tel:5551')
    fc.assert(
      fc.property(fc.string(), (s) => {
        const link = telLink(s)
        if (link === null) {
          expect(hasDialablePhone(s)).toBe(false)
          return
        }
        expect(link).toMatch(/^tel:[0-9+*%A-F]*$/)
        expect(link).not.toMatch(/[?#&\s]/)
      }),
      { numRuns: 200 },
    )
  })

  it('no link without a digit', () => {
    expect(telLink('')).toBeNull()
    expect(smsLink('call me')).toBeNull()
    expect(telLink('+#*')).toBeNull()
  })

  it('Validates: Requirement 5.10 (mailto: keeps the @, encodes the parts and the query)', () => {
    expect(mailtoLink('mina@example.com')).toBe('mailto:mina@example.com')
    expect(mailtoLink('  mina+jar@example.com ')).toBe('mailto:mina%2Bjar@example.com')
    expect(mailtoLink('mina@example.com', { subject: 'Hi & boo', body: 'Line 1\nLine 2' })).toBe(
      'mailto:mina@example.com?subject=Hi%20%26%20boo&body=Line%201%0ALine%202',
    )
    expect(mailtoLink('')).toBeNull()
    expect(mailtoLink('not an email')).toBeNull()
    // Two @ signs fail the email check, so no link at all.
    expect(mailtoLink('a@b.c?cc=evil@x.y')).toBeNull()
    // Query characters inside a valid address are encoded, never a real query.
    expect(mailtoLink('a?cc=x@b.co')).toBe('mailto:a%3Fcc%3Dx@b.co')
  })
})

describe('menuItemsFor', () => {
  const task: Task = {
    id: 't',
    title: 'Carve',
    dueDate: null,
    monster: 'pumpkin',
    isSample: false,
    createdAt: 0,
    completedAt: null,
  }

  it('a Task gets Complete, Focus, Edit, Delete, on the desk or not', () => {
    expect(menuItemsFor(task, false)).toEqual(['complete', 'focus', 'edit', 'delete'])
    expect(menuItemsFor(task, true)).toEqual(['complete', 'focus', 'edit', 'delete'])
  })

  it('Validates: Requirement 5.8 (a Person in the jar gets no desk actions)', () => {
    expect(menuItemsFor(person('555', 'a@b.co'), false)).toEqual([
      'reachedOut',
      'focus',
      'edit',
      'history',
      'delete',
    ])
  })

  it('Validates: Requirements 5.8, 5.9 (desk actions follow the phone and email)', () => {
    expect(menuItemsFor(person('555', 'a@b.co'), true)).toEqual([
      'reachedOut',
      'call',
      'text',
      'email',
      'draft',
      'notToday',
      'focus',
      'edit',
      'history',
      'delete',
    ])
    expect(menuItemsFor(person('', 'a@b.co'), true)).not.toContain('call')
    expect(menuItemsFor(person('', 'a@b.co'), true)).not.toContain('text')
    expect(menuItemsFor(person('555', ''), true)).not.toContain('email')
    expect(menuItemsFor(person('', ''), true)).toEqual(['reachedOut', 'draft', 'notToday', 'focus', 'edit', 'history', 'delete'])
    fc.assert(
      fc.property(fc.string(), fc.string(), (phone, email) => {
        const items = menuItemsFor(person(phone, email), true)
        expect(items.includes('call')).toBe(telLink(phone) !== null)
        expect(items.includes('text')).toBe(smsLink(phone) !== null)
        expect(items.includes('email')).toBe(mailtoLink(email) !== null)
        expect(items).toContain('notToday')
        expect(items).toContain('reachedOut')
      }),
      { numRuns: 200 },
    )
  })
})
