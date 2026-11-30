import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  MEMBER_COLORS,
  MEMBER_COLOR_KEYS,
  contrastRatio,
  describeMember,
  initialOf,
  inviteLink,
  parseInviteHash,
  parseInviteLink,
} from '../../src/features/shared/sharedTypes'
import { loadMe, loadShared, newEntry, saveMe, saveShared } from '../../src/features/shared/sharedStorage'
import { ME_KEY, SHARED_KEY, deleteAllStoredData } from '../../src/utils/persistence'

/** Shared jars on the device: colors, initials, the invite link, identity and credentials storage. Validates: Requirements 2.2, 2.6, 3.4, 6.6 */
const ROOM = 'R'.repeat(22)
const TOKEN = 'T'.repeat(22)

describe('member colors', () => {
  it('has 8 colors with different names and fills, and every initial reads clearly on its fill (4.5:1)', () => {
    expect(MEMBER_COLOR_KEYS).toHaveLength(8)
    const looks = MEMBER_COLOR_KEYS.map((k) => MEMBER_COLORS[k])
    expect(new Set(looks.map((l) => l.label)).size).toBe(8)
    expect(new Set(looks.map((l) => l.fill)).size).toBe(8)
    for (const l of looks) expect(contrastRatio(l.fill, l.ink)).toBeGreaterThanOrEqual(4.5)
  })

  it('names the person and the color together, so color is not the only cue', () => {
    expect(describeMember({ name: 'Mia', color: 'grape' })).toBe('Mia (Grape)')
  })
})

describe('initialOf', () => {
  it('is the first letter in capitals, whole characters only', () => {
    expect(initialOf('mia')).toBe('M')
    expect(initialOf('  leo ')).toBe('L')
    expect(initialOf('élodie')).toBe('É')
    expect(initialOf('👻 Ghost')).toBe('👻')
    expect(initialOf('')).toBe('?')
    expect(initialOf('   ')).toBe('?')
  })

  it('is one character for any name', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 1, maxLength: 20 }), (name) => {
        expect(Array.from(initialOf(name))).toHaveLength(1)
      }),
      { numRuns: 100 },
    )
  })
})

describe('invite link', () => {
  it('round trips, and keeps the secret part after the # so a page request never carries it', () => {
    const link = inviteLink('https://jar.example', ROOM, TOKEN)
    expect(link).toBe(`https://jar.example/#join=${ROOM}.${TOKEN}`)
    expect(link.split('#')[0]).not.toContain(TOKEN)
    expect(parseInviteLink(link)).toEqual({ roomId: ROOM, token: TOKEN })
    expect(parseInviteHash(`#join=${ROOM}.${TOKEN}`)).toEqual({ roomId: ROOM, token: TOKEN })
  })

  it('rejects anything that is not exactly an invite', () => {
    for (const bad of ['', '#', '#join=', `#join=${ROOM}`, `#join=${ROOM}.short`, `#join=${ROOM}.${TOKEN}x`, `#joined=${ROOM}.${TOKEN}`, `#join=${ROOM}.${TOKEN}&x=1`]) {
      expect(parseInviteHash(bad)).toBeNull()
    }
    expect(parseInviteLink('https://jar.example/no-hash')).toBeNull()
  })
})

describe('storage', () => {
  beforeEach(() => window.localStorage.clear())

  it('remembers the identity, and ignores a damaged one', () => {
    expect(loadMe()).toBeNull()
    saveMe({ name: 'Mia', color: 'grape' })
    expect(loadMe()).toEqual({ name: 'Mia', color: 'grape' })
    window.localStorage.setItem(ME_KEY, '{"name":"","color":"teal"}')
    expect(loadMe()).toBeNull()
    window.localStorage.setItem(ME_KEY, 'not json')
    expect(loadMe()).toBeNull()
  })

  it('saves and loads room entries by jar id, and drops entries that do not validate', () => {
    const entry = { ...newEntry({ roomId: ROOM, memberId: 'm1', memberKey: 'K'.repeat(22), ownerId: 'm1', members: [{ id: 'm1', name: 'Mia', color: 'grape' }], now: 5, linkToken: TOKEN }), seq: 7 }
    saveShared({ 'jar-1': entry })
    expect(loadShared()).toEqual({ 'jar-1': entry })
    window.localStorage.setItem(SHARED_KEY, JSON.stringify({ version: 1, jars: { good: entry, bad: { roomId: 5 } } }))
    expect(Object.keys(loadShared())).toEqual(['good'])
    window.localStorage.setItem(SHARED_KEY, JSON.stringify({ version: 2, jars: { good: entry } }))
    expect(loadShared()).toEqual({})
    window.localStorage.setItem(SHARED_KEY, 'nope')
    expect(loadShared()).toEqual({})
  })

  it('saving an empty map removes the key', () => {
    saveShared({ a: newEntry({ roomId: ROOM, memberId: 'm', memberKey: 'K'.repeat(22), ownerId: 'm', members: [], now: 1 }) })
    expect(window.localStorage.getItem(SHARED_KEY)).not.toBeNull()
    saveShared({})
    expect(window.localStorage.getItem(SHARED_KEY)).toBeNull()
  })

  it('Validates: Requirement 6.6 ("Delete all my data" clears the identity and the room credentials)', () => {
    saveMe({ name: 'Mia', color: 'grape' })
    saveShared({ a: newEntry({ roomId: ROOM, memberId: 'm', memberKey: 'K'.repeat(22), ownerId: 'm', members: [], now: 1 }) })
    expect(deleteAllStoredData()).toBe(true)
    expect(loadMe()).toBeNull()
    expect(loadShared()).toEqual({})
  })
})
