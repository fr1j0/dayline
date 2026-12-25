import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useLoginItem, type LoginItemApi } from './useLoginItem'

/** macOS's list of login items, as far as Dayline sees it. */
function fakeApi(on: boolean) {
  const mac = { on }
  const api = {
    isEnabled: vi.fn(async () => mac.on),
    enable: vi.fn(async () => { mac.on = true }),
    disable: vi.fn(async () => { mac.on = false }),
  } satisfies LoginItemApi
  return { api, mac }
}

describe('useLoginItem', () => {
  it('asks macOS nothing until Settings is open, then shows what macOS says', async () => {
    const { api } = fakeApi(true)
    const { result, rerender } = renderHook(({ open }) => useLoginItem(open, api), { initialProps: { open: false } })
    expect(api.isEnabled).not.toHaveBeenCalled()
    expect(result.current.on).toBeNull()
    rerender({ open: true })
    await waitFor(() => expect(result.current.on).toBe(true))
  })

  it('reads it again each time Settings opens, as it can change outside Dayline', async () => {
    const { api, mac } = fakeApi(true)
    const { result, rerender } = renderHook(({ open }) => useLoginItem(open, api), { initialProps: { open: true } })
    await waitFor(() => expect(result.current.on).toBe(true))
    rerender({ open: false })
    mac.on = false
    rerender({ open: true })
    await waitFor(() => expect(result.current.on).toBe(false))
  })

  it('turns it on and off', async () => {
    const { api, mac } = fakeApi(false)
    const { result } = renderHook(() => useLoginItem(true, api))
    await waitFor(() => expect(result.current.on).toBe(false))
    await act(async () => result.current.set(true))
    expect(result.current.on).toBe(true)
    expect(mac.on).toBe(true)
    await act(async () => result.current.set(false))
    expect(result.current.on).toBe(false)
    expect(mac.on).toBe(false)
  })

  it('goes back and says so when macOS refuses, until a change works', async () => {
    const { api } = fakeApi(false)
    api.enable.mockRejectedValueOnce(new Error('no'))
    const { result } = renderHook(() => useLoginItem(true, api))
    await waitFor(() => expect(result.current.on).toBe(false))
    await act(async () => result.current.set(true))
    expect(result.current.on).toBe(false)
    expect(result.current.failed).toBe(true)
    await act(async () => result.current.set(true))
    expect(result.current.on).toBe(true)
    expect(result.current.failed).toBe(false)
  })

  it('stays unknown when macOS cannot be read', async () => {
    const { api } = fakeApi(false)
    api.isEnabled.mockRejectedValue(new Error('no'))
    const { result } = renderHook(() => useLoginItem(true, api))
    await act(async () => {})
    expect(result.current.on).toBeNull()
  })

  it('a read that answers after a change does not undo it', async () => {
    const { api } = fakeApi(false)
    let answer!: (on: boolean) => void
    api.isEnabled.mockReturnValueOnce(new Promise<boolean>((r) => { answer = r }))
    const { result } = renderHook(() => useLoginItem(true, api))
    await act(async () => result.current.set(true))
    await act(async () => answer(false))
    expect(result.current.on).toBe(true)
  })
})
