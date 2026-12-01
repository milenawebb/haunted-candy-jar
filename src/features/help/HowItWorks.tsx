import { MonsterShape } from '../candy/MonsterShape'
import { FormFrame } from '../forms/taskFormShared'
import { DECAY_STAGE_ORDER, type DecayStage } from '../tasks/taskTypes'
import { SHARING_LINES } from '../shared/sharedCopy'
import './Help.css'

/** When each stage happens (matches decayFunction.ts: due date path, then age path). */
export const STAGE_LINES: Record<DecayStage, string> = {
  Fresh: 'Due in more than 2 days, or added under 3 days ago.',
  Dull: 'Due within 2 days, or 3 to 7 days old.',
  Spooky: 'Due within a day, or 7 to 14 days old.',
  Haunted: 'Due within 2 hours or up to a day late, or 14 to 21 days old.',
  Cursed: 'More than a day late, or 21 days old or more.',
}

export const ESCAPE_LINE = 'Cursed candies escape the jar and wait on your desk until you deal with them.'

/** Persons, the Desk, Reached out, Jars and the Shelf, in short. */
export const PEOPLE_LINES = [
  'People are candies too. Each has a check-in rhythm, like every 2 weeks, and fades when you stay quiet.',
  'The Desk: Haunted and Cursed people (and up to 3 Cursed tasks) escape onto the desk. Call, text or email from there, or tap Not today.',
  'The desk follows the jar you are looking at. All jars shows everything due, and one jar shows only its own. The app badge always counts them all.',
  'Reached out: hold a person, or use the menu, to log it. They turn Fresh again and never shatter.',
  'Jars: switch between jars at the top, and make your own in Manage jars.',
  'The Shelf: a list of every candy you can search, sort and filter.',
]
/** One line about Focus mode. */
export const FOCUS_LINE =
  'Focus: tap a task and pick Focus. It sits by a candle that burns for 25 minutes. Pause, stop, or crack it when the time is up.'
/** One line about the Sounds setting. */
export const SOUNDS_LINE = 'Sounds: turn them on in Settings for soft creaks, cracks and chimes. They are off until you do.'
export const GESTURES = [
  FOCUS_LINE,
  SOUNDS_LINE,
  'Tap a candy for options.',
  'Press and hold a candy to complete it.',
  'Drag desk candies to move them.',
  'Undo after completing or deleting.',
]

/** Tiny wrapped candy used as the list marker: orange body, twisted wrapper ends. */
function CandyBullet() {
  return (
    <svg className="help-gestures__candy" viewBox="0 0 20 14" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M5 7 L1 3 L1 11 Z M15 7 L19 3 L19 11 Z" fill="#ffd9a0" stroke="#c85a00" strokeWidth="0.8" strokeLinejoin="round" />
      <ellipse cx="10" cy="7" rx="6" ry="5" fill="#ffaa44" stroke="#c85a00" strokeWidth="1" />
      <path d="M7 5 Q8.5 3.6 10.5 4" fill="none" stroke="#fff" strokeOpacity="0.7" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  )
}

function PanelBody({ onClose, onShowIntro, headingId }: { onClose: () => void; onShowIntro: () => void; headingId: string }) {
  return (
    <div className="help-panel">
      <h2 id={headingId} className="help-panel__heading">
        How it works
      </h2>
      <div className="help-scroll">
        <ul className="help-stages">
          {DECAY_STAGE_ORDER.map((stage) => (
            <li key={stage} data-testid="help-stage">
              <MonsterShape kind="pumpkin" decayStage={stage} size={40} />
              <span>
                <strong>{stage}</strong>
                <br />
                {STAGE_LINES[stage]}
              </span>
            </li>
          ))}
        </ul>
        <p className="help-panel__note">{ESCAPE_LINE}</p>
        <ul className="help-gestures" aria-label="People, the Desk, Jars and the Shelf">
          {PEOPLE_LINES.map((line) => (
            <li key={line}>
              <CandyBullet />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <ul className="help-gestures" aria-label="Sharing and privacy">
          {SHARING_LINES.map((line) => (
            <li key={line}>
              <CandyBullet />
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <ul className="help-gestures">
          {GESTURES.map((line) => (
            <li key={line}>
              <CandyBullet />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="help-panel__actions">
        <button type="button" className="help-link" onClick={onShowIntro}>
          Show the intro again
        </button>
        <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  )
}

/** The "How it works" panel: modal on desktop, BottomSheet on mobile. */
export function HowItWorks({ onClose, onShowIntro }: { onClose: () => void; onShowIntro: () => void }) {
  return (
    <FormFrame onClose={onClose}>
      {(headingId) => <PanelBody onClose={onClose} onShowIntro={onShowIntro} headingId={headingId} />}
    </FormFrame>
  )
}
