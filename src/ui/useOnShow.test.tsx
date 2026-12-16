import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useOnShow } from './useOnShow'

const events = vi.hoisted(() => ({ handlers: new Map<string, Set<() => void>>() }))
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, handler: () => void) => {
    if (!events.handlers.has(name)) events.handlers.set(name, new Set())
    events.handlers.get(name)!.add(handler)
    return () => { events.handlers.get(name)!.delete(handler) }
  },
}))
const emit = (name: string) => { for (const h of events.handlers.get(name) ?? []) h() }
const visibility = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

describe('useOnShow', () => {
  beforeEach(() => { events.handlers.clear() })
  afterEach(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' }) })

  it('runs on each dropdown-shown event, with the latest callback', async () => {
    const first = vi.fn()
    const later = vi.fn()
    const { rerender } = renderHook(({ cb }) => useOnShow(cb), { initialProps: { cb: first } })
    await act(async () => {})
    act(() => emit('dropdown-shown'))
    expect(first).toHaveBeenCalledTimes(1)
    rerender({ cb: later })
    act(() => emit('dropdown-shown'))
    expect(later).toHaveBeenCalledTimes(1)
    expect(first).toHaveBeenCalledTimes(1)
    // Re-rendering with a new callback does not listen twice.
    expect(events.handlers.get('dropdown-shown')?.size).toBe(1)
  })

  it('runs once for a show that sends both the event and visibilitychange, and not on a visible page alone', async () => {
    const cb = vi.fn()
    renderHook(() => useOnShow(cb))
    await act(async () => {})
    act(() => { visibility('hidden'); emit('dropdown-shown'); visibility('visible') })
    expect(cb).toHaveBeenCalledTimes(1)
    act(() => { visibility('hidden'); visibility('visible'); emit('dropdown-shown') })
    expect(cb).toHaveBeenCalledTimes(2)
    act(() => { visibility('visible') })
    expect(cb).toHaveBeenCalledTimes(2)
  })

  it('stops listening on unmount', async () => {
    const cb = vi.fn()
    const { unmount } = renderHook(() => useOnShow(cb))
    await act(async () => {})
    unmount()
    await act(async () => {})
    expect(events.handlers.get('dropdown-shown')?.size ?? 0).toBe(0)
    act(() => { visibility('hidden'); visibility('visible') })
    expect(cb).not.toHaveBeenCalled()
  })
})
