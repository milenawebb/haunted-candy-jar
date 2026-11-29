/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { generateId } from '../../utils/idGen'
import { useTaskStore } from '../tasks/taskStore'
import { ContactSheet, type LoggedContactType } from './ContactSheet'
import { HistoryTimeline } from './HistoryTimeline'

interface ContactSheetContextValue {
  /** Opens the contact sheet for a Person. Does nothing for an unknown id. */
  openContactSheet: (personId: string) => void
  /** Opens the history timeline for a Person. */
  openHistory: (personId: string) => void
}

const ContactSheetContext = createContext<ContactSheetContextValue>({
  openContactSheet: () => {},
  openHistory: () => {},
})

/** The candy's <g> in the jar SVG, found by id (ids are never put in a selector). */
function findCandyElement(id: string): SVGGraphicsElement | null {
  const all = document.querySelectorAll<SVGGraphicsElement>('[data-testid="candy-item"]')
  for (const el of Array.from(all)) {
    if (el.getAttribute('data-task-id') === id) return el
  }
  return null
}

/**
 * Owns the one ContactSheet. The press-and-hold gesture on a Person candy and
 * the Reached out action in the context menu both open it through
 * useContactSheet, so they share one flow. Confirming dispatches LOG_CONTACT
 * (the reducer remembers the type in settings.lastContactType and sets the
 * Undo_Toast). Cancel and Escape log nothing.
 *
 * Without a provider, openContactSheet is a no-op.
 */
export function ContactSheetHost({ children }: { children: ReactNode }) {
  const { state, dispatch } = useTaskStore()
  const [personId, setPersonId] = useState<string | null>(null)
  const openContactSheet = useCallback((id: string) => setPersonId(id), [])
  const close = useCallback(() => setPersonId(null), [])
  const [historyId, setHistoryId] = useState<string | null>(null)
  const openHistory = useCallback((id: string) => setHistoryId(id), [])
  const closeHistory = useCallback(() => setHistoryId(null), [])
  const value = useMemo(() => ({ openContactSheet, openHistory }), [openContactSheet, openHistory])
  const person = personId ? state.extra.persons.find((p) => p.id === personId) : undefined

  const confirm = (type: LoggedContactType, note: string) => {
    if (!person) return
    dispatch({
      type: 'LOG_CONTACT',
      id: person.id,
      entryId: generateId(),
      contactType: type,
      ...(note.trim().length > 0 ? { note } : {}),
      now: Date.now(),
    })
    // Sound hook point (Req 4.11): when state.soundEnabled, play the soft
    // contact chime here once the sound task adds it to audio/sounds.ts.
    close()
  }

  return (
    <ContactSheetContext.Provider value={value}>
      {children}
      {person && (
        <ContactSheet
          key={person.id}
          name={person.name}
          initialType={state.extra.settings.lastContactType}
          onConfirm={confirm}
          onClose={close}
          restoreFallback={() => findCandyElement(person.id)}
        />
      )}
      {historyId && state.extra.persons.some((p) => p.id === historyId) && (
        <HistoryTimeline key={historyId} personId={historyId} onClose={closeHistory} />
      )}
    </ContactSheetContext.Provider>
  )
}

export function useContactSheet(): ContactSheetContextValue {
  return useContext(ContactSheetContext)
}
