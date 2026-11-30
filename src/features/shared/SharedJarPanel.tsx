import { useState } from 'react'
import { CANDIES_MAX, JAR_NAME_MAX, MemberInputSchema } from '../../../worker/shared/protocol'
import { FormFrame } from '../forms/taskFormShared'
import { joinData } from '../tasks/stateData'
import { useTaskStore } from '../tasks/taskStore'
import { SAMPLE_MEMBERS } from '../people/sampleShared'
import { Bubble } from './Bubble'
import { IdentityFields } from './IdentityFields'
import { QrCode } from './QrCode'
import { FAILURE_COPY, type ApiFailure } from './sharedApi'
import { useSharedSync } from './SharedSyncProvider'
import { newEntry } from './sharedStorage'
import { MEMBER_COLORS, inviteLink, type MemberColor } from './sharedTypes'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './SharedJarPanel.css'

type Confirm = { kind: 'stop' } | { kind: 'leave' } | { kind: 'remove'; id: string; name: string }

function Body({ jarId, headingId, onClose }: { jarId: string; headingId: string; onClose: () => void }) {
  const { state, dispatch } = useTaskStore()
  const sync = useSharedSync()
  const jar = state.extra.jars.find((j) => j.id === jarId)
  const entry = sync.entries[jarId]
  const meta = sync.meta[jarId]
  const [name, setName] = useState(sync.me?.name ?? '')
  const [color, setColor] = useState<MemberColor>(sync.me?.color ?? 'grape')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [confirm, setConfirm] = useState<Confirm | null>(null)
  const [newName, setNewName] = useState(meta?.name ?? jar?.name ?? '')

  if (!jar) return null
  // The sample jar looks shared but has no room: nothing to share, leave or stop.
  if (jar.shared?.sample) {
    return (
      <div className="help-panel shared-panel">
        <h2 id={headingId} className="help-panel__heading">
          {jar.name}
        </h2>
        <p className="shared-panel__text">This is a sample shared jar. It never leaves your device. Start your own jar to share a real one.</p>
        <ul className="shared-panel__members">
          {SAMPLE_MEMBERS.map((m) => (
            <li key={m.id} className="shared-panel__member">
              <Bubble member={m} />
              <span className="shared-panel__member-name">
                {m.name} <span className="shared-panel__tag">({MEMBER_COLORS[m.color].label})</span>
              </span>
            </li>
          ))}
        </ul>
        <div className="help-panel__actions">
          <button type="button" className="add-task-form__btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    )
  }
  const shared = !!jar.shared && !!entry
  const fail = (reason: ApiFailure) => setError(FAILURE_COPY[reason])

  const share = async () => {
    const member = MemberInputSchema.safeParse({ name, color })
    if (!member.success) {
      setError('Pick a first name (up to 20 letters).')
      return
    }
    if (joinData(state.tasks, state.extra).candies.filter((c) => c.jarId === jarId).length > CANDIES_MAX) {
      fail('too_big')
      return
    }
    setBusy(true)
    setError(null)
    const res = await sync.transport.create({ name: jar.name.slice(0, JAR_NAME_MAX), member: member.data, ops: [] })
    setBusy(false)
    if (!res.ok) {
      fail(res.reason)
      return
    }
    const d = res.data
    sync.setMe(member.data)
    const by = { id: d.memberId, name: member.data.name, color: member.data.color }
    dispatch({ type: 'MARK_SHARED', jarId, roomId: d.roomId, by })
    sync.adopt(
      jarId,
      newEntry({ roomId: d.roomId, memberId: d.memberId, memberKey: d.key, ownerId: d.ownerId, members: d.members, linkToken: d.token, now: Date.now() }),
      { name: d.name, ownerId: d.ownerId, members: d.members, online: d.online },
    )
  }

  if (!shared || !entry) {
    return (
      <div className="help-panel shared-panel">
        <h2 id={headingId} className="help-panel__heading">
          Share {jar.name}
        </h2>
        <p className="shared-panel__text">
          Friends who open your link can see and add candies. A shared jar is stored on Cloudflare so everyone sees it. Your other jars stay on this device.
        </p>
        {!sync.me && <IdentityFields name={name} color={color} onName={setName} onColor={setColor} />}
        {sync.me && (
          <p className="shared-panel__text">
            You will be <strong>{sync.me.name}</strong> ({MEMBER_COLORS[sync.me.color].label}).
          </p>
        )}
        {error && (
          <p role="alert" className="add-task-form__error">
            {error}
          </p>
        )}
        <div className="help-panel__actions">
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
            Not now
          </button>
          <button type="button" className="add-task-form__btn" disabled={busy} onClick={() => void share()}>
            {busy ? 'Sharing...' : 'Share this jar'}
          </button>
        </div>
      </div>
    )
  }

  const owner = entry.memberId === entry.ownerId
  const members = meta?.members ?? entry.members
  const online = new Set(meta?.online ?? [])
  const link = entry.linkToken ? inviteLink(window.location.origin, entry.roomId, entry.linkToken) : null
  const creds = { roomId: entry.roomId, memberId: entry.memberId, key: entry.memberKey }

  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link)
      setNote('Link copied.')
    } catch {
      setNote('Select the link and copy it.')
    }
  }
  const rotate = async () => {
    setBusy(true)
    setError(null)
    const res = await sync.transport.admin({ ...creds, do: 'rotate' })
    setBusy(false)
    if (!res.ok) return fail(res.reason)
    if (res.data.token) sync.patchEntry(jarId, { linkToken: res.data.token })
    setNote('New link ready. The old one no longer works.')
  }
  const rename = async () => {
    const value = newName.trim()
    if (!value || value === (meta?.name ?? jar.name)) return
    setBusy(true)
    setError(null)
    const res = await sync.transport.admin({ ...creds, do: 'rename', name: value.slice(0, JAR_NAME_MAX) })
    setBusy(false)
    if (!res.ok) return fail(res.reason)
    dispatch({ type: 'SET_SHARED_NAME', jarId, name: value.slice(0, JAR_NAME_MAX) })
    sync.patchMeta(jarId, { name: value.slice(0, JAR_NAME_MAX) })
    setNote('Renamed.')
  }
  const remove = async (id: string) => {
    setBusy(true)
    setError(null)
    const res = await sync.transport.admin({ ...creds, do: 'remove', target: id })
    setBusy(false)
    setConfirm(null)
    if (!res.ok) return fail(res.reason)
    sync.patchMeta(jarId, { members: members.filter((m) => m.id !== id) })
    setNote('Removed.')
  }
  const leave = async () => {
    setBusy(true)
    setError(null)
    const res = await sync.leave(jarId)
    setBusy(false)
    setConfirm(null)
    if (!res.ok) return fail(res.reason)
    onClose()
  }

  return (
    <div className="help-panel shared-panel">
      <h2 id={headingId} className="help-panel__heading">
        {meta?.name || jar.name}
      </h2>
      <p className="shared-panel__text">{owner ? 'You shared this jar.' : 'You are a member of this jar.'}</p>

      {owner && link && (
        <section className="shared-panel__section" aria-label="Invite">
          <label htmlFor={`${jarId}-link`} className="add-task-form__label">
            Invite link
          </label>
          <input id={`${jarId}-link`} className="add-task-form__input shared-panel__link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <QrCode text={link} />
          <div className="shared-panel__row">
            <button type="button" className="add-task-form__btn" onClick={() => void copy()}>
              Copy
            </button>
            <button type="button" className="add-task-form__btn add-task-form__btn--ghost" disabled={busy} onClick={() => void rotate()}>
              Make a new link
            </button>
          </div>
        </section>
      )}

      <section className="shared-panel__section" aria-label="Members">
        <h3 className="shared-panel__sub">Members</h3>
        <ul className="shared-panel__members">
          {members.map((m) => (
            <li key={m.id} className="shared-panel__member">
              <Bubble member={m} />
              <span className="shared-panel__member-name">
                {m.name} <span className="shared-panel__tag">({MEMBER_COLORS[m.color].label})</span>
                {m.id === entry.memberId && <span className="shared-panel__tag"> you</span>}
                {m.id === entry.ownerId && <span className="shared-panel__tag"> owner</span>}
                {online.has(m.id) && <span className="shared-panel__online"> online</span>}
              </span>
              {owner && m.id !== entry.memberId && (
                <button
                  type="button"
                  className="add-task-form__btn add-task-form__btn--ghost shared-panel__small"
                  aria-label={`Remove ${m.name}`}
                  disabled={busy}
                  onClick={() => setConfirm({ kind: 'remove', id: m.id, name: m.name })}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      {owner && (
        <section className="shared-panel__section" aria-label="Rename">
          <label htmlFor={`${jarId}-rename`} className="add-task-form__label">
            Jar name
          </label>
          <div className="add-task-form__row">
            <input
              id={`${jarId}-rename`}
              className="add-task-form__input"
              value={newName}
              maxLength={JAR_NAME_MAX}
              onChange={(e) => setNewName(e.target.value)}
            />
            <button type="button" className="add-task-form__btn add-task-form__btn--ghost" disabled={busy} onClick={() => void rename()}>
              Rename
            </button>
          </div>
        </section>
      )}

      {confirm && (
        <div role="alertdialog" aria-label="Are you sure?" className="shared-panel__confirm">
          <p className="shared-panel__text">
            {confirm.kind === 'stop' && 'Stop sharing? Others lose this jar. Your candies stay with you.'}
            {confirm.kind === 'leave' && 'Leave this jar? It leaves this device, and the others keep it.'}
            {confirm.kind === 'remove' && `Remove ${confirm.name}? They lose this jar.`}
          </p>
          <div className="shared-panel__row">
            <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => setConfirm(null)}>
              Keep
            </button>
            <button
              type="button"
              className="add-task-form__btn"
              disabled={busy}
              onClick={() => void (confirm.kind === 'remove' ? remove(confirm.id) : leave())}
            >
              {confirm.kind === 'stop' ? 'Stop sharing' : confirm.kind === 'leave' ? 'Leave' : 'Remove'}
            </button>
          </div>
        </div>
      )}

      <p role="status" className="shared-panel__note">
        {note}
      </p>
      {error && (
        <p role="alert" className="add-task-form__error">
          {error}
        </p>
      )}
      <div className="help-panel__actions">
        {owner ? (
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => setConfirm({ kind: 'stop' })}>
            Stop sharing
          </button>
        ) : (
          <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => setConfirm({ kind: 'leave' })}>
            Leave this jar
          </button>
        )}
        <button type="button" className="add-task-form__btn" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  )
}

/**
 * Share a jar, show its invite link and QR code, and manage its members.
 * Owner-only controls (new link, rename, remove, stop) are not rendered for
 * other members. Modal on desktop, bottom sheet on mobile, both focus-trapped.
 *
 * Validates: Requirements 1.1 to 1.4, 1.6, 1.7, 6.1, 6.2, 6.5, 6.7
 */
export function SharedJarPanel({ jarId, onClose }: { jarId: string; onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <Body jarId={jarId} headingId={headingId} onClose={onClose} />}</FormFrame>
}
