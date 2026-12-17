import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { WindowSize } from '../rules/windowSize'

const invokeMock = vi.fn(async (..._a: unknown[]): Promise<unknown> => null)
let resized: (() => void) | null = null
const unlisten = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onResized: async (h: () => void) => { resized = h; return () => { resized = null; unlisten() } },
  }),
}))

const { useResizeMemory, RESIZE_SETTLE_MS } = await import('./useResizeMemory')

const save = vi.fn()
const mount = (expanded: boolean, stored: WindowSize | null = null) =>
  renderHook(({ e, s }) => useResizeMemory(e, s, save), { initialProps: { e: expanded, s: stored } })
/** Lets the listener attach and any pending invoke settle. */
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

beforeEach(() => {
  vi.useFakeTimers()
  invokeMock.mockReset()
  invokeMock.mockResolvedValue(null)
  save.mockClear()
  unlisten.mockClear()
  resized = null
})
afterEach(() => vi.useRealTimers())

describe('remembering the expanded size', () => {
  it('saves once a burst of resizes has been still for 300ms, with the size the window settled at', async () => {
    invokeMock.mockResolvedValue({ kind: 'settled', width: 1240, height: 800 })
    mount(true)
    await flush()
    expect(RESIZE_SETTLE_MS).toBe(300)
    resized!()
    vi.advanceTimersByTime(200)
    resized!()
    vi.advanceTimersByTime(299)
    expect(invokeMock).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    await flush()
    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(invokeMock).toHaveBeenCalledWith('dropdown_resized')
    expect(save).toHaveBeenCalledWith({ w: 1240, h: 800 })
  })

  it('saves nothing for Dayline\'s own resizes, which the window reports as none', async () => {
    mount(true)
    await flush()
    resized!()
    vi.advanceTimersByTime(RESIZE_SETTLE_MS)
    await flush()
    expect(invokeMock).toHaveBeenCalledWith('dropdown_resized')
    expect(save).not.toHaveBeenCalled()
  })

  it('asks again after another 300ms while the mouse is still held mid-drag, then saves', async () => {
    invokeMock.mockResolvedValueOnce({ kind: 'held' }).mockResolvedValueOnce({ kind: 'settled', width: 1000, height: 640 })
    mount(true)
    await flush()
    resized!()
    vi.advanceTimersByTime(RESIZE_SETTLE_MS)
    await flush()
    expect(invokeMock).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
    vi.advanceTimersByTime(RESIZE_SETTLE_MS)
    await flush()
    expect(invokeMock).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenCalledWith({ w: 1000, h: 640 })
  })

  it('saves nothing when the settled size is the one already stored', async () => {
    invokeMock.mockResolvedValue({ kind: 'settled', width: 1240, height: 800 })
    mount(true, { w: 1240, h: 800 })
    await flush()
    resized!()
    vi.advanceTimersByTime(RESIZE_SETTLE_MS)
    await flush()
    expect(save).not.toHaveBeenCalled()
  })

  it('does not listen while collapsed, so collapsing never overwrites the stored size', async () => {
    invokeMock.mockResolvedValue({ kind: 'settled', width: 560, height: 470 })
    const { rerender } = mount(true, { w: 1240, h: 800 })
    await flush()
    resized!()
    // Collapsed before the resize settled: the pending save is dropped and the listener goes.
    rerender({ e: false, s: { w: 1240, h: 800 } })
    expect(unlisten).toHaveBeenCalled()
    expect(resized).toBeNull()
    vi.advanceTimersByTime(RESIZE_SETTLE_MS)
    await flush()
    expect(invokeMock).not.toHaveBeenCalled()
    expect(save).not.toHaveBeenCalled()
  })
})
