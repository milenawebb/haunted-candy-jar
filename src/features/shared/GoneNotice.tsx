import { FormFrame } from '../forms/taskFormShared'
import { useSharedSync, type GoneNotice as Notice } from './SharedSyncProvider'
import '../forms/AddTaskForm.css'
import '../help/Help.css'
import './SharedJarPanel.css'

/** One friendly sentence for a jar that left this device without the user asking. */
export function goneText(notice: Pick<Notice, 'jarName' | 'why'>): string {
  const name = notice.jarName || 'A shared jar'
  return notice.why === 'removed'
    ? `${name} had to go. The owner removed you, and the jar left this device.`
    : `${name} is not shared any more. The owner stopped sharing, and the jar left this device.`
}

function Body({ notice, headingId }: { notice: Notice; headingId: string }) {
  const { dismissNotice } = useSharedSync()
  return (
    <div className="help-panel shared-panel">
      <h2 id={headingId} className="help-panel__heading">
        {notice.why === 'removed' ? 'Out of the jar' : 'Sharing stopped'}
      </h2>
      <p className="shared-panel__text" role="status">
        {goneText(notice)}
      </p>
      <div className="help-panel__actions">
        <button type="button" className="add-task-form__btn" onClick={() => dismissNotice(notice.jarId)}>
          OK
        </button>
      </div>
    </div>
  )
}

/**
 * Says so when a shared jar left this device because the owner removed this
 * member or stopped sharing. One notice at a time, in a focus-trapped dialog.
 *
 * Validates: Requirements 6.3, 6.4
 */
export function GoneNotices() {
  const { notices, dismissNotice } = useSharedSync()
  const first = notices[0]
  if (!first) return null
  return (
    <FormFrame key={first.jarId} onClose={() => dismissNotice(first.jarId)}>
      {(headingId) => <Body notice={first} headingId={headingId} />}
    </FormFrame>
  )
}
