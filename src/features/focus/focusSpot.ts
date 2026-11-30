/**
 * Where a focused candy sits, in jar coordinates: front and center on the desk,
 * in front of the jar base, with the focus candle just to its right.
 */
export const FOCUS_SPOT = { x: 200, y: 690 } as const
/** The focused candy is drawn a bit bigger than a desk candy. */
export const FOCUS_SIZE_FACTOR = 1.35
/** Candle base (center bottom), next to the focused candy. */
export const FOCUS_CANDLE = { x: 292, y: 730 } as const
/** Full candle height and the stub that is left when it has burnt down (jar units). */
export const CANDLE_FULL_HEIGHT = 120
export const CANDLE_STUB_HEIGHT = 10
/** The candle height for how much is left (1 = new, 0 = burnt down). */
export function candleHeight(left: number): number {
  const l = Math.min(1, Math.max(0, Number.isFinite(left) ? left : 0))
  return CANDLE_STUB_HEIGHT + (CANDLE_FULL_HEIGHT - CANDLE_STUB_HEIGHT) * l
}
