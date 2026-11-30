import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useSharedSync } from './SharedSyncProvider'
import './ActivityToast.css'

/** True when a shared jar cannot reach the server right now. */
export function isReconnecting(status: Record<string, string>, jarIds: readonly string[]): boolean {
  return jarIds.some((id) => status[id] === 'offline')
}

/**
 * A small "Reconnecting..." badge while a shared jar cannot reach the server.
 * The local copy stays fully usable, and changes are pushed when the
 * connection returns. The text and the dashed border carry the state, not color
 * alone. The live region is always mounted so the badge is announced when it
 * appears.
 *
 * Validates: Requirement 5.1
 */
export function ReconnectBadge() {
  const sync = useSharedSync()
  const reduced = useReducedMotion()
  const offline = isReconnecting(sync.status, Object.keys(sync.entries))
  return (
    <div role="status" aria-live="polite">
      {offline && (
        <div className={`reconnect-badge${reduced ? ' reconnect-badge--reduced' : ''}`} data-testid="reconnect-badge">
          <svg className="reconnect-badge__ghost" width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
            <path d="M3 16V8a6 6 0 0 1 12 0v8l-2-1.6L11 16l-2-1.6L7 16l-2-1.6z" fill="currentColor" />
            <circle cx="6.8" cy="8" r="1.2" fill="#1a0a2e" />
            <circle cx="11.2" cy="8" r="1.2" fill="#1a0a2e" />
          </svg>
          <span>Reconnecting...</span>
        </div>
      )}
    </div>
  )
}
