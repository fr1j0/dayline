import { afterEach, describe, it, expect, vi, beforeEach } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'

const files = new Map<string, Map<string, unknown>>()
const gate = {
  settingsLoad: null as Promise<void> | null, cacheFail: false, cacheSet: null as Promise<void> | null,
  /** A cache key whose write throws. */
  cacheSetThrows: null as string | null,
  /** Holds a cache read after it has read its value. */
  cacheGet: null as Promise<void> | null,
  /** Every cache delete throws. */
  cacheDeleteThrows: false,
}
/** What each save of the cache wrote, in order. */
const cacheSaves: Map<string, unknown>[] = []
const invokeMock = vi.fn()
const fetchMineMock = vi.fn()
const fetchBoardMock = vi.fn()

vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
/** What listens for the Rust side's events, by name. */
const heard = new Map<string, () => void>()
vi.mock('@tauri-apps/api/event', () => ({
  listen: async (name: string, run: () => void) => { heard.set(name, run); return () => { if (heard.get(name) === run) heard.delete(name) } },
}))
vi.mock('@tauri-apps/plugin-store', () => ({
  load: vi.fn(async (name: string) => {
    if (name === 'settings.json' && gate.settingsLoad) await gate.settingsLoad
    if (name === 'cache.json' && gate.cacheFail) throw new Error('disk')
    if (!files.has(name)) files.set(name, new Map())
    const m = files.get(name)!
    return {
      get: async (k: string) => {
        const v = m.get(k)
        if (name === 'cache.json' && gate.cacheGet) await gate.cacheGet
        return v
      },
      set: async (k: string, v: unknown) => {
        if (name === 'cache.json' && gate.cacheSet) await gate.cacheSet
        if (name === 'cache.json' && gate.cacheSetThrows === k) throw new Error('disk full')
        m.set(k, v)
      },
      delete: async (k: string) => {
        if (name === 'cache.json' && gate.cacheDeleteThrows) throw new Error('disk')
        m.delete(k)
      },
      save: async () => { if (name === 'cache.json') cacheSaves.push(new Map(m)) },
      onKeyChange: async () => () => {},
    }
  }),
}))
const clearProjectCacheMock = vi.fn()
vi.mock('../data/fetchMine', () => ({
  fetchMine: (...a: unknown[]) => fetchMineMock(...a), clearProjectCache: () => clearProjectCacheMock(),
  fetchBoard: (...a: unknown[]) => fetchBoardMock(...a), projectIdsOf: () => ['P_b'],
}))
const notify = { granted: true, answer: 'granted' as NotificationPermission }
const sendMock = vi.fn()
const requestMock = vi.fn(async () => notify.answer)
vi.mock('@tauri-apps/plugin-notification', () => ({
  isPermissionGranted: async () => notify.granted,
  requestPermission: () => requestMock(),
  sendNotification: (...a: unknown[]) => sendMock(...a),
  onAction: async () => {},
}))

import { REFRESH_MS, STAY_AWAKE, SYNC_BEAT } from './syncTimer'
import { useMyWork } from './useMyWork'
import { DEFAULT_SETTINGS } from './settings'
import { GithubError, RateLimitError } from '../data/graphql'

const result = { viewer: 'me', items: [], reviews: [], projects: [] }

beforeEach(() => {
  files.clear()
  gate.settingsLoad = null
  gate.cacheFail = false
  gate.cacheSet = null
  gate.cacheSetThrows = null
  gate.cacheGet = null
  gate.cacheDeleteThrows = false
  cacheSaves.length = 0
  invokeMock.mockReset()
  fetchMineMock.mockReset()
  fetchBoardMock.mockReset()
  fetchBoardMock.mockResolvedValue({ items: [], projects: [] })
  invokeMock.mockImplementation(async (cmd: string) => (cmd === 'token_exists' ? true : cmd === 'token_get' ? 'tok' : undefined))
  fetchMineMock.mockResolvedValue(result)
  notify.granted = true
  notify.answer = 'granted'
  sendMock.mockReset()
  requestMock.mockClear()
})

// Invented: an assigned issue whose closing pull request has failing checks.
const failing = {
  id: 'I_310', kind: 'issue', number: 310, repo: 'acme/app', title: 'TextField',
  url: 'https://github.com/acme/app/issues/310', state: 'open', closedReason: null, closedAt: null,
  updatedAt: '2026-12-15T10:00:00Z', issueType: null, labels: [], reasons: ['assigned'], projectValues: [],
  parentId: null, subIssues: [], subIssuesTotal: 0,
  pulls: [{ number: 525, url: 'https://github.com/acme/app/pull/525', state: 'open', isDraft: false, checks: 'fail',
    reviewDecision: null }],
}

const failing2 = { ...failing, id: 'I_311', number: 311, title: 'Select menu', url: 'https://github.com/acme/app/issues/311' }

type Hook = { current: ReturnType<typeof useMyWork> }

/** Refreshes into `items` and waits until that refresh has landed and its notifications have gone out. */
async function refreshWith(hook: Hook, items: unknown[]) {
  const calls = fetchMineMock.mock.calls.length
  fetchMineMock.mockResolvedValue({ ...result, items })
  act(() => hook.current.refresh())
  await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(calls + 1))
  await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
  await act(async () => {})
}

/** The dropdown after its first load, with `items`. */
async function loaded(items: unknown[] = []) {
  fetchMineMock.mockResolvedValue({ ...result, items })
  const { result: hook } = renderHook(() => useMyWork())
  await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
  await act(async () => {})
  return hook
}

