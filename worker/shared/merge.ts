/**
 * Pure merge rules for shared jars: the order of change stamps (Rev), the
 * clamp against clocks far in the future, and a stable fingerprint of a
 * candy payload. Used by the server and by the browser, so both settle the
 * same way (latest change wins per candy).
 */
import { REV_FUTURE_MS, type Rev } from './protocol'

/** True when `a` is a later change than `b`: larger time, ties to the larger member id. A total order. */
export function revNewer(a: Rev, b: Rev): boolean {
  if (a.at !== b.at) return a.at > b.at
  return a.by > b.by
}

/** True when the two stamps are the same change. */
export const revEqual = (a: Rev, b: Rev) => a.at === b.at && a.by === b.by

/** The newer of two stamps. */
export const revMax = (a: Rev, b: Rev): Rev => (revNewer(a, b) ? a : b)

/** Keeps a stamp from being more than REV_FUTURE_MS ahead of the clock (a wrong device clock cannot freeze a candy). */
export function clampRev(rev: Rev, now: number): Rev {
  const limit = now + REV_FUTURE_MS
  return rev.at > limit ? { at: limit, by: rev.by } : rev
}

/**
 * The next stamp for a change on this device: the clock, but always after the
 * previous stamp of that candy, so one candy's time never goes backwards.
 */
export function nextRev(previous: Rev | undefined, by: string, now: number): Rev {
  return { at: previous ? Math.max(now, previous.at + 1) : now, by }
}

/** JSON with sorted object keys and no undefined values, so equal data gives equal text. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : stableStringify(v))).join(',')}]`
  const obj = value as Record<string, unknown>
  const parts: string[] = []
  for (const key of Object.keys(obj).sort()) {
    if (obj[key] === undefined) continue
    parts.push(`${JSON.stringify(key)}:${stableStringify(obj[key])}`)
  }
  return `{${parts.join(',')}}`
}

/** A short fingerprint (two 32-bit FNV-1a hashes, 16 hex characters) used to spot changed payloads. */
export function fingerprint(value: unknown): string {
  const text = stableStringify(value)
  let a = 0x811c9dc5
  let b = 0x01000193 ^ 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193)
    b = Math.imul(b ^ c, 0x85ebca6b) ^ (b >>> 13)
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, '0')
  return hex(a) + hex(b)
}
