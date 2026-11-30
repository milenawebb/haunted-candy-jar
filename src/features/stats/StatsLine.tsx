import { useEffect } from 'react'
import { useDeskSelection } from '../../hooks/useDeskSelection'
import { useThrottledAnnouncement } from '../../hooks/useThrottledAnnouncement'
import { useTaskStore } from '../tasks/taskStore'
import { freshnessScore } from './freshness'
import { clearedToday, currentStreak } from './streak'
import './StatsLine.css'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** "Your network is 82% fresh". */
export const freshnessText = (score: number) => `Your network is ${score}% fresh`

/** "Streak 3 days, best 7". */
export const streakText = (streak: number, best: number) => `Streak ${plural(streak, 'day')}, best ${best}`

/** "2 people are waiting on the desk", or a calm line when nobody is. */
export const deskText = (count: number) =>
  count === 0 ? 'The desk is clear' : `${count} ${count === 1 ? 'person is' : 'people are'} waiting on the desk`

/**
 * Freshness score and streak (Req 10.1, 10.3, 10.5, 10.9, 13.7), hidden when
 * there are no Persons. Everything is text, and a cleared day adds a check mark
 * with the word "Cleared" so color is never the only cue. A hidden polite live
 * region repeats the numbers, changing at most once per minute. The desk count
 * is recorded here, only while Haunt Speed is 1 (the reducer ignores it
 * otherwise).
 */
export function StatsLine() {
  const { state, dispatch } = useTaskStore()
  // Network wide numbers: they count every jar, whichever one is shown.
  const { allSelection: selection, now } = useDeskSelection()
  const persons = state.extra.persons
  const { stats } = state.extra
  const dueCount = selection.personDueCount
  useEffect(() => {
    dispatch({ type: 'RECORD_DESK_COUNT', count: dueCount })
  }, [dueCount, dispatch])
  const score = freshnessScore(persons, now)
  // The streak pauses while Haunt Speed is above 1: it is read at real time then.
  const statsNow = state.hauntSpeed === 1 ? now : Date.now()
  const streak = currentStreak(stats, statsNow, persons.length)
  const cleared = clearedToday(stats, statsNow)
  const spoken =
    score === null ? '' : `${freshnessText(score)}. ${streakText(streak, stats.bestStreak)}. ${deskText(state.deskCount ?? dueCount)}.`
  const announced = useThrottledAnnouncement(spoken)
  if (score === null) return null
  return (
    <div className="stats-line" data-testid="stats-line">
      <span className="stats-line__item">{freshnessText(score)}</span>
      <span className="stats-line__item">
        {streakText(streak, stats.bestStreak)}
        {cleared && (
          <span className="stats-line__cleared">
            <span aria-hidden="true"> ✓</span> Cleared
          </span>
        )}
      </span>
      <span className="stats-line__live" role="status" aria-live="polite" aria-atomic="true">
        {announced}
      </span>
    </div>
  )
}
