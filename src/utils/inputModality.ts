/**
 * Tracks whether the last input was the keyboard, as `data-input="keyboard"`
 * on <html>. The focus ring (styles/focus.css) only shows while it is set.
 *
 * Why not :focus-visible alone: browsers also match it when code moves focus
 * before the user has touched anything (a dialog focusing its first button on
 * page load), which paints a ring nobody asked for.
 */

/** Keys that move or use focus. Typing letters into a field keeps the current mode. */
export const NAVIGATION_KEYS: ReadonlySet<string> = new Set([
  'Tab',
  'Enter',
  ' ',
  'Escape',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
])

export const INPUT_ATTR = 'data-input'

/** Starts tracking. Returns a function that stops it and clears the attribute. */
export function installInputModality(doc: Document = document): () => void {
  const root = doc.documentElement
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    if (NAVIGATION_KEYS.has(e.key)) root.setAttribute(INPUT_ATTR, 'keyboard')
  }
  const onPointer = () => root.setAttribute(INPUT_ATTR, 'pointer')
  // Capture phase, so the mode is set before any handler moves focus.
  doc.addEventListener('keydown', onKey, true)
  doc.addEventListener('pointerdown', onPointer, true)
  return () => {
    doc.removeEventListener('keydown', onKey, true)
    doc.removeEventListener('pointerdown', onPointer, true)
    root.removeAttribute(INPUT_ATTR)
  }
}
