import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => {} }))

import { useToday } from './useToday'

describe('useToday', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 11, 16, 23, 59, 50))
  })
  afterEach(() => { vi.useRealTimers() })

  it('moves on within half a minute of midnight while the window stays open', () => {
    const { result } = renderHook(() => useToday())
    expect(result.current).toBe('2026-12-16')
    act(() => { vi.advanceTimersByTime(30_000) })
    expect(result.current).toBe('2026-12-17')
  })

  it('moves on when the window takes focus, after its timers slept', () => {
    const { result } = renderHook(() => useToday())
    vi.setSystemTime(new Date(2026, 11, 18, 9, 0))
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(result.current).toBe('2026-12-18')
  })

  it('draws nothing again while the day is the same', () => {
    let draws = 0
    renderHook(() => { draws += 1; return useToday() })
    vi.setSystemTime(new Date(2026, 11, 16, 8, 0))
    const first = draws
    act(() => { vi.advanceTimersByTime(300_000) })
    expect(draws).toBe(first)
  })
})
