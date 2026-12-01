/* eslint-disable react-refresh/only-export-components */
/**
 * The letter badges of shared-jar candies, drawn as their own layer after the
 * candies, so a neighbour drawn later never covers a badge.
 *
 * A badge follows its candy: at the candy's spot, or at the drag position
 * while a desk candy is being dragged (a tiny store, so only that badge
 * re-renders on a pointer move). Candies that move on their own (dropping in,
 * hopping out, lifted when selected, on the focus spot) keep their badge inside
 * the candy instead, so it moves with them; JarPile decides which.
 */
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { measureScale } from '../../utils/svgScale'
import { BubbleBadge } from '../shared/Bubble'
import { bubbleOf } from '../shared/sharedLabels'
import { useSearchLook } from '../shelf/useSearchState'
import type { PileEntry } from './jarPileLayout'

type Pos = { x: number; y: number }

/** Where desk candies are while they are dragged, by candy id. */
export interface DragStore {
  set(id: string, pos: Pos | null): void
  get(id: string): Pos | undefined
  subscribe(listener: () => void): () => void
}

export function createDragStore(): DragStore {
  const positions = new Map<string, Pos>()
  const listeners = new Set<() => void>()
  return {
    set(id, pos) {
      if (pos) positions.set(id, pos)
      else if (!positions.delete(id)) return
      for (const l of listeners) l()
    },
    get: (id) => positions.get(id),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

/** True when the candy has a badge to show (it is in a shared jar and not on its way out). */
export function hasBadge(entry: PileEntry): boolean {
  const t = entry.task
  const done = 'completedAt' in t && t.completedAt !== null
  return !done && bubbleOf(t) !== null
}

function LayerBadge({ entry, size, scale, store }: { entry: PileEntry; size: number; scale: number; store: DragStore }) {
  const id = entry.task.id
  const drag = useSyncExternalStore(store.subscribe, () => store.get(id))
  const look = useSearchLook(entry.task)
  const member = bubbleOf(entry.task)
  if (!member) return null
  const x = drag?.x ?? entry.x
  const y = drag?.y ?? entry.y
  return (
    <g data-badge-for={id} transform={`translate(${x} ${y})`} opacity={look === 'dim' ? 0.4 : undefined}>
      <BubbleBadge member={member} cx={size * 0.3} cy={size * 0.3} size={size} minFont={12 / scale} />
    </g>
  )
}

/** Badges for `entries` (each sized like its candy), above everything drawn before this layer. */
export function BadgeLayer({ entries, candySize, store }: { entries: readonly PileEntry[]; candySize: number; store: DragStore }) {
  const ref = useRef<SVGGElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const update = () => setScale(measureScale(ref.current))
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return (
    <g ref={ref} className="jar-pile__badges" data-testid="badge-layer" pointerEvents="none" aria-hidden="true">
      {entries.map((e) => (
        <LayerBadge key={e.task.id} entry={e} size={candySize * e.sizeFactor} scale={scale} store={store} />
      ))}
    </g>
  )
}
