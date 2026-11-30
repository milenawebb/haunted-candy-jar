import fc from 'fast-check'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACTIVITY_TOAST_MAX, ACTIVITY_TOAST_MS, ActivityToast } from '../../src/features/shared/ActivityToast'
import { ReconnectBadge, isReconnecting } from '../../src/features/shared/ReconnectBadge'
import type { IncomingEvent } from '../../src/features/shared/sharedDiff'
import type { ConnStatus, RoomMeta } from '../../src/features/shared/sharedEngine'
import { eventText, joinedText, newMembers, textsFor } from '../../src/features/shared/sharedToasts'
import { SharedSyncContext, type EventListener, type SharedSync } from '../../src/features/shared/SharedSyncProvider'
import { browserTransport } from '../../src/features/shared/sharedApi'
import type { SharedEntry } from '../../src/features/shared/sharedStorage'
import type { MemberRef } from '../../src/features/shared/sharedTypes'
import { TaskStoreProvider } from '../../src/features/tasks/taskStore'
import { AnnounceProvider } from '../../src/features/undo/announce'
import { UndoToast } from '../../src/features/undo/UndoToast'

/** Shared jars: activity toasts and the Reconnecting badge. Validates: Requirements 4.4, 4.5, 5.1 */
const JAR = 'jar-todos'
const mia: MemberRef = { id: 'm-mia', name: 'Mia', color: 'grape' }
const leo: MemberRef = { id: 'm-leo', name: 'Leo', color: 'slime' }
const zed: MemberRef = { id: 'm-zed', name: 'Zed', color: 'ember' }

describe('toast text', () => {
  it('Validates: Requirement 4.4 (the exact sentences)', () => {
    expect(eventText('Mia', { k: 'reached', name: 'Nana' })).toBe('Mia reached out to Nana 👻')
    expect(eventText('Mia', { k: 'done', title: 'Trash' })).toBe('Mia finished Trash 👻')
    expect(joinedText('Leo', 'Family chores')).toBe('Leo joined Family chores 👻')
  })

  it('names the actor from the member list, and says Someone for a member who has left', () => {
    const events: IncomingEvent[] = [
      { actorId: leo.id, at: 5, event: { k: 'done', title: 'Dishes' } },
      { actorId: 'gone', at: 6, event: { k: 'reached', name: 'Nana' } },
    ]
    expect(textsFor(events, [mia, leo]).map((t) => t.text)).toEqual(['Leo finished Dishes 👻', 'Someone reached out to Nana 👻'])
  })

  it('gives the same change the same key, and different changes different keys', () => {
    const e: IncomingEvent = { actorId: leo.id, at: 5, event: { k: 'done', title: 'Dishes' } }
    expect(textsFor([e], [leo])[0]!.key).toBe(textsFor([{ ...e }], [leo])[0]!.key)
    expect(textsFor([e], [leo])[0]!.key).not.toBe(textsFor([{ ...e, at: 6 }], [leo])[0]!.key)
  })

  it('newMembers finds only members that are new, never this device', () => {
    const member = fc.record({ id: fc.stringMatching(/^[a-z]{1,4}$/), name: fc.constant('X'), color: fc.constant('grape' as const) })
    fc.assert(
      fc.property(fc.uniqueArray(member, { selector: (m) => m.id }), fc.uniqueArray(member, { selector: (m) => m.id }), fc.stringMatching(/^[a-z]{1,4}$/), (prev, next, me) => {
        const found = newMembers(prev, next, me)
        for (const m of found) {
          expect(prev.some((p) => p.id === m.id)).toBe(false)
          expect(m.id).not.toBe(me)
        }
        expect(found.length).toBe(next.filter((m) => !prev.some((p) => p.id === m.id) && m.id !== me).length)
      }),
      { numRuns: 100 },
    )
  })
})

function entry(memberId: string, members = [mia, leo]): SharedEntry {
  return { roomId: 'R'.repeat(22), memberId, memberKey: 'k'.repeat(16), seq: 0, synced: {}, pending: {}, members, ownerId: mia.id, joinedAt: 1 }
}

