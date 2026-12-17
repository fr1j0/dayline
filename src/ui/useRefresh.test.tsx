import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { RefreshOutcome } from '../state/useMyWork'
import { DONE_MS, useRefresh } from './useRefresh'

afterEach(() => { vi.useRealTimers() })

/** A refresh the test settles by hand. */
function pending() {
  let settle: (o: RefreshOutcome) => void = () => {}
  const fn = vi.fn(() => new Promise<RefreshOutcome>((r) => { settle = r }))
  return { fn, settle: (o: RefreshOutcome) => settle(o) }
}

describe('useRefresh', () => {
  it('is busy while the fetch runs, ignores further asks, then says up to date for 2s', async () => {
    vi.useFakeTimers()
    const r = pending()
    const { result } = renderHook(() => useRefresh(r.fn, false))
    expect(result.current.phase).toBe('idle')
    act(() => result.current.run())
    expect(result.current.phase).toBe('busy')
    act(() => result.current.run())
    expect(r.fn).toHaveBeenCalledTimes(1)
    await act(async () => { r.settle('ok') })
    expect(result.current.phase).toBe('done')
    act(() => { vi.advanceTimersByTime(DONE_MS - 1) })
    expect(result.current.phase).toBe('done')
    act(() => { vi.advanceTimersByTime(1) })
    expect(result.current.phase).toBe('idle')
    expect(DONE_MS).toBe(2000)
  })

  it('goes straight back to idle on a failure, counting it so the button can shake once', async () => {
    const r = pending()
    const { result } = renderHook(() => useRefresh(r.fn, false))
    expect(result.current.failures).toBe(0)
    act(() => result.current.run())
    await act(async () => { r.settle('failed') })
    expect(result.current.phase).toBe('idle')
    expect(result.current.failures).toBe(1)
  })

  it('goes back to idle, with no shake, when the rate limit held the refresh back', async () => {
    const r = pending()
    const { result } = renderHook(() => useRefresh(r.fn, false))
    act(() => result.current.run())
    await act(async () => { r.settle('paused') })
    expect(result.current.phase).toBe('idle')
    expect(result.current.failures).toBe(0)
  })

  it('never sticks busy: a refresh that throws counts as a failure, and the next ask goes through', async () => {
    const fn = vi.fn(() => Promise.reject(new Error('boom')))
    const { result } = renderHook(() => useRefresh(fn, false))
    await act(async () => { result.current.run() })
    expect(result.current.phase).toBe('idle')
    expect(result.current.failures).toBe(1)
    await act(async () => { result.current.run() })
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('asks for nothing while paused, but counts the refusal so the button can answer the key or click', () => {
    const r = pending()
    const { result } = renderHook(() => useRefresh(r.fn, true))
    expect(result.current.refused).toBe(0)
    act(() => result.current.run())
    expect(r.fn).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('idle')
    expect(result.current.refused).toBe(1)
    expect(result.current.failures).toBe(0)
  })

  it('can refresh again while it still says up to date', async () => {
    const r = pending()
    const { result } = renderHook(() => useRefresh(r.fn, false))
    act(() => result.current.run())
    await act(async () => { r.settle('ok') })
    act(() => result.current.run())
    expect(result.current.phase).toBe('busy')
    expect(r.fn).toHaveBeenCalledTimes(2)
  })
})
