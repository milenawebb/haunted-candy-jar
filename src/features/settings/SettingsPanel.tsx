import { useEffect, useId, useRef, useState } from 'react'
import { FormFrame } from '../forms/taskFormShared'
import { PRIVACY_PERSONAL, PRIVACY_SHARED } from '../shared/sharedCopy'
import { useSharedSync } from '../shared/SharedSyncProvider'
import { unlockAudio } from '../audio/audioContext'
import { DESK_CAP_MAX, DESK_CAP_MIN, isValidDeskCap } from '../desk/selectDesk'
import { joinData } from '../tasks/stateData'
import { useTaskStore } from '../tasks/taskStore'
import type { DataV2 } from '../jars/jarTypes'
import { updateBadge } from '../desk/badge'
import { deleteAllStoredData } from '../../utils/persistence'
import { IMPORT_ERROR, backupFilename, downloadJson, parseBackup, serializeData } from '../../utils/exportImport'
import '../help/Help.css'
import './SettingsPanel.css'

/** Shown above the download button, always. */
export const BACKUP_WARNING = 'This file has your people in it. Keep it somewhere safe.'
export const REPLACE_QUESTION = 'Replace everything in your jar with this backup?'
export const IMPORT_SUCCESS = 'Backup loaded. Your jar is back!'

/** Small gear, drawn in code. */
function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
      <g fill="currentColor">
        <rect x="10.5" y="1.5" width="3" height="4" rx="1" />
        <rect x="10.5" y="18.5" width="3" height="4" rx="1" />
        <rect x="1.5" y="10.5" width="4" height="3" rx="1" />
        <rect x="18.5" y="10.5" width="4" height="3" rx="1" />
        <rect x="10.5" y="1.5" width="3" height="4" rx="1" transform="rotate(45 12 12)" />
        <rect x="10.5" y="18.5" width="3" height="4" rx="1" transform="rotate(45 12 12)" />
        <rect x="1.5" y="10.5" width="4" height="3" rx="1" transform="rotate(45 12 12)" />
        <rect x="18.5" y="10.5" width="4" height="3" rx="1" transform="rotate(45 12 12)" />
        <path
          fillRule="evenodd"
          d="M12 4.8a7.2 7.2 0 1 0 0 14.4 7.2 7.2 0 0 0 0-14.4Zm0 4.2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"
        />
      </g>
    </svg>
  )
}

/** Icon-only button, top right next to the "?" button. */
export function SettingsButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="settings-button" aria-label="Settings" aria-haspopup="dialog" onClick={onClick}>
      <GearIcon />
    </button>
  )
}

export const DAILY_REACH_OUTS_HELP = 'The most people to show on your desk each day. The most overdue come first.'

/** Inline message for a Daily reach-outs value outside 1 to 20 (Req 5.3). */
export const DESK_CAP_ERROR = `Pick a whole number from ${DESK_CAP_MIN} to ${DESK_CAP_MAX}.`

/**
 * How many due people may wait on the desk. The field keeps what the user
 * types; only a whole number from 1 to 20 is saved, anything else shows an
 * inline message and leaves the saved cap alone.
 */
function DeskCapControl() {
  const { state, dispatch } = useTaskStore()
  const id = useId()
  const saved = state.extra.settings.deskCap
  const [draft, setDraft] = useState(String(saved))
  const [lastSaved, setLastSaved] = useState(saved)
  // An import or another tab can change the saved cap: follow it.
  if (lastSaved !== saved) {
    setLastSaved(saved)
    setDraft(String(saved))
  }
  const value = draft.trim() === '' ? NaN : Number(draft)
  const invalid = !isValidDeskCap(value)
  return (
    <section className="settings-panel__section" aria-label="Desk">
      <label htmlFor={`${id}-cap`} className="add-task-form__label">
        Daily reach-outs
      </label>
      <p id={`${id}-hint`} className="settings-panel__note">
        {DAILY_REACH_OUTS_HELP}
      </p>
      <input
        id={`${id}-cap`}
        type="number"
        inputMode="numeric"
        min={DESK_CAP_MIN}
        max={DESK_CAP_MAX}
        step={1}
        className="add-task-form__input add-task-form__input--number"
        value={draft}
        aria-invalid={invalid}
        aria-describedby={invalid ? `${id}-hint ${id}-error` : `${id}-hint`}
        onChange={(e) => {
          const next = e.target.value
          setDraft(next)
          const n = next.trim() === '' ? NaN : Number(next)
          if (isValidDeskCap(n)) dispatch({ type: 'SET_DESK_CAP', cap: n })
        }}
        onBlur={() => {
          if (invalid) setDraft(String(saved))
        }}
      />
      {invalid && (
        <p id={`${id}-error`} role="alert" className="add-task-form__error">
          {DESK_CAP_ERROR}
        </p>
      )}
    </section>
  )
}

