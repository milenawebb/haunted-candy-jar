import { MEMBER_COLORS, initialOf, type MemberRef } from './sharedTypes'
import './SharedJarPanel.css'

/**
 * The same badge inside an SVG (on a candy), centered on (cx, cy). The initial
 * is at least `minFont` user units tall, so it stays 12 CSS px or more at the
 * smallest jar size (pass 12 divided by CSS px per user unit).
 */
export function BubbleBadge({
  member,
  cx,
  cy,
  size,
  minFont,
}: {
  member: Pick<MemberRef, 'name' | 'color'>
  cx: number
  cy: number
  size: number
  minFont: number
}) {
  const look = MEMBER_COLORS[member.color]
  const font = Math.max(size * 0.2, minFont)
  const r = font * 0.85
  return (
    <g className="candy-bubble" data-testid="candy-bubble" data-initial={initialOf(member.name)} aria-hidden="true" pointerEvents="none">
      <circle cx={cx} cy={cy} r={r} fill={look.fill} stroke="#12061c" strokeWidth={Math.max(1.5, r * 0.14)} />
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontFamily="Inter, system-ui, sans-serif"
        fontWeight="700"
        fontSize={font}
        fill={look.ink}
      >
        {initialOf(member.name)}
      </text>
    </g>
  )
}

/**
 * A small round badge with a member's initial, in their color. Decorative:
 * the name is always written next to it (or in the candy's label), so color is
 * never the only cue.
 */
export function Bubble({ member, size = 28 }: { member: Pick<MemberRef, 'name' | 'color'>; size?: number }) {
  const look = MEMBER_COLORS[member.color]
  return (
    <span
      className="shared-bubble"
      aria-hidden="true"
      data-testid="bubble"
      style={{ width: size, height: size, background: look.fill, color: look.ink, fontSize: Math.max(12, Math.round(size * 0.5)) }}
    >
      {initialOf(member.name)}
    </span>
  )
}
