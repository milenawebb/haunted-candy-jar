import { useEffect, useId, useRef, useState } from 'react'
import { FormFrame } from '../forms/taskFormShared'
import { joinData } from '../tasks/stateData'
import { useTaskStore } from '../tasks/taskStore'
import type { DataV2 } from '../jars/jarTypes'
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
      {/* Later tasks (desk cap, sound, haunt speed) add their controls to this panel. */}
      <h2 id={headingId} className="help-panel__heading">
        Settings
      </h2>
      <section className="settings-panel__section" aria-label="Backup">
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
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

/** Settings panel: modal on desktop, BottomSheet on mobile. Currently holds the backup controls only. */
export function SettingsPanel({ onClose }: { onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <Body onClose={onClose} headingId={headingId} />}</FormFrame>
}
