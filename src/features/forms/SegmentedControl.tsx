import './SegmentedControl.css'

export interface SegmentOption<T extends string> {
  value: T
  label: string
  /** A shorter label used when the control is too narrow for the full ones. */
  short?: string
}

/**
 * A segmented pill control built on real radios (keyboard, screen readers).
 * Every option has the same width and height, never wraps, and keeps room for
 * its check mark, so nothing shifts when the selection changes. When a
 * `short` label exists, it replaces the full one if the control is narrow.
 */
export function SegmentedControl<T extends string>({
  label,
  name,
  options,
  value,
  onChange,
  focusSelected = false,
  className,
}: {
  label: string
  name: string
  options: ReadonlyArray<SegmentOption<T>>
  value: T
  onChange: (value: T) => void
  /** Marks the selected radio as the one a focus trap should focus first. */
  focusSelected?: boolean
  className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={className ? `segmented ${className}` : 'segmented'}>
      {options.map((o) => (
        <label
          key={o.value}
          className={[
            'segmented__option',
            value === o.value ? 'segmented__option--on' : '',
            o.short ? 'segmented__option--short' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          <input
            type="radio"
            className="segmented__radio"
            name={name}
            value={o.value}
            aria-label={o.label}
            checked={value === o.value}
            data-autofocus={focusSelected && value === o.value ? '' : undefined}
            onChange={() => onChange(o.value)}
          />
          {/* The label is centered in the pill; the check mark hangs just left of it. */}
          <span className="segmented__text">
            <span className="segmented__check" aria-hidden="true">
              {'\u2713'}
            </span>
            <span className="segmented__full">{o.label}</span>
            {o.short && (
              <span className="segmented__short" aria-hidden="true">
                {o.short}
              </span>
            )}
          </span>
        </label>
      ))}
    </div>
  )
}
