/** Copy for the people import. */
import type { AiFailure } from './aiClient'

/** One sentence each when the AI helper was not used (Req 8.4). */
export const IMPORT_FALLBACK: Readonly<Record<Exclude<AiFailure, 'aborted'>, string>> = {
  offline: 'You are offline, so here is a simple line-by-line guess.',
  limit: 'The ghosts are resting for today, so here is a simple line-by-line guess.',
  error: 'The AI helper could not answer, so here is a simple line-by-line guess.',
}
export const IMPORT_IMAGE_NEEDS_AI = 'Screenshots need the AI helper. Paste the text instead.'
export const IMPORT_NOTHING_FOUND = 'No people found in there. Try one person per line.'
