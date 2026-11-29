import type { CSSProperties } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { deskMoreLabel } from './fitDesk'
import './DeskMoreChip.css'

export interface DeskMoreChipProps {
  /** How many desk items are hidden (N in "+N more on the Shelf"). */
  hidden: number
  /** Centre in jar user units (viewBox 0 -64 400 748). */
  x: number
  y: number
  /** Width of one desk candy in jar user units, so the chip matches a slot. */
  size: number
  /** Opens the Shelf (task 25). Without it the chip is a plain label. */
  onOpenShelf?: () => void
}

/**
 * "+N more on the Shelf". Shown in the last desk slot when more items want
 * the desk than it has room for (Req 5.18). HTML (in the jar's overlay, placed
 * over its slot by percentages of the viewBox), so the text keeps a 12 px
 * minimum whatever the jar scale.
 *
 * A desk slot is about one candy wide (38 to 43 CSS px on common screens), so
 * the visible text is "+N" and "more" and the full phrase is the accessible
 * name and the tooltip. With `onOpenShelf` it is a 44 px button; until the
 * Shelf exists it is a label that does nothing. It fades in (150 ms) under
 * reduced motion and pops in otherwise.
 */
export function DeskMoreChip({ hidden, x, y, size, onOpenShelf }: DeskMoreChipProps) {
  const reduced = useReducedMotion()
  const label = deskMoreLabel(hidden)
  const style = {
    left: `${(x / 400) * 100}%`,
    top: `${((y + 64) / 748) * 100}%`,
    // A percentage of the jar scene width, so it scales with the jar like a candy.
    '--chip-size': `${(size / 400) * 100}%`,
  } as CSSProperties
  const classes = ['desk-more-chip', reduced ? 'desk-more-chip--fade' : '']
  const body = (
    <>
      <span className="desk-more-chip__count" aria-hidden="true">
        +{hidden}
      </span>
      <span className="desk-more-chip__more" aria-hidden="true">
        more
      </span>
    </>
  )
  if (onOpenShelf) {
    return (
      <button
        type="button"
        className={classes.join(' ')}
        style={style}
        aria-label={label}
        title={label}
        data-testid="desk-more-chip"
        onClick={onOpenShelf}
      >
        {body}
      </button>
    )
  }
  return (
    <div
      className={[...classes, 'desk-more-chip--label'].join(' ')}
      style={style}
      role="note"
      aria-label={label}
      title={label}
      data-testid="desk-more-chip"
    >
      {body}
    </div>
  )
}
