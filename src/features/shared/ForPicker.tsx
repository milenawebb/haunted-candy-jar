import { useId } from 'react'
import { MEMBER_COLORS, type MemberRef } from './sharedTypes'
import { useJarMembers } from './useJarMembers'
import '../forms/AddTaskForm.css'

/** True when another member shares this member's first name. */
const sameName = (all: readonly MemberRef[], m: MemberRef) =>
  all.some((o) => o.id !== m.id && o.name.trim().toLowerCase() === m.name.trim().toLowerCase())

/**
 * "For": who a candy of a shared jar is for. "Nobody" is the first choice.
 * Renders nothing for a personal jar. `jarId` is the jar the candy is in (or
 * is going into), so the picker follows a change of jar.
 *
 * Validates: Requirements 3.2, 3.3
 */
export function ForPicker({
  jarId,
  value,
  onChange,
}: {
  jarId: string | null | undefined
  value: MemberRef | null
  onChange: (member: MemberRef | null) => void
}) {
  const id = useId()
  const members = useJarMembers(jarId)
  if (!members) return null
  // Someone who has left can still be the current choice, so the form does not silently drop it.
  const options = value && !members.some((m) => m.id === value.id) ? [...members, value] : members
  return (
    <div className="add-task-form__field">
      <label htmlFor={id} className="add-task-form__label">
        For
      </label>
      <span className="add-task-form__select-wrap">
        <select
          id={id}
          className="add-task-form__input add-task-form__select"
          value={value?.id ?? ''}
          onChange={(e) => onChange(options.find((m) => m.id === e.target.value) ?? null)}
        >
          <option value="">Nobody</option>
          {options.map((m) => (
            // Names only: a dropdown cannot show the member color, so a color word adds nothing here.
            // Two members with the same first name get their color name so they stay apart.
            <option key={m.id} value={m.id}>
              {sameName(options, m) ? `${m.name} (${MEMBER_COLORS[m.color].label})` : m.name}
            </option>
          ))}
        </select>
      </span>
    </div>
  )
}
