import { useId } from 'react'
import { MEMBER_NAME_MAX } from '../../utils/memberSchema'
import { Bubble } from './Bubble'
import { MEMBER_COLORS, MEMBER_COLOR_KEYS, type MemberColor } from './sharedTypes'
import '../forms/AddTaskForm.css'
import './SharedJarPanel.css'

/** A first name and one of 8 colors. Each color has a name, so color is never the only cue. */
export function IdentityFields({
  name,
  color,
  onName,
  onColor,
}: {
  name: string
  color: MemberColor
  onName(name: string): void
  onColor(color: MemberColor): void
}) {
  const id = useId()
  return (
    <div className="shared-identity">
      <label htmlFor={`${id}-name`} className="add-task-form__label">
        Your first name
      </label>
      <input
        id={`${id}-name`}
        className="add-task-form__input"
        value={name}
        maxLength={MEMBER_NAME_MAX}
        autoComplete="given-name"
        placeholder="Mia"
        onChange={(e) => onName(e.target.value)}
      />
      <div role="radiogroup" aria-label="Your color" className="shared-identity__colors">
        {MEMBER_COLOR_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            role="radio"
            aria-checked={color === key}
            className="shared-identity__color"
            onClick={() => onColor(key)}
          >
            <Bubble member={{ name: name || MEMBER_COLORS[key].label, color: key }} size={24} />
            <span>{MEMBER_COLORS[key].label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
