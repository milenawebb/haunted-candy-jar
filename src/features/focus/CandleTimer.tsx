import { useNowTick } from '../../hooks/useNowTick'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import type { FocusSession } from '../tasks/taskTypes'
import { candleHeight, FOCUS_CANDLE } from './focusSpot'
import { candleLeft, isPaused } from './focusTimer'
import './CandleTimer.css'

const WIDTH = 26

/**
 * The melting focus candle, drawn in jar coordinates next to the focused
 * candy. It burns down with the timer, and a pool of wax grows at its foot.
 * The flame flickers while it burns; it holds still when paused or under
 * reduced motion (the candle still shrinks, so the time stays visible), and
 * goes out when the time is up. Decorative: the time is spoken by FocusMode.
 */
export function CandleTimer({ session }: { session: FocusSession }) {
  const reduced = useReducedMotion()
  const paused = isPaused(session)
  const now = useNowTick(!paused)
  const left = candleLeft(session, now)
  const h = candleHeight(left)
  const { x, y } = FOCUS_CANDLE
  const top = y - h
  const melted = 1 - left
  const lit = left > 0
  const flameClass = ['candle-timer__flame', reduced || paused ? 'candle-timer__flame--still' : ''].filter(Boolean).join(' ')
  return (
    <g
      className="candle-timer"
      data-testid="candle-timer"
      data-left={left.toFixed(4)}
      data-lit={lit ? 'true' : 'false'}
      aria-hidden="true"
      pointerEvents="none"
    >
      <defs>
        <radialGradient id="hcj-candle-halo">
          <stop offset="0%" stopColor="#ffcf7a" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#ffcf7a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="hcj-candle-wax" x1="0" x2="1">
          <stop offset="0%" stopColor="#d9cdb4" />
          <stop offset="45%" stopColor="#fbf3e2" />
          <stop offset="100%" stopColor="#c8bb9f" />
        </linearGradient>
      </defs>
      {lit && <circle cx={x} cy={top - 14} r={46} fill="url(#hcj-candle-halo)" className={flameClass} />}
      {/* The pool of melted wax grows as the candle burns. */}
      <ellipse cx={x} cy={y} rx={WIDTH / 2 + 4 + melted * 16} ry={4 + melted * 3} fill="#efe4cc" stroke="#b8a888" strokeWidth="1" />
      <rect x={x - WIDTH / 2} y={top} width={WIDTH} height={h} rx={3} fill="url(#hcj-candle-wax)" stroke="#a89878" strokeWidth="1" data-testid="candle-body" />
      {/* Drips down the side, shorter as the candle gets short. */}
      <path
        d={`M${x - WIDTH / 2} ${top + 2} q 0 ${Math.min(18, h * 0.4)} 4 ${Math.min(22, h * 0.5)} q 3 -6 3 -14 Z`}
        fill="#fbf3e2"
        opacity="0.9"
      />
      <path d={`M${x + WIDTH / 2} ${top + 2} q -1 ${Math.min(10, h * 0.3)} -4 ${Math.min(13, h * 0.35)} q -2 -4 -1 -10 Z`} fill="#fbf3e2" opacity="0.9" />
      <line x1={x} y1={top} x2={x} y2={top - 7} stroke="#2b2118" strokeWidth="1.6" strokeLinecap="round" />
      {lit ? (
        <path
          className={flameClass}
          data-testid="candle-flame"
          d={`M${x} ${top - 30} C ${x + 8} ${top - 18}, ${x + 7} ${top - 6}, ${x} ${top - 5} C ${x - 7} ${top - 6}, ${x - 8} ${top - 18}, ${x} ${top - 30} Z`}
          fill="#ffb347"
          stroke="#ffdf9e"
          strokeWidth="1"
        />
      ) : (
        <path
          data-testid="candle-smoke"
          d={`M${x} ${top - 8} c -4 -6 4 -10 0 -16 c -4 -6 4 -10 0 -14`}
          fill="none"
          stroke="#c9c3d6"
          strokeOpacity="0.6"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
    </g>
  )
}