describe('useMyWork', () => {
  it('does not fetch before settings have loaded, even on focus', async () => {
    let release!: () => void
    gate.settingsLoad = new Promise<void>((r) => { release = r })
    files.set('settings.json', new Map([['settings', { mine: { created: true } }]]))
    renderHook(() => useMyWork())
    act(() => { window.dispatchEvent(new Event('focus')) })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).not.toHaveBeenCalled()
    await act(async () => { release() })
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(1))
    expect(fetchMineMock.mock.calls[0][1]).toMatchObject({ created: true })
  })

  it('recovers from a cache open failure and is not stuck loading', async () => {
    gate.cacheFail = true
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state.kind).toBe('error'))
    gate.cacheFail = false
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalled())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
  })

  it('refetches when the mine settings change, and once more if a fetch was running', async () => {
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(1))
    act(() => hook.current.setSettings({ ...DEFAULT_SETTINGS, mine: { ...DEFAULT_SETTINGS.mine, created: true } }))
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    expect(fetchMineMock.mock.calls[1][1]).toMatchObject({ created: true })
  })

  it('syncs every 5 minutes while the window is open, every 10 while it is hidden', async () => {
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(false)
    const intervals = vi.spyOn(globalThis, 'setInterval')
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
      await loaded()
      expect(fetchMineMock).toHaveBeenCalledTimes(1)
      const tick = intervals.mock.calls.find(([, ms]) => ms === REFRESH_MS)![0] as () => void
      // Hidden: the 5-minute tick passes, the 10-minute one syncs.
      vi.setSystemTime(new Date(2026, 11, 16, 10, 5))
      act(() => tick())
      await new Promise((r) => setTimeout(r, 20))
      expect(fetchMineMock).toHaveBeenCalledTimes(1)
      vi.setSystemTime(new Date(2026, 11, 16, 10, 10))
      act(() => tick())
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
      await act(async () => {})
      // Open: every tick syncs.
      focused.mockReturnValue(true)
      vi.setSystemTime(new Date(2026, 11, 16, 10, 15))
      act(() => tick())
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    } finally {
      vi.useRealTimers()
      intervals.mockRestore()
      focused.mockRestore()
    }
  })

  it('syncs on the Rust side\'s beat when macOS has paused the page\'s own timer, and never twice for one tick', async () => {
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const intervals = vi.spyOn(globalThis, 'setInterval')
    vi.useFakeTimers({ toFake: ['Date'] })
    const at = (minute: number, second = 0) => vi.setSystemTime(new Date(2026, 11, 16, 10, minute, second))
    const settled = () => new Promise((r) => setTimeout(r, 20))
    try {
      at(0)
      const { unmount } = renderHook(() => useMyWork())
      await waitFor(() => expect(heard.has(SYNC_BEAT)).toBe(true))
      // Tauri sends the page only the events it listens for, so it must listen for the ones that keep it awake.
      await waitFor(() => expect(heard.has(STAY_AWAKE)).toBe(true))
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(1))
      await act(settled)
      const timer = intervals.mock.calls.find(([, ms]) => ms === REFRESH_MS)![0] as () => void
      const beat = heard.get(SYNC_BEAT)!
      // Both at once, the timer a little later: one sync.
      at(5)
      await act(async () => { beat(); await settled() })
      at(5, 3)
      await act(async () => { timer(); await settled() })
      expect(fetchMineMock).toHaveBeenCalledTimes(2)
      // The timer is paused from here: the beat alone goes on, on time.
      at(10)
      await act(async () => { beat(); await settled() })
      expect(fetchMineMock).toHaveBeenCalledTimes(3)
      // Hidden, it keeps the slower pace.
      focused.mockReturnValue(false)
      at(15)
      await act(async () => { beat(); await settled() })
      expect(fetchMineMock).toHaveBeenCalledTimes(3)
      at(20)
      await act(async () => { beat(); await settled() })
      expect(fetchMineMock).toHaveBeenCalledTimes(4)
      unmount()
      expect(heard.has(SYNC_BEAT)).toBe(false)
      expect(heard.has(STAY_AWAKE)).toBe(false)
    } finally {
      vi.useRealTimers()
      intervals.mockRestore()
      focused.mockRestore()
    }
  })

  it('does not refetch for a settings change that leaves the query alone', async () => {
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    act(() => hook.current.setSettings({ ...DEFAULT_SETTINGS, theme: 'dark' }))
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
  })

  it('puts each settings update on top of the one before it, with no render between', async () => {
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    act(() => {
      const { updateSettings } = hook.current
      updateSettings({ theme: 'dark' })
      updateSettings({ pinned: true })
      updateSettings((now) => ({ pinned: !now.pinned, view: 'table' }))
    })
    expect(hook.current.settings).toEqual({ ...DEFAULT_SETTINGS, theme: 'dark', pinned: false, view: 'table' })
  })

  it('refreshes each time the dropdown opens, unless the last fetch finished under three minutes ago', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
      const hook = await loaded()
      vi.setSystemTime(new Date(2026, 11, 16, 10, 2, 59))
      act(() => { window.dispatchEvent(new Event('focus')) })
      await new Promise((r) => setTimeout(r, 20))
      expect(fetchMineMock).toHaveBeenCalledTimes(1)
      vi.setSystemTime(new Date(2026, 11, 16, 10, 3, 1))
      act(() => { window.dispatchEvent(new Event('focus')) })
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
      await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
      await act(async () => {})
      // A manual refresh is never held back.
      act(() => hook.current.refresh())
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(['focus', 'online'])('retries on %s right after a failed fetch, but not right after a good one', async (event) => {
    const hook = await loaded()
    act(() => { window.dispatchEvent(new Event(event)) })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
    // A wake with no network yet: the refresh fails, however fresh the last good one was.
    fetchMineMock.mockRejectedValueOnce(new TypeError('Load failed'))
    await act(async () => { await hook.current.refreshNow() })
    expect(hook.current.state).toMatchObject({ kind: 'ready', notice: { kind: 'offline' } })
    act(() => { window.dispatchEvent(new Event(event)) })
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: null }))
  })

  it('runs a manual refresh in full: within the focus floor, past the cached project fields, and says how it went', async () => {
    const hook = await loaded()
    clearProjectCacheMock.mockClear()
    // Just fetched: a show would use the board as it is, but the button fetches, with fresh project fields.
    let outcome: string | undefined
    await act(async () => { outcome = await hook.current.refreshNow() })
    expect(fetchMineMock).toHaveBeenCalledTimes(2)
    expect(clearProjectCacheMock).toHaveBeenCalledTimes(1)
    expect(outcome).toBe('ok')
    fetchMineMock.mockRejectedValueOnce(new Error('offline'))
    await act(async () => { outcome = await hook.current.refreshNow() })
    expect(outcome).toBe('failed')
  })

  it('says a fetch is running, whoever asked for it, for the refresh line', async () => {
    const hook = await loaded()
    expect(hook.current.fetching).toBe(false)
    let finish = () => {}
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    act(() => hook.current.refresh())
    await waitFor(() => expect(hook.current.fetching).toBe(true))
    await act(async () => { finish() })
    await waitFor(() => expect(hook.current.fetching).toBe(false))
  })

  it('joins a refresh already running, then fetches once more for the manual one', async () => {
    const hook = await loaded()
    let finish = () => {}
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    let outcome: string | undefined
    const done = hook.current.refreshNow().then((o) => { outcome = o })
    await act(async () => { finish(); await done })
    expect(fetchMineMock).toHaveBeenCalledTimes(3)
    expect(outcome).toBe('ok')
  })

  it('reports a manual refresh as paused while rate-limited, fetching nothing', async () => {
    const hook = await loaded()
    fetchMineMock.mockRejectedValueOnce(new RateLimitError(new Date(Date.now() + 60_000).toISOString()))
    let outcome: string | undefined
    await act(async () => { outcome = await hook.current.refreshNow() })
    expect(outcome).toBe('paused')
    await act(async () => { outcome = await hook.current.refreshNow() })
    expect(outcome).toBe('paused')
    expect(fetchMineMock).toHaveBeenCalledTimes(2)
  })

  it('backs off until the rate limit resets: no fetch before then, a manual refresh included, then retries by itself', async () => {
    const hook = await loaded()
    fetchMineMock.mockRejectedValueOnce(new RateLimitError(new Date(Date.now() + 200).toISOString()))
    act(() => hook.current.refresh())
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: { kind: 'rate_limited' } }))
    act(() => hook.current.refresh())
    act(() => { window.dispatchEvent(new Event('focus')) })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3), { timeout: 3000 })
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: null }))
  })

  it('keeps backing off after a relaunch inside the rate limit', async () => {
    const until = new Date(Date.now() + 600_000).toISOString()
    files.set('cache.json', new Map<string, unknown>([
      ['snapshot', { ...result, fetchedAt: '2026-12-16T09:00:00Z' }],
      ['refreshError', { message: 'GitHub rate limit reached', missing: null, status: null, resetAt: until }],
    ]))
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: { kind: 'rate_limited', until } }))
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).not.toHaveBeenCalled()
  })

  it('derives the auth notice from a stored 401 plus a snapshot while the first refresh runs', async () => {
    fetchMineMock.mockImplementation(() => new Promise(() => {}))
    files.set('cache.json', new Map<string, unknown>([
      ['snapshot', { ...result, fetchedAt: '2026-12-16T09:00:00Z' }],
      ['refreshError', { message: 'Bad credentials', missing: null, status: 401 }],
    ]))
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: { kind: 'auth' } }))
  })

  it('signOut deletes the token, clears the cache and resets the in-memory state', async () => {
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    await act(async () => { await hook.current.signOut() })
    expect(invokeMock).toHaveBeenCalledWith('token_delete')
    expect(files.get('cache.json')!.has('snapshot')).toBe(false)
    expect(hook.current.state.kind).toBe('signed_out')
    expect(hook.current.lastUpdated).toBeNull()
  })

  it('drops a fetch that lands after sign-out: no cache write and no notification baseline', async () => {
    const hook = await loaded()
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r({ ...result, items: [] }) }))
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await act(async () => { await hook.current.signOut() })
    expect(clearProjectCacheMock).toHaveBeenCalled()
    await act(async () => { finish() })
    await act(async () => {})
    expect(files.get('cache.json')!.has('snapshot')).toBe(false)
    expect(hook.current.state.kind).toBe('signed_out')
    expect(hook.current.lastUpdated).toBeNull()
    // Signed in again, the first load is a first load: it sends nothing.
    await refreshWith(hook, [failing])
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('persists nothing from a cache write that was under way when the user signed out', async () => {
    const hook = await loaded()
    let release!: () => void
    gate.cacheSet = new Promise<void>((r) => { release = r })
    fetchMineMock.mockResolvedValueOnce({ ...result, items: [failing] })
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await act(async () => {})
    await act(async () => { await hook.current.signOut() })
    await act(async () => { release() })
    await act(async () => {})
    const cache = files.get('cache.json')!
    expect(cache.has('snapshot')).toBe(false)
    expect(cache.get('refreshError') ?? null).toBeNull()
    expect(hook.current.state.kind).toBe('signed_out')
  })

  it('still undoes a cache write that throws after the user signed out', async () => {
    const hook = await loaded()
    let release!: () => void
    gate.cacheSet = new Promise<void>((r) => { release = r })
    gate.cacheSetThrows = 'refreshError'
    fetchMineMock.mockResolvedValueOnce({ ...result, items: [failing] })
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await act(async () => {})
    await act(async () => { await hook.current.signOut() })
    const saves = cacheSaves.length
    await act(async () => { release() })
    await act(async () => {})
    expect(files.get('cache.json')!.has('snapshot')).toBe(false)
    // The undone cache is saved, so what the store holds and what is on disk agree.
    expect(cacheSaves.length).toBeGreaterThan(saves)
    expect(cacheSaves[cacheSaves.length - 1].has('snapshot')).toBe(false)
    expect(hook.current.state.kind).toBe('signed_out')
  })

  it('keeps the write error when undoing it after a sign-out fails too, and logs the failed undo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const hook = await loaded()
      let release!: () => void
      gate.cacheSet = new Promise<void>((r) => { release = r })
      gate.cacheSetThrows = 'refreshError'
      fetchMineMock.mockResolvedValueOnce({ ...result, items: [failing] })
      act(() => hook.current.refresh())
      await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
      await act(async () => {})
      await act(async () => { await hook.current.signOut() })
      gate.cacheDeleteThrows = true
      await act(async () => { release() })
      await act(async () => {})
      expect(warn).toHaveBeenCalledWith('Could not clear the cache after a sign-out')
      expect(warn).toHaveBeenCalledWith('Could not write the cache')
      expect(hook.current.state.kind).toBe('signed_out')
    } finally {
      warn.mockRestore()
    }
  })

  it('shows nothing of a cached snapshot read before a sign-out during the initial load', async () => {
    files.set('cache.json', new Map<string, unknown>([['snapshot', { ...result, fetchedAt: '2026-12-15T10:00:00Z' }]]))
    let release!: () => void
    gate.cacheGet = new Promise<void>((r) => { release = r })
    // Every render after the sign-out: the old account's snapshot must never show, not even for a moment.
    let signedOut = false
    const shown: (string | null)[] = []
    const { result: hook } = renderHook(() => {
      const work = useMyWork()
      if (signedOut) shown.push(work.lastUpdated)
      return work
    })
    await act(async () => {})
    // The Keychain is slow to answer the fetch that follows: whatever the initial load set stays on screen meanwhile.
    invokeMock.mockImplementation((cmd: string) => (cmd === 'token_get' ? new Promise(() => {}) : Promise.resolve(undefined)))
    await act(async () => { await hook.current.signOut() })
    signedOut = true
    await act(async () => { release() })
    await act(async () => {})
    expect(shown.filter((u) => u !== null)).toEqual([])
    expect(hook.current.state.kind).toBe('signed_out')
    expect(fetchMineMock).not.toHaveBeenCalled()
  })

  it('persists no refresh error from before the sign-out', async () => {
    const hook = await loaded()
    let release!: () => void
    gate.cacheSet = new Promise<void>((r) => { release = r })
    fetchMineMock.mockRejectedValueOnce(new Error('offline'))
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await act(async () => {})
    await act(async () => { await hook.current.signOut() })
    await act(async () => { release() })
    await act(async () => {})
    expect(files.get('cache.json')!.has('refreshError')).toBe(false)
  })

  it('forgets project fields that a fetch from before the sign-out kept as it landed', async () => {
    const hook = await loaded()
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await act(async () => { await hook.current.signOut() })
    const cleared = clearProjectCacheMock.mock.calls.length
    await act(async () => { finish() })
    await act(async () => {})
    expect(clearProjectCacheMock.mock.calls.length).toBeGreaterThan(cleared)
  })

  it('exposes the fetched projects for the project filter', async () => {
    const project = { id: 'P1', title: 'Acme App' }
    fetchMineMock.mockResolvedValue({ ...result, projects: [project] })
    const { result: hook } = renderHook(() => useMyWork())
    expect(hook.current.projects).toEqual([])
    await waitFor(() => expect(hook.current.projects).toEqual([project]))
  })

  it("greets the signed-in viewer: the profile name's first word, else the login", async () => {
    fetchMineMock.mockResolvedValue({ ...result, viewer: 'alex-dev', viewerName: 'Alex Doe' })
    const { result: hook } = renderHook(() => useMyWork())
    expect(hook.current.name).toBeNull()
    await waitFor(() => expect(hook.current.name).toBe('Alex'))
    fetchMineMock.mockResolvedValue({ ...result, viewer: 'alex-dev', viewerName: null })
    act(() => hook.current.refresh())
    await waitFor(() => expect(hook.current.name).toBe('alex-dev'))
  })

  // These follow failing checks, which are off unless asked for.
  const ALL_ON = { ...DEFAULT_SETTINGS, notifications: { checksFailed: true, reviewed: true, reviewRequested: true, overdue: true }, notify: { on: true, every: 'refresh' as const, whileOpen: true } }
  const allOn = () => files.set('settings.json', new Map([['settings', ALL_ON]]))

  it('notifies what changed since the last refresh, never on the first load', async () => {
    allOn()
    const hook = await loaded([failing])
    expect(sendMock).not.toHaveBeenCalled()
    await refreshWith(hook, [])
    await refreshWith(hook, [failing])
    await waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    expect(sendMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Checks failed', body: '#310 TextField' }))
  })

  it('asks for permission once per session, and stays quiet when denied', async () => {
    allOn()
    notify.granted = false
    notify.answer = 'denied'
    const hook = await loaded()
    await refreshWith(hook, [failing])
    await waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1))
    await refreshWith(hook, [failing, failing2])
    expect(requestMock).toHaveBeenCalledTimes(1)
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('sends once permission is granted on request', async () => {
    allOn()
    notify.granted = false
    const hook = await loaded()
    await refreshWith(hook, [failing])
    await waitFor(() => expect(sendMock).toHaveBeenCalledTimes(1))
    expect(requestMock).toHaveBeenCalledTimes(1)
  })

  it('drops a notification whose session ended while permission was being asked', async () => {
    allOn()
    notify.granted = false
    let answer!: (a: NotificationPermission) => void
    requestMock.mockImplementationOnce(() => new Promise((r) => { answer = r }))
    const hook = await loaded()
    await refreshWith(hook, [failing])
    await waitFor(() => expect(requestMock).toHaveBeenCalledTimes(1))
    await act(async () => { await hook.current.signOut() })
    await act(async () => { answer('granted') })
    await act(async () => {})
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('does not notify when "what counts as mine" changed between the two loads', async () => {
    allOn()
    const hook = await loaded()
    fetchMineMock.mockResolvedValue({ ...result, items: [failing] })
    act(() => hook.current.setSettings({ ...ALL_ON, mine: { ...ALL_ON.mine, created: true } }))
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    await act(async () => {})
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('sends nothing when a notification preference is toggled', async () => {
    allOn()
    const hook = await loaded()
    const off = { ...ALL_ON, notifications: { ...ALL_ON.notifications, checksFailed: false } }
    act(() => hook.current.setSettings(off))
    await refreshWith(hook, [failing])
    act(() => hook.current.setSettings(ALL_ON))
    await refreshWith(hook, [failing])
    expect(sendMock).not.toHaveBeenCalled()
  })

  it('sends nothing when the project filter changes', async () => {
    allOn()
    const hook = await loaded([failing])
    act(() => hook.current.setSettings({ ...ALL_ON, filterProjectId: 'P_other' }))
    await refreshWith(hook, [failing])
    act(() => hook.current.setSettings(ALL_ON))
    await refreshWith(hook, [failing])
    expect(sendMock).not.toHaveBeenCalled()
  })
})

describe('useMyWork: browsing days', () => {
  // Wednesday 16 December 2026, 10:00 in the test zone; the 7-day Done window reaches back to the 9th.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('follows the week settings: the week bar\'s start and weekends, and the board\'s week', async () => {
    files.set('settings.json', new Map([['settings', { weekStart: 'sunday', showWeekends: true }]]))
    const hook = await loaded()
    expect(hook.current.browse.bounds).toMatchObject({ start: 'sunday', weekends: true })
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.mode.week).toEqual({ start: 'sunday', weekends: true })
    // A weekend day can be browsed.
    act(() => hook.current.browse.select('2026-12-13'))
    expect(hook.current.browse.day).toBe('2026-12-13')
  })

  it('shows a chosen day, and today again as null', async () => {
    const hook = await loaded()
    expect(hook.current.browse.day).toBeNull()
    act(() => hook.current.browse.select('2026-12-15'))
    expect(hook.current.browse.day).toBe('2026-12-15')
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.day).toEqual({ date: '2026-12-15' })
    act(() => hook.current.browse.select('2026-12-16'))
    expect(hook.current.browse.day).toBeNull()
  })

  it('steps back with the arrows, and forward no further than today', async () => {
    const hook = await loaded()
    act(() => hook.current.browse.step(1))
    expect(hook.current.browse.day).toBeNull()
    act(() => hook.current.browse.step(-1))
    expect(hook.current.browse.day).toBe('2026-12-15')
    act(() => hook.current.browse.step(1))
    act(() => hook.current.browse.step(1))
    expect(hook.current.browse.day).toBeNull()
  })

  it('moves to the new day when the dropdown shows after midnight, with no fetch to help', async () => {
    const hook = await loaded([
      { ...failing, id: 'I_1', url: 'https://github.com/acme/app/issues/1', state: 'closed', closedReason: 'completed', closedAt: '2026-12-10T05:00:00Z' },
    ])
    expect(hook.current.browse.bounds?.today).toBe('2026-12-16')
    const before = hook.current.state.kind === 'ready' && hook.current.state.board
    fetchMineMock.mockReturnValue(new Promise(() => {}))
    vi.setSystemTime(new Date(2026, 11, 17, 9, 0))
    act(() => heard.get('dropdown-shown')?.())
    expect(hook.current.browse.bounds?.today).toBe('2026-12-17')
    expect(hook.current.browse.day).toBeNull()
    // The board itself is built anew, not only the week bar.
    expect(hook.current.state.kind === 'ready' && hook.current.state.board).not.toBe(before)
    // The day before is now a past day, one step back, and today one step on.
    act(() => hook.current.browse.step(-1))
    expect(hook.current.browse.day).toBe('2026-12-16')
    act(() => hook.current.browse.step(1))
    expect(hook.current.browse.day).toBeNull()
  })

  it('keeps a past day the user is on when the day changes', async () => {
    const hook = await loaded()
    act(() => hook.current.browse.select('2026-12-15'))
    vi.setSystemTime(new Date(2026, 11, 17, 9, 0))
    act(() => heard.get('dropdown-shown')?.())
    expect(hook.current.browse.day).toBe('2026-12-15')
    expect(hook.current.browse.bounds?.today).toBe('2026-12-17')
  })

  it('shows today for a day after today', async () => {
    const hook = await loaded()
    act(() => hook.current.browse.select('2026-12-18'))
    expect(hook.current.browse.day).toBeNull()
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.day).toBeNull()
  })

  it('fetches closed work back to a day before the Done window once, saying it is loading meanwhile', async () => {
    const hook = await loaded()
    expect(fetchMineMock.mock.calls[0][2]).toBe('2026-12-09')
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    act(() => hook.current.browse.select('2026-12-01'))
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    expect(fetchMineMock.mock.calls[1][2]).toBe('2026-12-01')
    expect(hook.current.browse.loading).toBe(true)
    await act(async () => { finish() })
    await waitFor(() => expect(hook.current.browse.loading).toBe(false))
    // Days the fetch now covers need nothing more.
    act(() => hook.current.browse.select('2026-12-02'))
    act(() => hook.current.browse.select('2026-12-08'))
    await act(async () => {})
    expect(fetchMineMock).toHaveBeenCalledTimes(2)
    // Later refreshes keep reaching back, so the day stays covered.
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    expect(fetchMineMock.mock.calls[2][2]).toBe('2026-12-01')
  })

  it('keeps the menu-bar dot on what needs you today', async () => {
    const hook = await loaded([failing])
    const today = hook.current.state.kind === 'ready' ? hook.current.state.board.needsYou : -1
    act(() => hook.current.browse.select('2026-12-11'))
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.needsYou).toBe(today)
  })
})

