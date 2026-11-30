import { useId } from 'react'
import { MEMBER_COLORS, type MemberRef } from './sharedTypes'
import { useJarMembers } from './useJarMembers'
import '../forms/AddTaskForm.css'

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
      <select
        id={id}
        className="add-task-form__input add-task-form__select"
        value={value?.id ?? ''}
        onChange={(e) => onChange(options.find((m) => m.id === e.target.value) ?? null)}
      >
        <option value="">Nobody</option>
        {options.map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} ({MEMBER_COLORS[m.color].label})
          </option>
        ))}
      </select>
    </div>
  )
}
