/** Pure helpers for the "Log it?" prompt. No DOM, no clock. */

export type LinkContactType = 'call' | 'text' | 'email';

/** Kept in memory only: which link was opened, for whom, and when (wall clock ms). */
export interface LinkOpenRecord {
  personId: string;
  type: LinkContactType;
  openedAt: number;
}

/** The prompt only shows when the user comes back within 30 minutes (Req 5.12). */
export const LOG_IT_WINDOW_MS = 30 * 60 * 1000;

export function isFreshRecord(record: LinkOpenRecord, now: number): boolean {
  const age = now - record.openedAt;
  return age >= 0 && age < LOG_IT_WINDOW_MS;
}

/** The question shown in the prompt, short and friendly. */
export function logItQuestion(type: LinkContactType, name: string): string {
  if (type === 'call') return `Back from your call with ${name}?`;
  if (type === 'text') return `Sent ${name} a text?`;
  return `Sent ${name} an email?`;
}
