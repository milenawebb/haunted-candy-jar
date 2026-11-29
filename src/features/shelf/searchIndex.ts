/**
 * Pure search over candies (Req 7.2). Case and accents are folded, so "zoe"
 * finds "Zoë". No DOM, no clock.
 */
import type { Candy } from '../candy/candyTypes';

/** Lower case with accents (combining marks) removed. */
export function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** The name of a Person or the title of a Task. */
export function displayName(c: Candy): string {
  return c.kind === 'person' ? c.name : c.title;
}

/**
 * Every searchable field, normalized, one per line: name or title, tags,
 * notes, email, phone, and the phone's digits alone (so "5550142" finds
 * "555-0142"). Query tokens never contain whitespace, so a token can never
 * match across two fields.
 */
export function searchText(c: Candy): string {
  if (c.kind === 'task') return normalize(c.title);
  const digits = c.phone.replace(/\D/g, '');
  return [c.name, ...c.tags, c.notes, c.email, c.phone, digits].map(normalize).join('\n');
}

/** The normalized words of a query. An empty or blank query has none. */
export function queryTokens(query: string): string[] {
  return normalize(query).split(/\s+/).filter((t) => t.length > 0);
}

/** True when every word of the query appears in the candy's fields (AND). An empty query matches all. */
export function matchesQuery(c: Candy, query: string): boolean {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return true;
  const text = searchText(c);
  return tokens.every((t) => text.includes(t));
}

/** The candies that match, in their original order. */
export function searchCandies<T extends Candy>(candies: readonly T[], query: string): T[] {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return candies.slice();
  return candies.filter((c) => {
    const text = searchText(c);
    return tokens.every((t) => text.includes(t));
  });
}
