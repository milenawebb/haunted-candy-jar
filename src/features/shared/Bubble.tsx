import { MEMBER_COLORS, initialOf, type MemberRef } from './sharedTypes'
import './SharedJarPanel.css'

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
