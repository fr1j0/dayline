import { useEffect } from 'react'
import { act, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MetricsHistory, WeekRule } from '../domain/types'

const invokeMock = vi.fn()
const fetchHistoryMock = vi.fn()
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('../data/history', () => ({ fetchHistory: (...a: unknown[]) => fetchHistoryMock(...a) }))

import type { RecapData } from '../rules/recap'
import { MetricsView } from '../ui/MetricsView'
import { useReadProgress } from './readProgress'
import { clearMetricsHistory, HISTORY_CACHE_MS, useMetricsHistory, type MetricsHistoryState } from './useMetricsHistory'

const WEEK: WeekRule = { start: 'monday', weekends: false }
// Wednesday 2026-12-16: this week's Monday is 12-14, so the history starts 4 weeks earlier, on 11-16.
const NOW = new Date(2026, 11, 16, 10, 0, 0)

const history = (tag: string) => ({ tag }) as unknown as MetricsHistory
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  invokeMock.mockReset().mockResolvedValue('tok')
  fetchHistoryMock.mockReset().mockResolvedValue(history('one'))
  clearMetricsHistory()
})
afterEach(() => { vi.useRealTimers() })

describe('useMetricsHistory', () => {
  it('fetches once on load and serves the cache for 5 minutes', async () => {
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    expect(fetchHistoryMock).toHaveBeenCalledWith('tok', 'me', '2026-11-16', expect.any(Date), undefined, expect.any(Function), expect.any(Function))
    expect(HISTORY_CACHE_MS).toBe(5 * 60_000)
    expect(result.current.data).toEqual(history('one'))
    expect(result.current.loading).toBe(false)
    await act(async () => { vi.advanceTimersByTime(HISTORY_CACHE_MS - 1000) })
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    // A second mount of the hook reads the same cache.
    const again = renderHook(() => useMetricsHistory('me', WEEK))
    expect(again.result.current.data).toEqual(history('one'))
  })

  it('fetches again after 5 minutes', async () => {
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    fetchHistoryMock.mockResolvedValue(history('two'))
    await act(async () => { vi.advanceTimersByTime(HISTORY_CACHE_MS + 1000) })
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
    expect(result.current.data).toEqual(history('two'))
  })

  it('reads again at once when made to, however fresh, and never beside a read on its way', async () => {
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    act(() => { result.current.load(true); result.current.load(true) })
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
  })

  it('puts each part in the page as it lands, beside what it has, and keeps it if the rest fails', async () => {
    const old = { merged: ['old'], openPulls: ['old'], truncated: { merged: false, open: false } } as unknown as MetricsHistory
    fetchHistoryMock.mockResolvedValueOnce(old)
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    const gate = deferred<MetricsHistory>()
    fetchHistoryMock.mockReturnValueOnce(gate.promise)
    act(() => result.current.load(true))
    await flush()
    const land = fetchHistoryMock.mock.calls[1][6] as (p: object) => void
    act(() => land({ lists: { openPulls: ['new'] }, truncated: { open: true } }))
    const mixed = { merged: ['old'], openPulls: ['new'], truncated: { merged: false, open: true } }
    expect(result.current).toMatchObject({ data: mixed, loading: true })
    await act(async () => { gate.reject(new Error('boom')) })
    await flush()
    expect(result.current).toMatchObject({ data: mixed, loading: false, failed: true })
    expect(renderHook(() => useMetricsHistory('me', WEEK)).result.current.data).toEqual(mixed)
  })

  it('shows no part of a first read, nor one that lands after sign-out', async () => {
    fetchHistoryMock.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    const land = fetchHistoryMock.mock.calls[0][6] as (p: object) => void
    act(() => land({ lists: { openPulls: ['new'] }, truncated: {} }))
    expect(result.current.data).toBeNull()
    act(clearMetricsHistory)
    act(() => land({ lists: { openPulls: ['new'] }, truncated: {} }))
    expect(renderHook(() => useMetricsHistory('me', WEEK)).result.current.data).toBeNull()
  })

  it('tells how far the read is, until sign-out', async () => {
    const half = { part: .5, waiting: [] }
    fetchHistoryMock.mockReturnValue(new Promise(() => {}))
    const { result } = renderHook(() => ({ history: useMetricsHistory('me', WEEK), progress: useReadProgress() }))
    act(() => result.current.history.load())
    await flush()
    const tell = fetchHistoryMock.mock.calls[0][5] as (p: object) => void
    act(() => tell(half))
    expect(result.current.progress).toEqual(half)
    act(clearMetricsHistory)
    act(() => tell(half))
    expect(result.current.progress).toBeNull()
  })

  it('never runs two fetches at once', async () => {
    const gate = deferred<MetricsHistory>()
    fetchHistoryMock.mockReturnValue(gate.promise)
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => { result.current.load(); result.current.load() })
    await flush()
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(true)
    await act(async () => { gate.resolve(history('one')) })
    await flush()
    expect(result.current.loading).toBe(false)
    expect(result.current.data).toEqual(history('one'))
  })

  it('a failure keeps the earlier data and says failed', async () => {
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    fetchHistoryMock.mockRejectedValue(new Error('boom'))
    await act(async () => { vi.advanceTimersByTime(HISTORY_CACHE_MS + 1000) })
    act(() => result.current.load())
    await flush()
    expect(result.current.failed).toBe(true)
    expect(result.current.loading).toBe(false)
    expect(result.current.data).toEqual(history('one'))
  })

  it('asks GitHub nothing while it rate-limits, and has a new load once that ends', async () => {
    const { result, rerender } = renderHook(({ paused }) => useMetricsHistory('me', WEEK, paused), { initialProps: { paused: true } })
    const held = result.current.load
    act(() => held())
    await flush()
    expect(invokeMock).not.toHaveBeenCalled()
    expect(fetchHistoryMock).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ data: null, loading: false, failed: false })
    rerender({ paused: false })
    expect(result.current.load).not.toBe(held)
    act(() => result.current.load())
    await flush()
    expect(result.current.data).toEqual(history('one'))
  })

  it('sign-out clears it', async () => {
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    act(() => clearMetricsHistory())
    const fresh = renderHook(() => useMetricsHistory('me', WEEK))
    expect(fresh.result.current.data).toBeNull()
    act(() => fresh.result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
  })

  it('with no viewer, does nothing', async () => {
    const { result } = renderHook(() => useMetricsHistory(null, WEEK))
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).not.toHaveBeenCalled()
    expect(invokeMock).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ data: null, loading: false, failed: false })
  })

  it('sign-out during a running fetch drops its result', async () => {
    const gate = deferred<MetricsHistory>()
    fetchHistoryMock.mockReturnValueOnce(gate.promise)
    const { result } = renderHook(() => useMetricsHistory('me', WEEK))
    act(() => result.current.load())
    await flush()
    act(() => clearMetricsHistory())
    await act(async () => { gate.resolve(history('late')) })
    await flush()
    const fresh = renderHook(() => useMetricsHistory('me', WEEK))
    expect(fresh.result.current.data).toBeNull()
    act(() => fresh.result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
  })

  it('a different week start fetches again, from its own first day', async () => {
    const sunday: WeekRule = { start: 'sunday', weekends: false }
    const { result, rerender } = renderHook(({ w }) => useMetricsHistory('me', w), { initialProps: { w: WEEK } })
    act(() => result.current.load())
    await flush()
    rerender({ w: sunday })
    act(() => result.current.load())
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
    expect(fetchHistoryMock.mock.calls[0][2]).toBe('2026-11-16')
    expect(fetchHistoryMock.mock.calls[1][2]).toBe('2026-11-15')
  })

  it('fetches the new week by itself when the week turns over while the page is open', async () => {
    // As the app has it: the hook above, and a page below that loads whenever `load` changes.
    let seen!: MetricsHistoryState
    const Page = ({ history }: { history: MetricsHistoryState }) => {
      const { load } = history
      useEffect(() => { load() }, [load])
      return null
    }
    const Host = () => {
      seen = useMetricsHistory('me', WEEK)
      return <Page history={seen} />
    }
    const { rerender } = render(<Host />)
    await flush()
    rerender(<Host />)
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    const gate = deferred<MetricsHistory>()
    fetchHistoryMock.mockReturnValueOnce(gate.promise)
    vi.setSystemTime(new Date(2026, 11, 21, 0, 1))
    rerender(<Host />)
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
    expect(fetchHistoryMock.mock.calls[1][2]).toBe('2026-11-23')
    expect(seen).toMatchObject({ data: null, loading: true, failed: false })
    await act(async () => { gate.resolve(history('new week')) })
    await flush()
    expect(seen).toMatchObject({ data: history('new week'), loading: false })
  })

  it('a page left open reads the history again with the first board refresh after 5 minutes, and never loops', async () => {
    const empty: MetricsHistory = {
      since: '2026-11-16', fetchedAt: NOW.toISOString(), merged: [], closedIssues: [], requests: [], openPulls: [],
      truncated: { merged: false, issues: false, requests: false, waiting: false, open: false },
    }
    fetchHistoryMock.mockImplementation(async () => ({ ...empty }))
    const loadWeek = () => {}
    const close = () => {}
    const refreshed = () => ({ items: [], reviews: [], projects: [], board: { mode: { kind: 'week' } } }) as unknown as RecapData
    const NOBODY: string[] = []
    const Host = ({ data }: { data: RecapData }) => (
      <MetricsView
        week={{ data, loading: false, failed: false, load: loadWeek }} history={useMetricsHistory('me', WEEK)} now={NOW} notice={null} cycleView="grid" onCycleView={() => {}}
        openSort={null} onOpenSort={() => {}} reviewSort={null} onReviewSort={() => {}} reviewFilter={NOBODY} onReviewFilter={() => {}} scope={NOBODY} onScope={() => {}} onOpen={() => {}} onClose={close}
      />
    )
    const { rerender } = render(<Host data={refreshed()} />)
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(HISTORY_CACHE_MS - 1000) })
    rerender(<Host data={refreshed()} />)
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(1)
    await act(async () => { vi.advanceTimersByTime(2000) })
    rerender(<Host data={refreshed()} />)
    await flush()
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(2)
    // A read that fails waits for the next refresh too: its own re-render does not start another.
    fetchHistoryMock.mockRejectedValue(new Error('boom'))
    await act(async () => { vi.advanceTimersByTime(HISTORY_CACHE_MS + 1000) })
    rerender(<Host data={refreshed()} />)
    await flush()
    await flush()
    expect(fetchHistoryMock).toHaveBeenCalledTimes(3)
  })

  it('a load that lands after the viewer changed does not set the old viewer\'s data', async () => {
    const gate = deferred<MetricsHistory>()
    fetchHistoryMock.mockReturnValueOnce(gate.promise)
    const { result, rerender } = renderHook(({ v }) => useMetricsHistory(v, WEEK), { initialProps: { v: 'a' } })
    act(() => result.current.load())
    await flush()
    rerender({ v: 'b' })
    await act(async () => { gate.resolve(history('for-a')) })
    await flush()
    expect(result.current.data).toBeNull()
    expect(result.current.loading).toBe(false)
  })
})
