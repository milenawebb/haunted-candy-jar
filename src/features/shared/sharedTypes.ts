/**
 * Pure types and helpers for shared jars on the device: member colors, the
 * initial shown in a Bubble, and the invite link. No DOM, no storage.
 */
import { MEMBER_COLOR_KEYS, type MemberColor } from '../../utils/memberSchema'
export { MEMBER_COLOR_KEYS }
export type { MemberColor, MemberRef } from '../../utils/memberSchema'

export interface ColorLook {
  /** Shown in the color picker and read aloud. */
  label: string
  /** Bubble fill. */
  fill: string
  /** Initial color, chosen for contrast on the fill. */
  ink: string
}

const DARK_INK = '#1a0a2e'
const LIGHT_INK = '#ffffff'

/** The 8 member colors, each with a name (so color is never the only cue). */
export const MEMBER_COLORS: Readonly<Record<MemberColor, ColorLook>> = {
  pumpkin: { label: 'Pumpkin', fill: '#ff9a3c', ink: DARK_INK },
  grape: { label: 'Grape', fill: '#7a49c9', ink: LIGHT_INK },
  slime: { label: 'Slime', fill: '#7ed957', ink: DARK_INK },
  moon: { label: 'Moon', fill: '#9cc2ff', ink: DARK_INK },
  berry: { label: 'Berry', fill: '#c2297a', ink: LIGHT_INK },
  mist: { label: 'Mist', fill: '#3cc7bd', ink: DARK_INK },
  candle: { label: 'Candle', fill: '#ffd84a', ink: DARK_INK },
  ember: { label: 'Ember', fill: '#d6402a', ink: LIGHT_INK },
}

/** WCAG contrast ratio between two #rrggbb colors. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
    const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(bl)
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

/** The first letter of a name, in capitals (a whole character, so an emoji or accent is not cut). */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0]
  return first ? first.toLocaleUpperCase() : '?'
}

/** Pairs the person's name with their color name, for labels. "Mia (Grape)". */
export const describeMember = (m: { name: string; color: MemberColor }) => `${m.name} (${MEMBER_COLORS[m.color].label})`

/* ---------------------------------------------------------- invite link */

/** `https://site/#join=<roomId>.<token>`. The part after the # is never sent to a server by the page request. */
export function inviteLink(origin: string, roomId: string, token: string): string {
  return `${origin}/#join=${roomId}.${token}`
}

const JOIN = /^#join=([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/

/** Reads a location hash as an invite, or null. */
export function parseInviteHash(hash: string): { roomId: string; token: string } | null {
  const m = JOIN.exec(hash)
  return m ? { roomId: m[1]!, token: m[2]! } : null
}

/** Reads a full invite link (as pasted), or null. */
export function parseInviteLink(link: string): { roomId: string; token: string } | null {
  const at = link.indexOf('#')
  return at < 0 ? null : parseInviteHash(link.slice(at).trim())
}
