/* eslint-disable react-refresh/only-export-components */
/**
 * Keeps every shared jar on this device in sync. One `RoomConnection` per
 * shared jar; it starts when the jar has credentials and stops when the jar
 * goes. Personal jars are never touched, and no request is made while no jar
 * is shared.
 *
 * The provider owns `hcj_shared` (credentials and sync state) and `hcj_me`,
 * puts server changes into the store with APPLY_REMOTE, stamps "Added by" on
 * new candies of a shared jar, and turns a "gone" from the room into a
 * dropped jar plus a notice.
 */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MemberInput, MemberRef } from '../../../worker/shared/protocol'
import { useTaskStore } from '../tasks/taskStore'
import type { AppState } from '../tasks/taskReducer'
import { useSound } from '../../hooks/useSound'
import { markQuiet } from '../audio/quietCandies'
import { browserTransport, type ApiFailure, type Transport } from './sharedApi'
import { candiesOfJar, type IncomingEvent } from './sharedDiff'
import { RoomConnection, browserClock, type Clock, type ConnStatus, type GoneWhy, type RoomMeta } from './sharedEngine'
import { loadMe, loadShared, saveMe, saveShared, type SharedEntry, type SharedMap } from './sharedStorage'

/** A shared jar left this device without the user asking (removed, or sharing stopped). */
export interface GoneNotice {
  jarId: string
  jarName: string
  why: GoneWhy
}

/** "Delete all my data" waits this long, at most, for a room to answer. */
export const LEAVE_ALL_TIMEOUT_MS = 3000

export type EventListener = (jarId: string, events: IncomingEvent[]) => void

export interface SharedSync {
  entries: SharedMap
  status: Record<string, ConnStatus>
  meta: Record<string, RoomMeta>
  me: MemberInput | null
  setMe(me: MemberInput): void
  /** Starts syncing a jar this device just shared or joined. */
  adopt(jarId: string, entry: SharedEntry, meta: RoomMeta): void
  /** Changes saved facts of a jar's entry (the invite token after "Make a new link", for example). */
  patchEntry(jarId: string, patch: Partial<SharedEntry>): void
  /** Changes the room facts shown (an owner's change shows right away, before the room's next message). */
  patchMeta(jarId: string, patch: Partial<RoomMeta>): void
  /**
   * For "Delete all my data": stops every connection, then leaves every room (an owner stops
   * sharing), best effort. It never blocks for long and never fails: offline, or a room that does
   * not answer in time, is skipped. The device forgets every room either way.
   */
  leaveAll(): Promise<void>
  /** Leaves the room (a member) or stops sharing (the owner). */
  leave(jarId: string): Promise<{ ok: true } | { ok: false; reason: ApiFailure }>
  notices: GoneNotice[]
  dismissNotice(jarId: string): void
  /** Other members' changes, for toasts. Returns the unsubscribe function. */
  subscribe(listener: EventListener): () => void
  transport: Transport
}

/** Exported so tests can stand in for the whole sync layer. */
export const SharedSyncContext = createContext<SharedSync | null>(null)

/** This device's member card in a room. */
export function myRef(entry: SharedEntry, me: MemberInput | null): MemberRef | null {
  const listed = entry.members.find((m) => m.id === entry.memberId)
  if (listed) return listed
  return me ? { id: entry.memberId, name: me.name, color: me.color } : null
}

/** True when a candy of the jar still has no "Added by". */
function needsStamp(state: AppState, jarId: string): boolean {
  return candiesOfJar(state.tasks, state.extra, jarId).some((c) => !c.addedBy)
}

function metaOf(entry: SharedEntry, name: string): RoomMeta {
  return { name, ownerId: entry.ownerId, members: entry.members, online: [] }
}