/** A stand-in for the sync layer that tests can drive. */
function harness(first: { members?: MemberRef[]; status?: ConnStatus } = {}) {
  const listeners = new Set<EventListener>()
  const make = (members: MemberRef[], status: ConnStatus): SharedSync => ({
    entries: { [JAR]: entry(mia.id, members) },
    status: { [JAR]: status },
    meta: { [JAR]: { name: 'Family chores', ownerId: mia.id, members, online: [] } satisfies RoomMeta },
    me: { name: 'Mia', color: 'grape' },
    setMe: () => undefined,
    adopt: () => undefined,
    patchEntry: () => undefined,
    patchMeta: () => undefined,
    leave: async () => ({ ok: true }),
    leaveAll: async () => undefined,
    notices: [],
    dismissNotice: () => undefined,
    subscribe: (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    transport: browserTransport,
  })
  let value = make(first.members ?? [mia, leo], first.status ?? 'polling')
  const tree = () => (
    <TaskStoreProvider>
      <AnnounceProvider>
        <SharedSyncContext.Provider value={value}>
          <UndoToast />
          <ActivityToast />
          <ReconnectBadge />
        </SharedSyncContext.Provider>
      </AnnounceProvider>
    </TaskStoreProvider>
  )
  const view = render(tree())
  return {
    emit: (events: IncomingEvent[]) => act(() => listeners.forEach((l) => l(JAR, events))),
    set: (members: MemberRef[], status: ConnStatus) => {
      value = make(members, status)
      view.rerender(tree())
    },
    listeners,
    unmount: () => view.unmount(),
  }
}
const texts = () => screen.queryAllByTestId('activity-toast').map((t) => t.textContent?.replace(/Dismiss.*$/, '').trim())

describe('ActivityToast', () => {
  beforeEach(() => {
    window.localStorage.clear()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  it('Validates: Requirements 4.4, 4.5 (shows the sentence, and the polite live region says it too)', () => {
    const h = harness()
    expect(texts()).toEqual([])
    h.emit([{ actorId: leo.id, at: 10, event: { k: 'reached', name: 'Nana' } }])
    expect(texts()).toEqual(['Leo reached out to Nana 👻'])
    expect(screen.getByTestId('announce')).toHaveTextContent('Leo reached out to Nana 👻')
    expect(document.querySelector('.undo-toast-region')).toHaveAttribute('aria-live', 'polite')
  })

  it('never shows the same change twice', () => {
    const h = harness()
    const e: IncomingEvent = { actorId: leo.id, at: 10, event: { k: 'done', title: 'Trash' } }
    h.emit([e])
    h.emit([{ ...e }])
    expect(texts()).toEqual(['Leo finished Trash 👻'])
  })

  it('goes away after a few seconds, and can be dismissed', () => {
    const h = harness()
    h.emit([{ actorId: leo.id, at: 10, event: { k: 'done', title: 'Trash' } }])
    act(() => void vi.advanceTimersByTime(ACTIVITY_TOAST_MS + 10))
    expect(texts()).toEqual([])
    h.emit([{ actorId: leo.id, at: 11, event: { k: 'done', title: 'Dishes' } }])
    fireEvent.click(screen.getByRole('button', { name: /^Dismiss: Leo finished Dishes/ }))
    expect(texts()).toEqual([])
  })

  it('keeps at most three on screen', () => {
    const h = harness()
    h.emit([1, 2, 3, 4, 5].map((n) => ({ actorId: leo.id, at: n, event: { k: 'done' as const, title: `T${n}` } })))
    expect(texts()).toHaveLength(ACTIVITY_TOAST_MAX)
    expect(texts()[ACTIVITY_TOAST_MAX - 1]).toContain('T5')
  })

  it('Validates: Requirement 4.4 (a member who joins is announced once the list is up to date)', () => {
    const h = harness({ members: [mia, leo], status: 'polling' })
    expect(texts()).toEqual([])
    h.set([mia, leo, zed], 'polling')
    expect(texts()).toEqual(['Zed joined Family chores 👻'])
    // Same list again: nothing new.
    h.set([mia, leo, zed], 'live')
    expect(texts()).toEqual(['Zed joined Family chores 👻'])
  })

  it('Validates: Requirement 4.5 (members seen while still catching up, or back from offline, are not news)', () => {
    const h = harness({ members: [mia, leo], status: 'connecting' })
    h.set([mia, leo, zed], 'connecting')
    expect(texts()).toEqual([])
    h.set([mia, leo, zed], 'polling')
    expect(texts()).toEqual([])
    const g = harness({ members: [mia], status: 'offline' })
    g.set([mia, leo], 'offline')
    expect(screen.queryAllByTestId('activity-toast').some((t) => t.textContent?.includes('Leo joined'))).toBe(false)
  })

  it('never announces this device joining its own jar', () => {
    const h = harness({ members: [mia], status: 'polling' })
    h.set([mia], 'polling')
    expect(texts()).toEqual([])
  })

  it('stops listening when it unmounts', () => {
    const h = harness()
    expect(h.listeners.size).toBe(1)
    h.unmount()
    expect(h.listeners.size).toBe(0)
  })
})

describe('ReconnectBadge', () => {
  it('Validates: Requirement 5.1 (shows only while a shared jar is offline, with words)', () => {
    expect(isReconnecting({ a: 'offline' }, ['a'])).toBe(true)
    expect(isReconnecting({ a: 'live', b: 'polling' }, ['a', 'b'])).toBe(false)
    expect(isReconnecting({ a: 'connecting' }, ['a'])).toBe(false)
    expect(isReconnecting({ a: 'offline' }, [])).toBe(false)
    const h = harness({ status: 'polling' })
    expect(screen.queryByTestId('reconnect-badge')).toBeNull()
    h.set([mia, leo], 'offline')
    expect(screen.getByTestId('reconnect-badge')).toHaveTextContent('Reconnecting...')
    h.set([mia, leo], 'live')
    expect(screen.queryByTestId('reconnect-badge')).toBeNull()
  })
})