describe('useMyWork: quick filters and project scope', () => {
  const cardsOf = (hook: Hook) => {
    const st = hook.current.state
    if (st.kind !== 'ready') return []
    return Object.values(st.board.cells).flatMap((lanes) => Object.values(lanes).flat()).map((c) => c.item.number)
  }
  const plainOne = { ...failing2, id: 'I_7', number: 7, pulls: [], projectValues: [{ projectId: 'P_b', updatedAt: '2026-12-15T10:00:00Z', status: null, iterationId: null, size: null, estimate: null, targetDate: null, priority: null }] }

  it('filters the board, while the menu-bar dot still counts everything', async () => {
    const hook = await loaded([failing, plainOne])
    expect(cardsOf(hook).sort((a, b) => a - b)).toEqual([7, 310])
    const dot = hook.current.state.kind === 'ready' ? hook.current.state.board.needsYou : -1
    act(() => hook.current.setSettings({ ...hook.current.settings, filters: ['needsMe'] }))
    expect(cardsOf(hook)).toEqual([310])
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.needsYou).toBe(dot)
  })

  it('fetches the whole board when Mine is taken off, shows it there, and keeps the dot and Your day to my work', async () => {
    const theirs = { ...plainOne, id: 'I_900', number: 900, reasons: [] }
    const hook = await loaded([failing, plainOne])
    expect(fetchBoardMock).not.toHaveBeenCalled()
    const dot = hook.current.state.kind === 'ready' ? hook.current.state.board.needsYou : -1
    fetchBoardMock.mockResolvedValue({ items: [theirs], projects: [] })
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true, filters: [] }))
    await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(1))
    expect(fetchBoardMock.mock.calls[0][1]).toEqual(['P_b'])
    await waitFor(() => expect(cardsOf(hook)).toContain(900))
    expect(cardsOf(hook)).toEqual(expect.arrayContaining([7, 310]))
    expect(hook.current.yourDay && Object.values(hook.current.yourDay.cells).flatMap((l) => Object.values(l).flat())
      .some((c) => c.item.number === 900)).toBe(false)
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.needsYou).toBe(dot)
    // Mine back on: my work only, from what is already fetched.
    act(() => hook.current.setSettings({ ...hook.current.settings, filters: ['mine'] }))
    expect(cardsOf(hook)).not.toContain(900)
    expect(fetchBoardMock).toHaveBeenCalledTimes(1)
  })

  it('tells what a refresh changed from the board before its filters, anew when my work or the whole board lands', async () => {
    const hook = await loaded([failing, plainOne])
    const numbers = () => Object.values(hook.current.news!.board.cells).flatMap((l) => Object.values(l).flat()).map((c) => c.item.number).sort()
    const mine = hook.current.news!
    expect(mine.of).toBe('mine')
    // A filter shows less, and is no news: every card is still there, from the same fetch.
    act(() => hook.current.setSettings({ ...hook.current.settings, filters: ['mine', 'bugs'] }))
    expect(cardsOf(hook)).toEqual([])
    expect(numbers()).toEqual([310, 7])
    expect(hook.current.news!.id).toBe(mine.id)
    // The whole board lands after my work, as a wider set of cards.
    fetchBoardMock.mockResolvedValue({ items: [{ ...plainOne, id: 'I_900', number: 900, reasons: [] }], projects: [] })
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true, filters: [] }))
    await waitFor(() => expect(numbers()).toContain(900))
    expect(hook.current.news!.of).toBe('whole')
    expect(hook.current.news!.id).not.toBe(mine.id)
    // What a fetch goes by is told too.
    const { asked } = hook.current.news!
    act(() => hook.current.setSettings({ ...hook.current.settings, doneWindowDays: 14 }))
    expect(hook.current.news!.asked).not.toBe(asked)
  })

  it('syncs my work each time, and the whole board only every 15 minutes, on Refresh, or further back', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const meta = (id: string) => ({
        id, number: 1, title: `Project ${id}`, owner: 'acme', url: 'https://github.com/orgs/acme/projects/1', colorIndex: 0,
        statusFields: [], iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
      })
      const theirs = { ...plainOne, id: 'I_900', number: 900, reasons: [] }
      const hook = await loaded([failing])
      fetchBoardMock.mockResolvedValue({ items: [theirs], projects: [meta('P_theirs')] })
      act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true, filters: [] }))
      await waitFor(() => expect(cardsOf(hook)).toContain(900))
      expect(fetchBoardMock).toHaveBeenCalledTimes(1)
      for (const minutes of [5, 10]) {
        vi.setSystemTime(Date.now() + 5 * 60_000)
        await refreshWith(hook, [failing, plainOne])
        expect(fetchBoardMock, `${minutes} minutes on`).toHaveBeenCalledTimes(1)
      }
      // Meanwhile it stays, with its projects, beside my fresh work.
      expect(cardsOf(hook)).toEqual(expect.arrayContaining([7, 310, 900]))
      expect(hook.current.projects.map((p) => p.id)).toContain('P_theirs')
      vi.setSystemTime(Date.now() + 5 * 60_000)
      await refreshWith(hook, [failing])
      await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(2))
      await act(async () => { await hook.current.refreshNow() })
      expect(fetchBoardMock).toHaveBeenCalledTimes(3)
      // Closed work from before what it holds: fetched again at once.
      act(() => hook.current.setSettings({ ...hook.current.settings, doneWindowDays: 14 }))
      await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(4))
    } finally {
      vi.useRealTimers()
    }
  })

  describe('the whole board, kept for the next launch', () => {
    const theirs = { ...plainOne, id: 'I_900', number: 900, reasons: [] }
    /** Dayline as it opens on the expanded whole board, or with Mine on. */
    const opened = async (filters: string[] = []) => {
      files.set('settings.json', new Map([['settings', { ...DEFAULT_SETTINGS, expanded: true, filters }]]))
      return loaded([failing])
    }
    /** What a session that showed the whole board leaves behind. */
    const lastSession = async () => {
      fetchBoardMock.mockResolvedValue({ items: [theirs], projects: [] })
      await opened()
      await waitFor(() => expect(files.get('board.json')?.has('board')).toBe(true))
      cleanup()
      fetchBoardMock.mockClear()
    }
    beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }) })
    afterEach(() => { vi.useRealTimers() })

    it('shows it at once, and brings it anew behind', async () => {
      await lastSession()
      vi.setSystemTime(Date.now() + 60 * 60_000)
      let finish!: () => void
      fetchBoardMock.mockReturnValue(new Promise((r) => { finish = () => r({ items: [{ ...theirs, id: 'I_901', number: 901 }], projects: [] }) }))
      const hook = await opened()
      await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(1))
      expect(cardsOf(hook)).toContain(900)
      await act(async () => { finish() })
      await waitFor(() => expect(cardsOf(hook)).toContain(901))
      expect(cardsOf(hook)).not.toContain(900)
    })

    it('does not fetch it again within 15 minutes', async () => {
      await lastSession()
      vi.setSystemTime(Date.now() + 5 * 60_000)
      const hook = await opened()
      await waitFor(() => expect(cardsOf(hook)).toContain(900))
      expect(fetchBoardMock).not.toHaveBeenCalled()
    })

    it('brings an old one anew as Mine is taken off, showing it meanwhile', async () => {
      await lastSession()
      vi.setSystemTime(Date.now() + 60 * 60_000)
      const hook = await opened(['mine'])
      expect(fetchBoardMock).not.toHaveBeenCalled()
      act(() => hook.current.setSettings({ ...hook.current.settings, filters: [] }))
      expect(cardsOf(hook)).toContain(900)
      await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(1))
    })

    it('forgets it on sign-out, and never shows it to another account', async () => {
      await lastSession()
      files.get('cache.json')!.set('snapshot', { ...result, viewer: 'someone-else', fetchedAt: new Date().toISOString() })
      fetchMineMock.mockReturnValue(new Promise(() => {}))
      files.set('settings.json', new Map([['settings', { ...DEFAULT_SETTINGS, expanded: true, filters: [] }]]))
      const { result: hook } = renderHook(() => useMyWork())
      await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
      expect(cardsOf(hook)).not.toContain(900)
      await act(async () => { await hook.current.signOut() })
      expect(files.get('board.json')!.size).toBe(0)
    })

    it('starts without it when it cannot be read', async () => {
      await lastSession()
      files.get('board.json')!.set('board', { items: 'gone wrong' })
      fetchBoardMock.mockResolvedValue({ items: [theirs], projects: [] })
      const hook = await opened()
      await waitFor(() => expect(cardsOf(hook)).toContain(900))
      expect(fetchBoardMock).toHaveBeenCalledTimes(1)
    })
  })

  it('does not fetch the whole board while collapsed, which never shows it, and fetches it on expanding', async () => {
    const hook = await loaded([failing, plainOne])
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: false, filters: [] }))
    await refreshWith(hook, [failing, plainOne])
    expect(fetchBoardMock).not.toHaveBeenCalled()
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true }))
    await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(1))
  })

  it('keeps my work fresh when the whole board fails: no offline notice, and only the expanded board says so', async () => {
    const hook = await loaded([failing, plainOne])
    fetchBoardMock.mockRejectedValue(new GithubError('Resource limits for this query exceeded.', 200))
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true, filters: [] }))
    await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(hook.current.state.kind === 'ready' && hook.current.state.notice).toEqual({ kind: 'board_failed' }))
    expect(await hook.current.refreshNow()).toBe('ok')
    // Collapsed: the mini board is my work alone, which is fresh.
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: false }))
    expect(hook.current.state.kind === 'ready' && hook.current.state.notice).toBeNull()
    // Back expanded, the missing board is fetched again; once it loads, the notice goes.
    fetchBoardMock.mockResolvedValue({ items: [], projects: [] })
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true }))
    await waitFor(() => expect(fetchBoardMock).toHaveBeenCalledTimes(3))
    await waitFor(() => expect(hook.current.state.kind === 'ready' && hook.current.state.notice).toBeNull())
  })

  it('still pauses on a rate limit hit while fetching the whole board', async () => {
    const hook = await loaded([failing, plainOne])
    const until = new Date(Date.now() + 15 * 60_000).toISOString()
    fetchBoardMock.mockRejectedValue(new RateLimitError(until))
    act(() => hook.current.setSettings({ ...hook.current.settings, expanded: true, filters: [] }))
    await waitFor(() => expect(hook.current.state.kind === 'ready' && hook.current.state.notice).toEqual({ kind: 'rate_limited', until }))
  })

  it('drops a scoped project the fetch no longer has, keeping the filters, so nothing shows broken', async () => {
    const meta = (id: string) => ({
      id, number: 1, title: `Project ${id}`, owner: 'acme', url: `https://github.com/orgs/acme/projects/1`, colorIndex: 0,
      statusFields: [], iteration: null, size: null, estimateFieldName: null, targetDateFieldName: null, priority: null,
    })
    fetchMineMock.mockResolvedValue({ ...result, items: [failing, plainOne], projects: [meta('P_b')] })
    const { result: hook } = renderHook(() => useMyWork())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    act(() => hook.current.setSettings({ ...hook.current.settings, filterProjectId: 'P_gone', filters: ['bugs'] }))
    fetchMineMock.mockResolvedValue({ ...result, items: [failing, plainOne], projects: [meta('P_b')] })
    act(() => hook.current.refresh())
    await waitFor(() => expect(hook.current.settings.filterProjectId).toBeNull())
    expect(hook.current.settings.filters).toEqual(['bugs'])
  })

  it('keeps the dropdown whole and on today: its board ignores the quick filters, the project and a browsed day', async () => {
    const hook = await loaded([failing, plainOne])
    act(() => hook.current.setSettings({ ...hook.current.settings, filterProjectId: 'P_b', filters: ['bugs'] }))
    expect(cardsOf(hook)).toEqual([])
    const day = () => (hook.current.yourDay
      ? Object.values(hook.current.yourDay.cells).flatMap((l) => Object.values(l).flat()).map((c) => c.item.number).sort((a, b) => a - b)
      : null)
    expect(day()).toEqual([7, 310])
    expect(hook.current.yourDay?.needsYou).toBe(1)
    act(() => hook.current.browse.step(-1))
    expect(hook.current.browse.day).not.toBeNull()
    expect(hook.current.yourDay?.day ?? null).toBeNull()
    expect(day()).toEqual([7, 310])
  })

  it('keeps the menu-bar dot on every project when one is chosen', async () => {
    const hook = await loaded([failing, plainOne])
    act(() => hook.current.setSettings({ ...hook.current.settings, filterProjectId: 'P_b' }))
    expect(cardsOf(hook)).toEqual([7])
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.needsYou).toBe(1)
  })
})