export function SharedSyncProvider({
  children,
  transport = browserTransport,
  clock = browserClock,
}: {
  children: ReactNode
  transport?: Transport
  clock?: Clock
}) {
  const { state, dispatch } = useTaskStore()
  const play = useSound()
  // Read through a ref, so connections never restart for it.
  const playRef = useRef(play)
  playRef.current = play
  const stateRef = useRef(state)
  useLayoutEffect(() => {
    stateRef.current = state
  }, [state])

  const entriesRef = useRef<SharedMap>(loadShared())
  const [entries, setEntries] = useState<SharedMap>(entriesRef.current)
  const [status, setStatus] = useState<Record<string, ConnStatus>>({})
  const [meta, setMeta] = useState<Record<string, RoomMeta>>(() => {
    const out: Record<string, RoomMeta> = {}
    for (const [jarId, e] of Object.entries(entriesRef.current)) {
      out[jarId] = metaOf(e, state.extra.jars.find((j) => j.id === jarId)?.name ?? '')
    }
    return out
  })
  const [me, setMeState] = useState<MemberInput | null>(() => loadMe())
  const [notices, setNotices] = useState<GoneNotice[]>([])
  /** Bumped to start a connection again (after a leave or stop that did not go through). */
  const [restart, setRestart] = useState(0)
  const listeners = useRef(new Set<EventListener>())
  const connections = useRef(new Map<string, RoomConnection>())

  const writeEntries = useCallback((next: SharedMap) => {
    entriesRef.current = next
    saveShared(next)
    setEntries(next)
  }, [])

  const saveEntry = useCallback(
    (jarId: string, entry: SharedEntry) => {
      if (!entriesRef.current[jarId]) return
      writeEntries({ ...entriesRef.current, [jarId]: entry })
    },
    [writeEntries],
  )

  const forget = useCallback(
    (jarId: string) => {
      connections.current.get(jarId)?.stop()
      connections.current.delete(jarId)
      if (entriesRef.current[jarId]) {
        const { [jarId]: _gone, ...rest } = entriesRef.current
        void _gone
        writeEntries(rest)
      }
      setStatus(({ [jarId]: _s, ...rest }) => {
        void _s
        return rest
      })
      setMeta(({ [jarId]: _m, ...rest }) => {
        void _m
        return rest
      })
    },
    [writeEntries],
  )

  const onGone = useCallback(
    (jarId: string, why: GoneWhy) => {
      const jarName = stateRef.current.extra.jars.find((j) => j.id === jarId)?.name ?? ''
      forget(jarId)
      dispatch({ type: 'DROP_SHARED_JAR', jarId })
      setNotices((n) => [...n.filter((x) => x.jarId !== jarId), { jarId, jarName, why }])
    },
    [dispatch, forget],
  )

  /* Start a connection for every entry, stop the ones whose entry went. */
  const roomKey = Object.entries(entries)
    .map(([jarId, e]) => `${jarId}:${e.roomId}:${e.memberId}`)
    .sort()
    .join('|')
  useEffect(() => {
    const wanted = new Set(Object.keys(entriesRef.current))
    for (const [jarId, conn] of connections.current) {
      if (!wanted.has(jarId)) {
        conn.stop()
        connections.current.delete(jarId)
      }
    }
    for (const jarId of wanted) {
      if (connections.current.has(jarId)) continue
      const conn = new RoomConnection({
        transport,
        clock,
        entry: () => entriesRef.current[jarId],
        saveEntry: (e) => saveEntry(jarId, e),
        local: () => candiesOfJar(stateRef.current.tasks, stateRef.current.extra, jarId),
        apply: (upserts, removals, live) => {
          // Someone else's change: its candies' lid events stay silent, and a live change pops once.
          markQuiet([...upserts.map((c) => c.id), ...removals])
          dispatch({ type: 'APPLY_REMOTE', jarId, upserts, removals })
          if (live) playRef.current('pop')
        },
        onMeta: (m) => {
          setMeta((all) => ({ ...all, [jarId]: m }))
          if (m.name) dispatch({ type: 'SET_SHARED_NAME', jarId, name: m.name })
        },
        onStatus: (s) => setStatus((all) => ({ ...all, [jarId]: s })),
        onEvents: (events) => {
          for (const l of listeners.current) l(jarId, events)
        },
        onGone: (why) => onGone(jarId, why),
      })
      connections.current.set(jarId, conn)
      setStatus((all) => ({ ...all, [jarId]: conn.currentStatus }))
      conn.start()
    }
  }, [roomKey, restart, transport, clock, dispatch, saveEntry, onGone])

  useEffect(
    () => () => {
      for (const conn of connections.current.values()) conn.stop()
      connections.current.clear()
    },
    [],
  )

  /* Every change of the jars: track it, stamp new candies, and notice jars that went away. */
  useEffect(() => {
    for (const [jarId, entry] of Object.entries(entriesRef.current)) {
      const jar = state.extra.jars.find((j) => j.id === jarId)
      if (!jar?.shared) {
        // The jar was removed or replaced (an import, for example). Only this device forgets it:
        // a member also leaves the room, an owner never stops sharing by accident.
        if (entry.memberId !== entry.ownerId) {
          void transport.admin({ roomId: entry.roomId, memberId: entry.memberId, key: entry.memberKey, do: 'leave' })
        }
        forget(jarId)
        continue
      }
      const by = myRef(entry, me)
      if (by && needsStamp(state, jarId)) {
        dispatch({ type: 'STAMP_SHARED', jarId, by })
        continue // the stamped state comes right back here
      }
      connections.current.get(jarId)?.localChanged()
    }
  }, [state, me, dispatch, forget, transport])

  /* Back online, or back to the tab: try right away. */
  useEffect(() => {
    const wake = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      for (const conn of connections.current.values()) conn.wake()
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [])

  const setMe = useCallback((next: MemberInput) => {
    saveMe(next)
    setMeState(next)
  }, [])

  const adopt = useCallback(
    (jarId: string, entry: SharedEntry, m: RoomMeta) => {
      writeEntries({ ...entriesRef.current, [jarId]: entry })
      setMeta((all) => ({ ...all, [jarId]: m }))
    },
    [writeEntries],
  )

  const patchEntry = useCallback<SharedSync['patchEntry']>(
    (jarId, patch) => {
      const cur = entriesRef.current[jarId]
      if (cur) writeEntries({ ...entriesRef.current, [jarId]: { ...cur, ...patch } })
    },
    [writeEntries],
  )

  const patchMeta = useCallback<SharedSync['patchMeta']>((jarId, patch) => {
    setMeta((all) => (all[jarId] ? { ...all, [jarId]: { ...all[jarId]!, ...patch } } : all))
  }, [])

  const leave = useCallback<SharedSync['leave']>(
    async (jarId) => {
      const entry = entriesRef.current[jarId]
      if (!entry) return { ok: true }
      const owner = entry.memberId === entry.ownerId
      // Stop listening first: the room tells every socket "gone" when it is stopped or a member
      // leaves, and this device must not take its own request for a removal.
      connections.current.get(jarId)?.stop()
      connections.current.delete(jarId)
      const res = await transport.admin({ roomId: entry.roomId, memberId: entry.memberId, key: entry.memberKey, do: owner ? 'stop' : 'leave' })
      // Already out of the room counts as done.
      const done = res.ok || res.reason === 'forbidden' || res.reason === 'gone'
      if (owner && !done) {
        setRestart((n) => n + 1) // still shared: listen again
        return { ok: false, reason: res.ok ? 'error' : res.reason }
      }
      forget(jarId)
      dispatch(owner ? { type: 'UNSHARE_JAR', jarId } : { type: 'DROP_SHARED_JAR', jarId })
      return { ok: true }
    },
    [transport, forget, dispatch],
  )

  const leaveAll = useCallback<SharedSync['leaveAll']>(async () => {
    const all = Object.entries(entriesRef.current)
    for (const [jarId] of all) connections.current.get(jarId)?.stop()
    const asked = all.map(([, e]) => {
      if (!transport.online()) return Promise.resolve()
      const request = transport
        .admin({ roomId: e.roomId, memberId: e.memberId, key: e.memberKey, do: e.memberId === e.ownerId ? 'stop' : 'leave' })
        .then(() => undefined, () => undefined)
      const timeout = new Promise<void>((resolve) => void window.setTimeout(resolve, LEAVE_ALL_TIMEOUT_MS))
      return Promise.race([request, timeout])
    })
    await Promise.all(asked)
    for (const [jarId] of all) forget(jarId)
  }, [transport, forget])

  const dismissNotice = useCallback((jarId: string) => setNotices((n) => n.filter((x) => x.jarId !== jarId)), [])

  const subscribe = useCallback((l: EventListener) => {
    listeners.current.add(l)
    return () => {
      listeners.current.delete(l)
    }
  }, [])

  const value = useMemo<SharedSync>(
    () => ({ entries, status, meta, me, setMe, adopt, patchEntry, patchMeta, leave, leaveAll, notices, dismissNotice, subscribe, transport }),
    [entries, status, meta, me, setMe, adopt, patchEntry, patchMeta, leave, leaveAll, notices, dismissNotice, subscribe, transport],
  )
  return <SharedSyncContext.Provider value={value}>{children}</SharedSyncContext.Provider>
}

const NOOP_SYNC: SharedSync = {
  entries: {},
  status: {},
  meta: {},
  me: null,
  setMe: () => undefined,
  adopt: () => undefined,
  patchEntry: () => undefined,
  patchMeta: () => undefined,
  leave: async () => ({ ok: true }),
  leaveAll: async () => undefined,
  notices: [],
  dismissNotice: () => undefined,
  subscribe: () => () => undefined,
  transport: browserTransport,
}

/** The shared jar state. Outside a provider (some component tests) it is an empty, inert stand-in. */
export function useSharedSync(): SharedSync {
  return useContext(SharedSyncContext) ?? NOOP_SYNC
}
