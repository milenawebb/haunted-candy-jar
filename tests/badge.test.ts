import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { updateBadge } from '../src/features/desk/badge'

/** Validates: Requirements 11.1 to 11.4 */
type Nav = { setAppBadge?: unknown; clearAppBadge?: unknown }
const nav = navigator as unknown as Nav

describe('updateBadge', () => {
  beforeEach(() => {
    delete nav.setAppBadge
    delete nav.clearAppBadge
  })
  afterEach(() => {
    delete nav.setAppBadge
    delete nav.clearAppBadge
  })
  it('sets the badge to the count when supported', () => {
    const set = vi.fn().mockResolvedValue(undefined)
    nav.setAppBadge = set
    nav.clearAppBadge = vi.fn()
    updateBadge(3)
    expect(set).toHaveBeenCalledWith(3)
  })
  it('clears the badge at zero', () => {
    const set = vi.fn()
    const clear = vi.fn().mockResolvedValue(undefined)
    nav.setAppBadge = set
    nav.clearAppBadge = clear
    updateBadge(0)
    expect(clear).toHaveBeenCalledTimes(1)
    expect(set).not.toHaveBeenCalled()
  })
  it('does nothing, silently, when the API is missing', () => {
    expect(() => updateBadge(2)).not.toThrow()
    expect(() => updateBadge(0)).not.toThrow()
  })
  it('swallows a thrown error and a rejected promise', async () => {
    nav.setAppBadge = vi.fn(() => {
      throw new Error('nope')
    })
    expect(() => updateBadge(1)).not.toThrow()
    nav.setAppBadge = vi.fn().mockRejectedValue(new Error('denied'))
    expect(() => updateBadge(1)).not.toThrow()
    await Promise.resolve()
  })
  it('never asks for notification permission', () => {
    const ask = vi.fn()
    vi.stubGlobal('Notification', { requestPermission: ask })
    nav.setAppBadge = vi.fn().mockResolvedValue(undefined)
    updateBadge(4)
    updateBadge(0)
    expect(ask).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
