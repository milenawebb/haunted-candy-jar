/**
 * Pure line-by-line contact guesser: the import fallback when the AI helper
 * is offline, over its daily limit, or fails (Req 8.4). One person per line;
 * an email and a phone are picked out by pattern and the rest is the name.
 * Commas, tabs, semicolons and "|" separate fields. Rows still go through the
 * same preview and validation as AI rows.
 */
import type { ImportedContact } from '../../../worker/schemas'

const EMAIL = /[^\s@,;|<>()]+@[^\s@,;|<>()]+\.[^\s@,;|<>()]+/
const PHONE = /\+?\d[\d\s().-]{5,}\d/

export function guessContacts(text: string, max = 50): ImportedContact[] {
  const out: ImportedContact[] = []
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim()
    if (!line) continue
    const email = EMAIL.exec(line)?.[0]
    if (email) line = line.replace(email, ' ')
    const phone = PHONE.exec(line)?.[0]?.trim()
    if (phone) line = line.replace(phone, ' ')
    const name = line
      .split(/[,\t;|]/)
      .map((s) => s.replace(/[<>()]/g, ' ').replace(/\s+/g, ' ').trim())
      .filter((s) => s.length > 0 && /\p{L}/u.test(s))[0]
    if (!name) continue
    // Without an email or phone, only a short name-like line counts (not "lunch on friday?").
    if (!email && !phone && (name.split(' ').length > 4 || /[?!:\d]/.test(name))) continue
    out.push({ name: name.slice(0, 80), ...(phone ? { phone } : {}), ...(email ? { email } : {}) })
    if (out.length >= max) break
  }
  return out
}