export const SOUNDS_HINT = 'Soft spooky sounds for your own actions and for shared jar updates.'

/**
 * "Sounds": on by default, a choice to turn it off is saved on this device
 * (hcj_sound). A toggle button with aria-pressed, and the words On or Off so
 * color is never the only cue. Turning it on is a tap, so it also unlocks
 * audio for the browser.
 */
function SoundsControl() {
  const { state, dispatch } = useTaskStore()
  const headingId = useId()
  const hintId = useId()
  const on = state.soundEnabled
  return (
    <section className="settings-panel__section" aria-labelledby={headingId}>
      <h3 id={headingId} className="settings-panel__subheading">
        Sounds
      </h3>
      <button
        type="button"
        className={`add-task-form__btn${on ? '' : ' add-task-form__btn--ghost'} settings-panel__toggle`}
        aria-pressed={on}
        aria-describedby={hintId}
        onClick={() => {
          if (!on) unlockAudio()
          dispatch({ type: 'SET_SOUND', enabled: !on })
        }}
      >
        Sounds: {on ? 'On' : 'Off'}
      </button>
      <p id={hintId} className="settings-panel__note">
        {SOUNDS_HINT}
      </p>
    </section>
  )
}

export const DELETE_ALL_QUESTION = 'Send every candy, jar and note away for good?'
export const DELETE_ALL_DONE = 'Poof, all gone.'
export const DELETE_ALL_FAILED = 'Could not clear this browser. Try again.'
/**
 * "Delete all my data" (Req 12.6): a confirm step, then every saved key is
 * removed, the badge is cleared and the app resets to empty. The confirm step
 * sits inside the settings panel, so the panel's focus trap holds it. Focus
 * starts on the safe button.
 */
function DeleteAllControl() {
  const { dispatch } = useTaskStore()
  const headingId = useId()
  const keepRef = useRef<HTMLButtonElement>(null)
  const sync = useSharedSync()
  const [step, setStep] = useState<'idle' | 'confirm' | 'leaving' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (step === 'confirm') keepRef.current?.focus()
  }, [step])
  const clear = () => {
    if (!deleteAllStoredData()) {
      setStep('failed')
      return
    }
    updateBadge(0)
    dispatch({ type: 'RESET_ALL' })
    setStep('done')
  }
  const wipe = () => {
    // Shared jars first: leave every room (an owner stops sharing), best effort and never for long.
    if (Object.keys(sync.entries).length === 0) {
      clear()
      return
    }
    setStep('leaving')
    void sync.leaveAll().then(clear)
  }
  return (
    <section className="settings-panel__section" aria-labelledby={headingId}>
      <h3 id={headingId} className="settings-panel__subheading">
        Danger zone
      </h3>
      {step !== 'confirm' && (
        <button
          type="button"
          className="add-task-form__btn settings-panel__danger"
          onClick={() => setStep('confirm')}
        >
          Delete all my data
        </button>
      )}
      {step === 'confirm' && (
        <div className="settings-panel__confirm" role="group" aria-label="Confirm delete">
          <p className="settings-panel__note">{DELETE_ALL_QUESTION}</p>
          <div className="settings-panel__row">
            <button ref={keepRef} type="button" className="add-task-form__btn" onClick={() => setStep('idle')}>
              Keep my data
            </button>
            <button type="button" className="add-task-form__btn settings-panel__danger" onClick={wipe}>
              Delete it all
            </button>
          </div>
        </div>
      )}
      {step === 'leaving' && (
        <p role="status" className="settings-panel__note">
          Waving goodbye to shared jars...
        </p>
      )}
      {step === 'done' && (
        <p role="status" className="settings-panel__ok">
          {DELETE_ALL_DONE}
        </p>
      )}
      {step === 'failed' && (
        <p role="alert" className="settings-panel__error">
          {DELETE_ALL_FAILED}
        </p>
      )}
    </section>
  )
}
type ImportStep = { kind: 'idle' } | { kind: 'error' } | { kind: 'confirm'; data: DataV2 } | { kind: 'done' }