describe('useMyWork: reaching back', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  // Invented: a pull I reviewed on 30 November, pushed to on 1 December, untouched since.
  const stale = {
    pr: { ...failing, id: 'PR_31', kind: 'pr', number: 31, title: 'Old pull', url: 'https://github.com/acme/app/pull/31',
      reasons: ['review'], updatedAt: '2026-12-01T03:00:00Z', pulls: [] },
    reviewState: 'rereview', requestedBy: 'sam-lee', submittedAt: '2026-11-30T03:00:00Z', submittedDates: ['2026-11-30T03:00:00Z'],
  }

  it("keeps a stale re-review it brought back off today's In progress", async () => {
    const hook = await loaded()
    fetchMineMock.mockResolvedValue({ ...result, reviews: [stale] })
    act(() => hook.current.browse.select('2026-11-30'))
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(hook.current.browse.loading).toBe(false))
    const board = () => (hook.current.state.kind === 'ready' ? hook.current.state.board : null)
    expect(board()?.cells.reviews.done.map((c) => c.item.id)).toEqual(['PR_31'])
    act(() => hook.current.browse.select(null))
    expect(board()?.cells.reviews.progress).toEqual([])
  })

  it('says when the older day could not be fetched, and tries again', async () => {
    const hook = await loaded()
    fetchMineMock.mockRejectedValueOnce(new Error('offline'))
    act(() => hook.current.browse.select('2026-12-01'))
    await waitFor(() => expect(hook.current.browse.failed).toBe(true))
    expect(hook.current.browse.loading).toBe(false)
    act(() => hook.current.browse.retry())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    expect(fetchMineMock.mock.calls[2][2]).toBe('2026-12-01')
    await waitFor(() => expect(hook.current.browse.failed).toBe(false))
  })
})

