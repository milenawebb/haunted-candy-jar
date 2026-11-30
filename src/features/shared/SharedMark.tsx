import './SharedJarPanel.css'

/**
 * A tiny icon of two linked rings that marks a shared jar in the switcher. The
 * icon is decorative; a hidden " (shared)" follows it so the jar's name read by
 * screen readers says so too.
 */
export function SharedMark() {
  return (
    <>
      <svg className="shared-mark" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false" data-testid="shared-mark">
        <circle cx="5" cy="7" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="9" cy="7" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
      </svg>
      <span className="shared-mark__sr"> (shared)</span>
    </>
  )
}
