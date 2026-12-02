import { useState, type ReactNode } from 'react'
import { MonsterShape } from '../candy/MonsterShape'
import { FormFrame } from '../forms/taskFormShared'
import { SAMPLES_CLEARED } from '../people/StartOwnJar'
import { useTaskStore } from '../tasks/taskStore'
import { DECAY_STAGE_ORDER } from '../tasks/taskTypes'
import { useAnnounce } from '../undo/announce'
import { INTRO_SHARE_TEXT } from '../shared/sharedCopy'
import './Help.css'

/** The three first-visit cards. The text is the exact copy. */
export const INTRO_CARDS: readonly { text: string; art: () => ReactNode }[] = [
  {
    text: 'Every client, friend and task is a candy in your jar.',
    art: () => <MonsterShape kind="pumpkin" decayStage="Fresh" size={72} />,
  },
  {
    text: 'Ignore a task or forget to keep in touch and it rots: Fresh, Dull, Spooky, Haunted, Cursed.',
    art: () => (
      <ul className="help-stages help-stages--small" aria-hidden="true">
        {DECAY_STAGE_ORDER.map((stage) => (
          <li key={stage}>
            <MonsterShape kind="pumpkin" decayStage={stage} size={40} />
            <span>{stage}</span>
          </li>
        ))}
      </ul>
    ),
  },
  {
    text: 'Haunted and Cursed people and tasks escape onto your desk. Tap a candy for options. Hold a task to crack it open, or hold a person to say you reached out.',
    art: () => <MonsterShape kind="pumpkin" decayStage="Cursed" size={72} />,
  },
  {
    text: 'Keep candies in separate jars, and find any of them on the Shelf.',
    art: () => <MonsterShape kind="bat" decayStage="Fresh" size={72} />,
  },
  {
    text: INTRO_SHARE_TEXT,
    art: () => <MonsterShape kind="frankenstein" decayStage="Fresh" size={72} />,
  },
]

/** Extra last card while the sample jar is showing (Req 9.5). */
export const SAMPLE_CARD_TEXT =
  'This is a sample jar full of pretend people. Poke around, then tap Start my own jar when you are ready.'

function IntroBody({ onClose, headingId }: { onClose: () => void; headingId: string }) {
  const { state, dispatch } = useTaskStore()
  const { announce } = useAnnounce()
  const [step, setStep] = useState(0)
  // Decided once when the intro opens, so the card list never shifts under the user.
  const [withSample] = useState(
    () => state.tasks.some((t) => t.isSample) || state.extra.persons.some((p) => p.isSample),
  )
  const cards = withSample
    ? [...INTRO_CARDS, { text: SAMPLE_CARD_TEXT, art: () => <MonsterShape kind="vampire" decayStage="Fresh" size={72} /> }]
    : INTRO_CARDS
  const last = step === cards.length - 1
  const card = cards[step]!
  const startOwn = () => {
    dispatch({ type: 'CLEAR_SAMPLES' })
    announce(SAMPLES_CLEARED)
    onClose()
  }
  return (
    <div className="help-panel help-intro">
      <h2 id={headingId} className="help-panel__heading">
        Welcome to the jar
      </h2>
      <div className="help-intro__art">{card.art()}</div>
      <p className="help-intro__text">{card.text}</p>
      <div className="help-intro__steps">
        <span aria-live="polite">{`${step + 1} of ${cards.length}`}</span>
        <span className="help-dots" aria-hidden="true">
          {cards.map((_, i) => (
            <span key={i} className={i === step ? 'help-dot help-dot--on' : 'help-dot'} />
          ))}
        </span>
      </div>
      <div className="help-intro__actions">
        <button type="button" className="help-link" onClick={onClose}>
          Skip
        </button>
        <div className="help-intro__nav">
          {step > 0 && (
            <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={() => setStep(step - 1)}>
              Back
            </button>
          )}
          {last && withSample ? (
            <>
              <button type="button" className="add-task-form__btn add-task-form__btn--ghost" onClick={onClose}>
                Keep exploring
              </button>
              <button type="button" className="add-task-form__btn" onClick={startOwn}>
                Start my own jar
              </button>
            </>
          ) : (
            // First focus on open, so Enter moves forward (Skip is one Tab away).
            <button
              type="button"
              className="add-task-form__btn"
              data-autofocus=""
              onClick={() => (last ? onClose() : setStep(step + 1))}
            >
              {last ? 'Got it' : 'Next'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * First-visit guide: three short cards. Skip, "Got it" and Escape all call
 * `onClose`. A modal on desktop, a BottomSheet on mobile.
 */
export function IntroGuide({ onClose }: { onClose: () => void }) {
  return <FormFrame onClose={onClose}>{(headingId) => <IntroBody onClose={onClose} headingId={headingId} />}</FormFrame>
}