describe('useMyWork: the week for the recap', () => {
  // Wednesday 16 December 2026, 10:00 in the test zone: the week runs from Monday the 14th.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 16, 10, 0))
  })
  afterEach(() => { vi.useRealTimers() })

  it('reads the fetched work and today over every project, whatever the quick filters', async () => {
    const hook = await loaded([failing])
    act(() => hook.current.setSettings({ ...hook.current.settings, filters: ['bugs'] }))
    const { data } = hook.current.week
    expect(data?.items.map((i) => i.id)).toEqual(['I_310'])
    expect(data?.board.cells.work.progress.map((c) => c.item.id)).toEqual(['I_310'])
    // The quick filters shape the board only: Bugs leaves #310 out of it.
    expect(hook.current.state.kind === 'ready' && hook.current.state.board.cells.work.progress).toEqual([])
    expect(data?.board.cells).toBe(hook.current.yourDay?.cells)
  })

  it('fetches nothing more when the Done window already reaches Monday', async () => {
    const hook = await loaded()
    act(() => hook.current.week.load())
    await act(async () => {})
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
    expect(hook.current.week.loading).toBe(false)
  })

  it('reaches back to Monday once when the Done window is shorter, saying it is loading meanwhile', async () => {
    files.set('settings.json', new Map([['settings', { ...DEFAULT_SETTINGS, doneWindowDays: 1 }]]))
    const hook = await loaded()
    expect(fetchMineMock.mock.calls[0][2]).toBe('2026-12-15')
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    act(() => hook.current.week.load())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    expect(fetchMineMock.mock.calls[1][2]).toBe('2026-12-14')
    expect(hook.current.week.loading).toBe(true)
    await act(async () => { finish() })
    await waitFor(() => expect(hook.current.week.loading).toBe(false))
    act(() => hook.current.week.load())
    await act(async () => {})
    expect(fetchMineMock).toHaveBeenCalledTimes(2)
    // Later refreshes keep reaching back, as for a browsed day.
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    expect(fetchMineMock.mock.calls[2][2]).toBe('2026-12-14')
  })

  it('says when the reach back to Monday failed, and tries again on the next load', async () => {
    files.set('settings.json', new Map([['settings', { ...DEFAULT_SETTINGS, doneWindowDays: 1 }]]))
    const hook = await loaded()
    fetchMineMock.mockRejectedValueOnce(new Error('offline'))
    act(() => hook.current.week.load())
    await waitFor(() => expect(hook.current.week.failed).toBe(true))
    expect(hook.current.week.loading).toBe(false)
    act(() => hook.current.week.load())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(3))
    expect(fetchMineMock.mock.calls[2][2]).toBe('2026-12-14')
    await waitFor(() => expect(hook.current.week.failed).toBe(false))
  })
})
