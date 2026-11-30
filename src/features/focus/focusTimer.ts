/**
 * Pure focus timer arithmetic. Every function takes `now` (wall-clock ms) and
 * never reads the real time, so the timer can be tested and survives a reload:
 * the session only stores when it started and how long it was paused.
 */
import type { FocusSession } from '../tasks/taskTypes';

/** A focus session lasts this long unless extended. */
export const FOCUS_MINUTES = 25;
/** "5 more minutes" on the Done? panel. */
export const EXTRA_MINUTES = 5;

const MINUTE_MS = 60_000;

export function newFocusSession(taskId: string, now: number, minutes = FOCUS_MINUTES): FocusSession {
  return { taskId, durationSeconds: Math.round(minutes * 60), startedAt: now };
}

export const isPaused = (s: FocusSession): boolean => s.pausedAt !== undefined && s.pausedAt !== null;

/** Burning time so far (ms). Paused time does not count, and a clock that went backwards never gives a negative. */
export function elapsedMs(s: FocusSession, now: number): number {
  const until = isPaused(s) ? (s.pausedAt as number) : now;
  return Math.max(0, until - s.startedAt - (s.pausedMs ?? 0));
}

export function remainingMs(s: FocusSession, now: number): number {
  return Math.max(0, s.durationSeconds * 1000 - elapsedMs(s, now));
}

export const isTimeUp = (s: FocusSession, now: number): boolean => remainingMs(s, now) === 0;

/** How much candle is left, from 1 (just lit) to 0 (burnt down). */
export function candleLeft(s: FocusSession, now: number): number {
  const total = s.durationSeconds * 1000;
  return total <= 0 ? 0 : remainingMs(s, now) / total;
}

/** "18 min". Rounds up, so the last seconds read "1 min" and only a finished candle reads "0 min". */
export function minutesLabel(ms: number): string {
  return `${Math.ceil(Math.max(0, ms) / MINUTE_MS)} min`;
}

export function pauseFocus(s: FocusSession, now: number): FocusSession {
  if (isPaused(s)) return s;
  return { ...s, pausedAt: Math.max(now, s.startedAt) };
}

export function resumeFocus(s: FocusSession, now: number): FocusSession {
  if (!isPaused(s)) return s;
  const pausedAt = s.pausedAt as number;
  return { ...s, pausedAt: null, pausedMs: (s.pausedMs ?? 0) + Math.max(0, now - pausedAt) };
}

/** A fresh candle of `minutes` from `now` for the same candy ("5 more minutes"). */
export function extendFocus(s: FocusSession, now: number, minutes = EXTRA_MINUTES): FocusSession {
  return newFocusSession(s.taskId, now, minutes);
}
