/**
 * Pure BCC mailto batching for group messages (Req 8.8, 8.9). Long mailto
 * links break in some mail apps, so recipients are split into links of at most
 * `maxLen` characters. No DOM, no clock.
 */

export interface MailtoBatches {
  /** One mailto link per batch, everyone in BCC. */
  urls: string[]
  /** True when the subject and body leave no room for an address: links carry the subject only. */
  bodyOmitted: boolean
  /** The cleaned recipient list (trimmed, empty ones dropped, first spelling of each kept). */
  recipients: string[]
}

/** Trims, drops empties and removes case-insensitive duplicates (the first spelling wins). */
export function cleanRecipients(recipients: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of recipients) {
    const r = raw.trim()
    if (!r || seen.has(r.toLowerCase())) continue
    seen.add(r.toLowerCase())
    out.push(r)
  }
  return out
}

function buildUrl(addresses: readonly string[], subject: string, body: string | null): string {
  const params = [`bcc=${addresses.map(encodeURIComponent).join(',')}`]
  if (subject) params.push(`subject=${encodeURIComponent(subject)}`)
  if (body) params.push(`body=${encodeURIComponent(body)}`)
  return `mailto:?${params.join('&')}`
}

export function mailtoBatch(
  recipients: readonly string[],
  subject: string,
  body: string,
  maxLen = 1800,
): MailtoBatches {
  const list = cleanRecipients(recipients)
  const sub = subject.trim()
  const text = body.trim()
  // The body stays only if every address fits in a link next to it on its own.
  const bodyOmitted = text.length > 0 && list.some((a) => buildUrl([a], sub, text).length > maxLen)
  const keptBody = bodyOmitted || !text ? null : text
  const urls: string[] = []
  let current: string[] = []
  for (const address of list) {
    const next = [...current, address]
    if (current.length === 0 || buildUrl(next, sub, keptBody).length <= maxLen) {
      current = next
    } else {
      urls.push(buildUrl(current, sub, keptBody))
      current = [address]
    }
  }
  if (current.length > 0) urls.push(buildUrl(current, sub, keptBody))
  return { urls, bodyOmitted, recipients: list }
}

/** The addresses in one batch link, for the "Batch 1 of N" labels and tests. */
export function addressesIn(url: string): string[] {
  const m = /^mailto:\?bcc=([^&]*)/.exec(url)
  if (!m || !m[1]) return []
  return m[1].split(',').map(decodeURIComponent)
}
