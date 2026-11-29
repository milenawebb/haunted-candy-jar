import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { BandageNote } from '../candy/BandageNote'
import { HIT_MIN_PX } from '../candy/CandyItem'
import { measureScale } from '../../utils/svgScale'
import { noteOffset, noteRestY } from '../candy/notePlacement'
import type { PersonCandy } from '../people/personTypes'
import { useSearchLook } from '../shelf/useSearchState'
import { useTaskStore } from '../tasks/taskStore'
import { celebrationLabel, type Celebration } from './celebrations'
import './CelebrationCandy.css'

export interface CelebrationCandyProps {
  celebration: Celebration
  person: PersonCandy
  /** Centre in jar user units. */
  x: number
  y: number
  /** Width in jar user units (the desk candy size). */
  size: number
  compact: boolean
}

/**
 * A gift box with a star on top, shown on the desk on the local day of a
 * Person's important date. The box shape and the star tell it apart from the
 * round candies, so color is never the only cue, and the bandage note (on
 * hover, focus or selection) and the accessible name carry the text
 * ("Birthday"). It never counts toward the Desk cap (Req 5.6, 5.7).
 *
 * Selecting it opens the Person's menu. The hit area is a transparent square
 * of at least 44 CSS px. It bobs gently and the star twinkles; under reduced
 * motion it is a static shape.
 */
export function CelebrationCandy({ celebration, person, x, y, size, compact }: CelebrationCandyProps) {
  const { state, dispatch } = useTaskStore()
  const reduced = useReducedMotion()
  const gradId = useId()
  const rootRef = useRef<SVGGElement>(null)
  const [scale, setScale] = useState(1)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    const update = () => setScale(measureScale(rootRef.current))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const selected = state.selectedTaskId === person.id
  // Jar-view search: the gift follows its Person (dimmed or matched).
  const searchLook = useSearchLook(person)
  const toggle = () => dispatch({ type: 'SELECT_TASK', taskId: selected ? null : person.id })
  const onKeyDown = (e: KeyboardEvent<SVGGElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      toggle()
    }
  }
  const half = size / 2
  const hit = Math.max(size, HIT_MIN_PX / scale)
  const label = celebrationLabel(celebration, person.name)
  const note = noteOffset(x, y, 'desk', compact, false, half)
  // Shape in a 100 x 100 box centred on (0, 0), scaled to the candy size.
  const k = size / 100

  return (
    <g
      ref={rootRef}
      className={`celebration-candy celebration-candy--search-${searchLook}`}
      data-search={searchLook}
      transform={`translate(${x} ${y})`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={selected}
      data-testid="celebration-candy"
      data-celebration-for={person.id}
      data-celebration-kind={celebration.kind}
      onClick={toggle}
      onKeyDown={onKeyDown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    >
      <rect
        data-testid="celebration-hit-area"
        x={-hit / 2}
        y={-hit / 2}
        width={hit}
        height={hit}
        fill="transparent"
      />
      <g className={reduced ? 'celebration-candy__bob celebration-candy__bob--static' : 'celebration-candy__bob'}>
        <g transform={`scale(${k})`} pointerEvents="none" aria-hidden="true">
          <defs>
            <linearGradient id={`${gradId}-box`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffc983" />
              <stop offset="0.55" stopColor="var(--color-candle)" />
              <stop offset="1" stopColor="var(--color-candle-deep)" />
            </linearGradient>
          </defs>
          {/* Soft shadow on the desk. */}
          <ellipse cx="0" cy="44" rx="38" ry="7" fill="rgba(13, 5, 20, 0.45)" />
          {/* Box body and lid. */}
          <rect x="-34" y="-8" width="68" height="50" rx="6" fill={`url(#${gradId}-box)`} stroke="#7a3a08" strokeWidth="2" />
          <rect x="-39" y="-20" width="78" height="16" rx="5" fill="#ffb963" stroke="#7a3a08" strokeWidth="2" />
          {/* Ribbon: a cross, in moonlight blue. */}
          <rect x="-6" y="-20" width="12" height="62" fill="var(--color-moon)" />
          <rect x="-34" y="10" width="68" height="10" fill="var(--color-moon)" opacity="0.9" />
          {/* Bow loops. */}
          <path d="M 0 -20 C -18 -38 -30 -24 -10 -20 Z" fill="var(--color-moon)" stroke="var(--color-moon-deep)" strokeWidth="2" />
          <path d="M 0 -20 C 18 -38 30 -24 10 -20 Z" fill="var(--color-moon)" stroke="var(--color-moon-deep)" strokeWidth="2" />
          {/* Gloss streak, like the candies. */}
          <rect x="-28" y="-4" width="10" height="34" rx="5" fill="rgba(255, 255, 255, 0.35)" />
          {/* Star topper: a second shape cue. */}
          <g className={reduced ? 'celebration-candy__star' : 'celebration-candy__star celebration-candy__star--twinkle'}>
            <path
              d="M 0 -58 L 5 -46 L 18 -45 L 8 -37 L 11 -24 L 0 -31 L -11 -24 L -8 -37 L -18 -45 L -5 -46 Z"
              fill="#ffe7a3"
              stroke="var(--color-candle-deep)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </g>
      {searchLook === 'match' && (
        <g data-testid="celebration-match" transform={`translate(${size * 0.42} ${-size * 0.42})`} aria-hidden="true" pointerEvents="none">
          <circle r={size * 0.15} fill="var(--color-candle)" stroke="#12061c" strokeWidth="2" />
          <path
            d={`M ${-size * 0.07} 0 L ${-size * 0.015} ${size * 0.055} L ${size * 0.075} ${-size * 0.05}`}
            fill="none"
            stroke="#12061c"
            strokeWidth={Math.max(2, size * 0.035)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}
      {(hovered || focused || selected) && (
        <g
          className="candy-item__note"
          data-testid="celebration-note"
          transform={`translate(${note.dx} ${noteRestY(half) + note.dy})`}
          aria-hidden="true"
          pointerEvents="none"
        >
          <BandageNote taskId={celebration.id} title={`${celebration.label}: ${person.name}`} tailX={note.tailX} />
        </g>
      )}
    </g>
  )
}
