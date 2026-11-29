import { migrateV1 } from '../../src/utils/migrate'
import { DATA_KEY } from '../../src/utils/persistence'

/**
 * Clears storage and saves an empty data document, so the app starts with an
 * empty jar. A truly empty storage is a first visit, which seeds the sample
 * jar (Req 9.1); tests about the jar itself start from this instead.
 */
export function startEmpty(): void {
  window.localStorage.clear()
  window.localStorage.setItem(DATA_KEY, JSON.stringify(migrateV1([])))
}
