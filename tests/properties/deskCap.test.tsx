import { fireEvent, render, screen } from '@testing-library/react'
import fc from 'fast-check'
import { beforeEach, describe, expect, it } from 'vitest'
import App from '../../src/App'
import { DESK_CAP_ERROR } from '../../src/features/settings/SettingsPanel'
import { appReducer, initialAppState } from '../../src/features/tasks/taskReducer'
import { DATA_KEY, saveSeenIntro } from '../../src/utils/persistence'

/** Validates: Requirement 5.3 (Desk cap default 5, range 1 to 20, out of range rejected). */
describe('SET_DESK_CAP', () => {
  it('defaults to 5', () => {
    expect(initialAppState.extra.settings.deskCap).toBe(5)
  })
  it('Validates: Requirement 5.3 (accepts exactly the whole numbers 1 to 20)', () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.integer({ min: -50, max: 50 }), fc.double({ noNaN: false }), fc.constantFrom(NaN, Infinity, 2.5)),
        (cap) => {
          const next = appReducer(initialAppState, { type: 'SET_DESK_CAP', cap })
          const valid = Number.isInteger(cap) && cap >= 1 && cap <= 20
          expect(next.extra.settings.deskCap).toBe(valid ? cap : 5)
          if (!valid) expect(next).toBe(initialAppState)
        },
      ),
      { numRuns: 200 },
    )
  })
  it('keeps the other settings', () => {
    const next = appReducer(initialAppState, { type: 'SET_DESK_CAP', cap: 9 })
    expect(next.extra.settings).toEqual({ ...initialAppState.extra.settings, deskCap: 9 })
  })
})

describe('Desk cap control', () => {
  beforeEach(() => {
    window.localStorage.clear()
    saveSeenIntro()
  })
  const open = () => fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
  const savedCap = () =>
    (JSON.parse(window.localStorage.getItem(DATA_KEY) ?? '{}') as { settings?: { deskCap: number } }).settings?.deskCap

  it('Validates: Requirement 5.3 (help text, Backup and Danger zone headings)', () => {
    render(<App />)
    open()
    expect(screen.getByText('The most people to show on your desk each day. The most overdue come first.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Backup' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Danger zone' })).toBeInTheDocument()
  })
  it('Validates: Requirement 5.3 (labelled field, saves a valid value)', () => {
    render(<App />)
    open()
    const field = screen.getByLabelText('Daily reach-outs')
    expect(field).toHaveValue(5)
    fireEvent.change(field, { target: { value: '8' } })
    expect(savedCap()).toBe(8)
    expect(screen.queryByText(DESK_CAP_ERROR)).toBeNull()
  })

  it('Validates: Requirement 5.3 (rejects 0, 21 and 2.5 with an inline message, keeps the saved cap)', () => {
    render(<App />)
    open()
    const field = screen.getByLabelText('Daily reach-outs')
    for (const bad of ['0', '21', '2.5', '']) {
      fireEvent.change(field, { target: { value: bad } })
      expect(screen.getByRole('alert')).toHaveTextContent(DESK_CAP_ERROR)
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(savedCap() ?? 5).toBe(5)
    }
    // Leaving the field puts the saved value back.
    fireEvent.blur(field)
    expect(field).toHaveValue(5)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
