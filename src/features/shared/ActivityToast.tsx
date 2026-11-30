import { useCallback, useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../../hooks/useReducedMotion'
import { useTaskStore } from '../tasks/taskStore'
import { useAnnounce } from '../undo/announce'
import { joinedText, newMembers, textsFor } from './sharedToasts'
import { useSharedSync } from './SharedSyncProvider'
import type { MemberRef } from './sharedTypes'
import './ActivityToast.css'

/** How long an activity toast stays up. */
export const ACTIVITY_TOAST_MS = 5000
/** At most this many are shown at once. */
export const ACTIVITY_TOAST_MAX = 3

interface Toast {
  id: number
  text: string
}

/**
 * Tells what other members just did: "Mia reached out to Nana 👻", "Leo
 * finished Trash 👻", "Leo joined Family chores 👻". Each toast is also sent
 * to the polite live region, so screen readers hear it. Old changes seen while
 * catching up never get here (the engine drops them), and a change is never
 * shown twice.
 *
 * Validates: Requirements 4.4, 4.5
 */
export function ActivityToast() {
  const sync = useSharedSync()
  const { state } = useTaskStore()
  const { announce } = useAnnounce()
  const reduced = useReducedMotion()
  const [toasts, setToasts] = useState<Toast[]>([])
  const next = useRef(1)
  const timers = useRef(new Map<number, number>())
  const shown = useRef(new Set<string>())
  const live = useRef({ sync, state })
  live.current = { sync, state }

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(timers.current.get(id))
    timers.current.delete(id)
    setToasts((all) => all.filter((t) => t.id !== id))
  }, [])

  const show = useCallback(
    (items: Array<{ key: string; text: string }>) => {
      const fresh = items.filter((i) => !shown.current.has(i.key))
      if (fresh.length === 0) return
      for (const i of fresh) shown.current.add(i.key)
      const added = fresh.map((i) => ({ id: next.current++, text: i.text }))
      setToasts((all) => [...all, ...added].slice(-ACTIVITY_TOAST_MAX))
      for (const t of added) timers.current.set(t.id, window.setTimeout(() => dismiss(t.id), ACTIVITY_TOAST_MS))
      announce(fresh.map((i) => i.text).join('. '))
    },
    [announce, dismiss],
  )

  /* Changes by others. */
  useEffect(
    () =>
      sync.subscribe((jarId, events) => {
        const { sync: s } = live.current
        const members = s.meta[jarId]?.members ?? s.entries[jarId]?.members ?? []
        show(textsFor(events, members).map((t) => ({ key: `${jarId}:${t.key}`, text: t.text })))
      }),
    [sync.subscribe, show],
  )

  /* Joins: a member that appears in a list that is already up to date. The first list of a session
     (still catching up, or back from offline) only sets the baseline. */
  const known = useRef(new Map<string, MemberRef[]>())
  useEffect(() => {
    for (const jarId of [...known.current.keys()]) if (!sync.entries[jarId]) known.current.delete(jarId)
    const lines: Array<{ key: string; text: string }> = []
    for (const [jarId, entry] of Object.entries(sync.entries)) {
      const members = sync.meta[jarId]?.members ?? entry.members
      const prev = known.current.get(jarId)
      known.current.set(jarId, members)
      const status = sync.status[jarId]
      if (!prev || (status !== 'live' && status !== 'polling')) continue
      const jarName = sync.meta[jarId]?.name || state.extra.jars.find((j) => j.id === jarId)?.name || 'the jar'
      for (const m of newMembers(prev, members, entry.memberId)) lines.push({ key: `${jarId}:joined:${m.id}`, text: joinedText(m.name, jarName) })
    }
    show(lines)
  }, [sync.entries, sync.meta, sync.status, state.extra.jars, show])

  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const id of pending.values()) window.clearTimeout(id)
      pending.clear()
    }
  }, [])

  if (toasts.length === 0) return null
  return (
    <div className="activity-toasts" data-testid="activity-toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`activity-toast${reduced ? ' activity-toast--reduced' : ''}`} data-testid="activity-toast">
          {/* Heard through the live region of the undo toast, so this copy stays quiet for screen readers. */}
          <span className="activity-toast__text">{t.text}</span>
          <button type="button" className="activity-toast__dismiss" aria-label={`Dismiss: ${t.text}`} onClick={() => dismiss(t.id)}>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
              <path d="M2 2 L10 10 M10 2 L2 10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  )
}