function Body({ onClose, headingId }: { onClose: () => void; headingId: string }) {
  const { state, dispatch } = useTaskStore()
  const fileId = useId()
  const fileRef = useRef<HTMLInputElement>(null)
  const replaceRef = useRef<HTMLButtonElement>(null)
  const [step, setStep] = useState<ImportStep>({ kind: 'idle' })

  useEffect(() => {
    if (step.kind === 'confirm') replaceRef.current?.focus()
  }, [step.kind])

  const saveBackup = () => {
    downloadJson(backupFilename(Date.now()), serializeData(joinData(state.tasks, state.extra)))
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      // Validate first. Nothing touches the store until the user confirms.
      setStep({ kind: 'confirm', data: parseBackup(await file.text()) })
    } catch {
      setStep({ kind: 'error' })
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  const replace = () => {
    if (step.kind !== 'confirm') return
    dispatch({ type: 'IMPORT_DATA', data: step.data })
    setStep({ kind: 'done' })
  }

  return (
    <div className="help-panel settings-panel">
      <h2 id={headingId} className="help-panel__heading">
        Settings
      </h2>
      <DeskCapControl />
      <SoundsControl />
      <section className="settings-panel__section" aria-labelledby={`${fileId}-backup`}>
        <h3 id={`${fileId}-backup`} className="settings-panel__subheading">
          Backup
        </h3>
        <p className="settings-panel__note">{BACKUP_WARNING}</p>
        <button type="button" className="add-task-form__btn" onClick={saveBackup}>
          Save a backup
        </button>
        <input
          ref={fileRef}
          id={fileId}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Backup file"
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
        {step.kind !== 'confirm' && (
          <button
            type="button"
            className="add-task-form__btn add-task-form__btn--ghost"
            onClick={() => {
              setStep({ kind: 'idle' })
              fileRef.current?.click()
            }}
          >
            Load a backup
          </button>
        )}
        {step.kind === 'confirm' && (
          <div className="settings-panel__confirm" role="group" aria-label="Confirm backup">
            <p className="settings-panel__note">{REPLACE_QUESTION}</p>
            <div className="settings-panel__row">
              <button ref={replaceRef} type="button" className="add-task-form__btn" onClick={replace}>
                Replace
              </button>
              <button
                type="button"
                className="add-task-form__btn add-task-form__btn--ghost"
                onClick={() => setStep({ kind: 'idle' })}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
        {step.kind === 'error' && (
          <p role="alert" className="settings-panel__error">
            {IMPORT_ERROR}
          </p>
        )}
        {step.kind === 'done' && (
          <p role="status" className="settings-panel__ok">
            {IMPORT_SUCCESS}
          </p>
        )}
      </section>
      <section className="settings-panel__section" aria-label="Privacy">
        <h3 className="settings-panel__subheading">Privacy</h3>
        <p className="settings-panel__note">{PRIVACY_PERSONAL}</p>
        <p className="settings-panel__note">{PRIVACY_SHARED}</p>
      </section>
      <DeleteAllControl />
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

/** Settings panel: modal on desktop, BottomSheet on mobile. Holds Daily reach-outs and the backup controls. */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <Body onClose={onClose} headingId={headingId} />}</FormFrame>
}
