import { useEffect, useState } from 'react'
import { MemberInputSchema } from '../../../worker/shared/protocol'
import { generateId } from '../../utils/idGen'
import { FormFrame } from '../forms/taskFormShared'
import { useTaskStore } from '../tasks/taskStore'
import { IdentityFields } from './IdentityFields'
import { FAILURE_COPY, type ApiFailure } from './sharedApi'
import { useSharedSync } from './SharedSyncProvider'
import { newEntry } from './sharedStorage'
import { MEMBER_COLORS, parseInviteHash, type MemberColor } from './sharedTypes'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './SharedJarPanel.css'

/** What an opened invite link holds. `bad` is a `#join=` that does not look like an invite. */
export type Invite = { roomId: string; token: string } | 'bad'

function Body({ invite, headingId, onClose }: { invite: Invite; headingId: string; onClose: () => void }) {
  const { state, dispatch } = useTaskStore()
  const sync = useSharedSync()
  const [name, setName] = useState('')
  const [color, setColor] = useState<MemberColor>('pumpkin')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(invite === 'bad' ? FAILURE_COPY.forbidden : null)

  // Already a member of this room on this device: just show the jar.
  const knownJarId =
    invite === 'bad'
      ? undefined
      : Object.entries(sync.entries).find(([, e]) => e.roomId === invite.roomId)?.[0] ??
        state.extra.jars.find((j) => j.shared?.roomId === invite.roomId)?.id
  useEffect(() => {
    if (!knownJarId) return
    dispatch({ type: 'SET_ACTIVE_JAR', id: knownJarId })
    onClose()
  }, [knownJarId, dispatch, onClose])
  if (knownJarId) return null

  const fail = (reason: ApiFailure) => setError(FAILURE_COPY[reason])

  const join = async () => {
    if (invite === 'bad') return
    const member = MemberInputSchema.safeParse(sync.me ?? { name, color })
    if (!member.success) {
      setError('Pick a first name (up to 20 letters).')
      return
    }
    setBusy(true)
    setError(null)
    const res = await sync.transport.join({ roomId: invite.roomId, token: invite.token, member: member.data })
    setBusy(false)
    if (!res.ok) return fail(res.reason)
    const d = res.data
    const jarId = `jar-${generateId()}`
    sync.setMe(member.data)
    dispatch({ type: 'ADD_SHARED_JAR', id: jarId, name: d.name, roomId: invite.roomId })
    sync.adopt(
      jarId,
      newEntry({ roomId: invite.roomId, memberId: d.memberId, memberKey: d.key, ownerId: d.ownerId, members: d.members, now: Date.now() }),
      { name: d.name, ownerId: d.ownerId, members: d.members, online: d.online },
    )
    onClose()
  }

  return (
    <div className="help-panel shared-panel">
      <h2 id={headingId} className="help-panel__heading">
        Join a jar
      </h2>
      {invite !== 'bad' && (
        <p className="shared-panel__text">
          A friend shared a jar with you. It is stored on Cloudflare so you can all see it. Your own jars stay on this device.
        </p>
      )}
      {invite !== 'bad' && !sync.me && <IdentityFields name={name} color={color} onName={setName} onColor={setColor} />}
      {invite !== 'bad' && sync.me && (
        <p className="shared-panel__text">
          You will join as <strong>{sync.me.name}</strong> ({MEMBER_COLORS[sync.me.color].label}).
        </p>
      )}
      {error && (
        <p role="alert" className="add-task-form__error">
          {error}
        </p>
      )}
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          {invite === 'bad' || error ? 'Close' : 'Not now'}
        </button>
        {invite !== 'bad' && (
          <button type="button" className="add-task-form__btn" disabled={busy} onClick={() => void join()}>
            {busy ? 'Joining...' : 'Join jar'}
          </button>
        )}
      </div>
    </div>
  )
}

/** Asks for a first name and a color (once per device), then joins the room from an invite link. */
export function JoinDialog({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <Body invite={invite} headingId={headingId} onClose={onClose} />}</FormFrame>
}

/**
 * Watches the address bar for `#join=<room>.<token>`. The fragment is removed
 * right away so the secret does not stay in the address bar or the history.
 *
 * Validates: Requirement 2.1
 */
export function JoinHost() {
  const [invite, setInvite] = useState<Invite | null>(null)
  useEffect(() => {
    const read = () => {
      const hash = window.location.hash
      if (!hash.startsWith('#join=')) return
      const parsed = parseInviteHash(hash)
      setInvite(parsed ?? 'bad')
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [])
  if (!invite) return null
  return <JoinDialog invite={invite} onClose={() => setInvite(null)} />
}
