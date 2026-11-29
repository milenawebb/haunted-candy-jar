/** CSS px per SVG user unit for an element, or 1 when it cannot be measured (jsdom). Reads the DOM. */
export function measureScale(el: SVGGraphicsElement | null): number {
  const m = el && typeof el.getScreenCTM === 'function' ? el.getScreenCTM() : null
  if (!m) return 1
  const s = Math.hypot(m.a, m.b)
  return Number.isFinite(s) && s > 0 ? s : 1
}
