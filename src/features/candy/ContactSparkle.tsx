import { useEffect, useRef } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import './ContactSparkle.css'

/** Drift-and-fade duration (ms). Must match ContactSparkle.css. */
export const CONTACT_SPARKLE_DURATION_MS = 1100
/** Reduced motion: the static stars stay this long (ms), after a 150 ms fade-in. */
export const CONTACT_SPARKLE_REDUCED_MS = 1000

export interface ContactSparkleProps {
  /** Called once when the effect has finished. */
  onDone?: () => void
}

/** Five-point-ish star, drawn as a four-armed sparkle around (0, 0). */
const STAR = 'M0 -7 L2 -2 L7 0 L2 2 L0 7 L-2 2 L-7 0 L-2 -2 Z'

/** Star positions in the candy's 100x100 box, with a stagger so they twinkle in turn. */
const STARS: ReadonlyArray<{ x: number; y: number; s: number; delay: number }> = [
  { x: 24, y: 30, s: 1, delay: 0 },
  { x: 78, y: 26, s: 0.8, delay: 120 },
  { x: 50, y: 14, s: 1.2, delay: 60 },
  { x: 84, y: 62, s: 0.7, delay: 220 },
  { x: 16, y: 66, s: 0.7, delay: 180 },
]

/**
 * Soft star burst after Reached out on a Person. Friendly and gentle: the
 * candy never shatters. Renders an SVG group in the candy's 100x100 box so the
 * parent can place it over the candy.
 *
 * Reduced motion: no movement. The stars stay put, fade in with an opacity
 * change of 150 ms, and are removed after CONTACT_SPARKLE_REDUCED_MS.
 *
 * Validates: Requirements 4.6, 13.5
 */
export function ContactSparkle({ onDone }: ContactSparkleProps) {
  const reduced = useReducedMotion()
  const onDoneRef = useRef(onDone)
  useEffect(() => {
    onDoneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    const ms = reduced ? CONTACT_SPARKLE_REDUCED_MS : CONTACT_SPARKLE_DURATION_MS
    const id = setTimeout(() => onDoneRef.current?.(), ms)
    return () => clearTimeout(id)
  }, [reduced])

  const cls = reduced ? 'contact-sparkle contact-sparkle--fade' : 'contact-sparkle contact-sparkle--drift'

  return (
    <g className={cls} aria-hidden="true" data-testid="contact-sparkle" style={{ pointerEvents: 'none' }}>
      {STARS.map((star, i) => (
        <g key={i} transform={`translate(${star.x} ${star.y}) scale(${star.s})`}>
          <path
            className="contact-sparkle__star"
            d={STAR}
            fill="#fff8ee"
            stroke="var(--color-candle)"
            strokeWidth="1"
            strokeLinejoin="round"
            style={reduced ? undefined : { animationDelay: `${star.delay}ms` }}
          />
        </g>
      ))}
    </g>
  )
}
