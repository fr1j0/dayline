import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CHECK_EVERY_MS, LOOK_EVERY_MS, useUpdates, type FoundUpdate, type UpdaterApi } from './useUpdates'

const ON = { auto: true, skipped: null }

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

function fakeUpdate(version = '0.8.2'): FoundUpdate & { finish(): void; fail(): void; report(d: number, t: number | null): void } {
  let gate = deferred<void>()
  let onProgress: (d: number, t: number | null) => void = () => {}
  const u = {
    version, currentVersion: '0.8.1', body: '- New thing.',
    download: vi.fn((cb: (d: number, t: number | null) => void) => { onProgress = cb; gate = deferred<void>(); return gate.promise }),
    install: vi.fn(async () => {}),
    finish: () => gate.resolve(),
    fail: () => gate.reject(new Error('network')),
    report: (d: number, t: number | null) => onProgress(d, t),
  }
  return u
}

function fakeApi(found: FoundUpdate | null | Error = null): UpdaterApi & { check: ReturnType<typeof vi.fn>; restart: ReturnType<typeof vi.fn> } {
  return {
    check: vi.fn(async () => { if (found instanceof Error) throw found; return found }),
    restart: vi.fn(async () => {}),
  }
}

const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve() })

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('useUpdates', () => {
  it('checks at launch and every hour when automatic', async () => {
    const api = fakeApi()
    renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    expect(CHECK_EVERY_MS).toBe(60 * 60 * 1000)
    expect(api.check).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(CHECK_EVERY_MS - LOOK_EVERY_MS) })
    expect(api.check).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(LOOK_EVERY_MS) })
    expect(api.check).toHaveBeenCalledTimes(2)
  })

  it('counts the time the Mac slept, which its timers do not', async () => {
    const api = fakeApi()
    renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    vi.setSystemTime(Date.now() + 8 * CHECK_EVERY_MS)
    await act(async () => { vi.advanceTimersByTime(LOOK_EVERY_MS) })
    expect(api.check).toHaveBeenCalledTimes(2)
  })

  it('checks as Dayline is opened when the last check is an hour old, and not before', async () => {
    const api = fakeApi()
    renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(api.check).toHaveBeenCalledTimes(1)
    vi.setSystemTime(Date.now() + CHECK_EVERY_MS)
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(api.check).toHaveBeenCalledTimes(2)
  })

  it('tries a failed check again within minutes, not an hour later', async () => {
    const api = fakeApi(new Error('offline'))
    renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { vi.advanceTimersByTime(LOOK_EVERY_MS) })
    expect(api.check).toHaveBeenCalledTimes(2)
  })

  it('does not check on its own when automatic is off, only on Check now', async () => {
    const api = fakeApi()
    const { result } = renderHook(() => useUpdates({ auto: false, skipped: null }, () => {}, api))
    await act(async () => { vi.advanceTimersByTime(CHECK_EVERY_MS * 2); window.dispatchEvent(new Event('focus')) })
    expect(api.check).not.toHaveBeenCalled()
    await act(async () => { result.current.checkNow() })
    await flush()
    expect(api.check).toHaveBeenCalledTimes(1)
    expect(result.current.last).toBe('latest')
  })

  it('offers what it found', async () => {
    const { result } = renderHook(() => useUpdates(ON, () => {}, fakeApi(fakeUpdate())))
    await flush()
    expect(result.current.offer).toEqual({ version: '0.8.2', current: '0.8.1', notes: [{ kind: 'Fixed', title: 'New thing', detail: null }] })
    expect(result.current.last).toBe('available')
  })

  it('a failed check is quiet: no offer, no error thrown', async () => {
    const { result } = renderHook(() => useUpdates(ON, () => {}, fakeApi(new Error('offline'))))
    await flush()
    expect(result.current.offer).toBeNull()
    expect(result.current.last).toBe('failed')
  })

  it('Check now while a check runs asks only once', async () => {
    const gate = deferred<FoundUpdate | null>()
    const api = { check: vi.fn(() => gate.promise), restart: vi.fn(async () => {}) }
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    expect(result.current.last).toBe('checking')
    await act(async () => { result.current.checkNow() })
    expect(api.check).toHaveBeenCalledTimes(1)
    await act(async () => { gate.resolve(null) })
    expect(result.current.last).toBe('latest')
  })

  it('installs: downloads with progress, installs, then restarts', async () => {
    const u = fakeUpdate()
    const api = fakeApi(u)
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    expect(result.current.phase).toBe('downloading')
    await act(async () => { u.report(4_300_000, 10_276_045) })
    expect(result.current.progress).toEqual({ done: 4_300_000, total: 10_276_045 })
    await act(async () => { u.finish() })
    await flush()
    expect(u.install).toHaveBeenCalledTimes(1)
    expect(api.restart).toHaveBeenCalledTimes(1)
  })

  it('a failed download says so, and Try again downloads again', async () => {
    const u = fakeUpdate()
    const { result } = renderHook(() => useUpdates(ON, () => {}, fakeApi(u)))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { u.fail() })
    await flush()
    expect(result.current.phase).toBe('failed')
    await act(async () => { result.current.install() })
    expect(u.download).toHaveBeenCalledTimes(2)
    expect(result.current.phase).toBe('downloading')
  })

  it('Cancel goes back to the offer, and a download finishing later installs nothing', async () => {
    const u = fakeUpdate()
    const api = fakeApi(u)
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { result.current.cancel() })
    expect(result.current.phase).toBe('idle')
    expect(result.current.offer?.version).toBe('0.8.2')
    await act(async () => { u.finish() })
    await flush()
    expect(u.install).not.toHaveBeenCalled()
    expect(api.restart).not.toHaveBeenCalled()
  })

  it('Install after Cancel goes on with the download still running, not a second one', async () => {
    const u = fakeUpdate()
    const api = fakeApi(u)
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { result.current.cancel() })
    await act(async () => { u.report(2_000_000, 10_000_000) })
    await act(async () => { result.current.install() })
    expect(u.download).toHaveBeenCalledTimes(1)
    expect(result.current.phase).toBe('downloading')
    expect(result.current.progress).toEqual({ done: 2_000_000, total: 10_000_000 })
    await act(async () => { u.finish() })
    await flush()
    expect(u.install).toHaveBeenCalledTimes(1)
    expect(api.restart).toHaveBeenCalledTimes(1)
  })

  it('checks nothing while an update downloads, so the version offered is the one installed', async () => {
    const u = fakeUpdate()
    const api = fakeApi(u)
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { vi.advanceTimersByTime(CHECK_EVERY_MS) })
    await act(async () => { result.current.checkNow() })
    expect(api.check).toHaveBeenCalledTimes(1)
    await act(async () => { result.current.cancel() })
    await act(async () => { vi.advanceTimersByTime(CHECK_EVERY_MS) })
    expect(api.check).toHaveBeenCalledTimes(2)
  })

  it('once it installs there is no going back: Cancel does nothing, and Dayline restarts', async () => {
    const u = fakeUpdate()
    const gate = deferred<void>()
    u.install = vi.fn(() => gate.promise)
    const api = fakeApi(u)
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { u.finish() })
    await flush()
    expect(result.current.phase).toBe('installing')
    await act(async () => { result.current.cancel() })
    expect(result.current.phase).toBe('installing')
    await act(async () => { gate.resolve() })
    await flush()
    expect(api.restart).toHaveBeenCalledTimes(1)
  })

  it('installed but not restarted is not a failure to install', async () => {
    const u = fakeUpdate()
    const api = fakeApi(u)
    api.restart.mockRejectedValue(new Error('no restart'))
    const { result } = renderHook(() => useUpdates(ON, () => {}, api))
    await flush()
    await act(async () => { result.current.install() })
    await act(async () => { u.finish() })
    await flush()
    expect(result.current.phase).toBe('installed')
  })

  it('waits for the stored settings: no check before they load, none at all if they say automatic is off', async () => {
    const api = fakeApi(fakeUpdate())
    const { rerender, result } = renderHook(({ prefs }) => useUpdates(prefs, () => {}, api), {
      initialProps: { prefs: null as { auto: boolean; skipped: string | null } | null },
    })
    await act(async () => { vi.advanceTimersByTime(CHECK_EVERY_MS) })
    expect(api.check).not.toHaveBeenCalled()
    rerender({ prefs: { auto: false, skipped: null } })
    await flush()
    expect(api.check).not.toHaveBeenCalled()
    expect(result.current.offer).toBeNull()
  })

  it('checks once the stored settings load with automatic on, and honours the version they dismissed', async () => {
    const api = fakeApi(fakeUpdate('0.8.2'))
    const { rerender, result } = renderHook(({ prefs }) => useUpdates(prefs, () => {}, api), {
      initialProps: { prefs: null as { auto: boolean; skipped: string | null } | null },
    })
    rerender({ prefs: { auto: true, skipped: '0.8.2' } })
    await flush()
    expect(api.check).toHaveBeenCalledTimes(1)
    expect(result.current.offer).toBeNull()
  })

  it('Check now offers even a version dismissed with Later: the user asked', async () => {
    const { result } = renderHook(() => useUpdates({ auto: false, skipped: '0.8.2' }, () => {}, fakeApi(fakeUpdate('0.8.2'))))
    await act(async () => { result.current.checkNow() })
    await flush()
    expect(result.current.offer?.version).toBe('0.8.2')
  })

  it('Later remembers the version and drops the offer', async () => {
    const skip = vi.fn()
    const { result } = renderHook(() => useUpdates(ON, skip, fakeApi(fakeUpdate())))
    await flush()
    await act(async () => { result.current.later() })
    expect(skip).toHaveBeenCalledWith('0.8.2')
    expect(result.current.offer).toBeNull()
  })
})
