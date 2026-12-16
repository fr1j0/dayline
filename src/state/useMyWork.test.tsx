import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, waitFor, act } from '@testing-library/react'

const files = new Map<string, Map<string, unknown>>()
const gate = { settingsLoad: null as Promise<void> | null, cacheFail: false }
const invokeMock = vi.fn()
const fetchMineMock = vi.fn()

vi.mock('@tauri-apps/api/core', () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }))
vi.mock('@tauri-apps/plugin-store', () => ({
  load: vi.fn(async (name: string) => {
    if (name === 'settings.json' && gate.settingsLoad) await gate.settingsLoad
    if (name === 'cache.json' && gate.cacheFail) throw new Error('disk')
    if (!files.has(name)) files.set(name, new Map())
    const m = files.get(name)!
    return {
      get: async (k: string) => m.get(k),
      set: async (k: string, v: unknown) => { m.set(k, v) },
      delete: async (k: string) => { m.delete(k) },
      save: async () => {},
      onKeyChange: async () => () => {},
    }
  }),
}))
vi.mock('../data/fetchMine', () => ({ fetchMine: (...a: unknown[]) => fetchMineMock(...a) }))

import { useMyWork } from './useMyWork'
import { DEFAULT_SETTINGS } from './settings'

const result = { viewer: 'me', items: [], reviews: [], projects: [] }

beforeEach(() => {
  files.clear()
  gate.settingsLoad = null
  gate.cacheFail = false
  invokeMock.mockReset()
  fetchMineMock.mockReset()
  invokeMock.mockImplementation(async (cmd: string) => (cmd === 'token_exists' ? true : cmd === 'token_get' ? 'tok' : undefined))
  fetchMineMock.mockResolvedValue(result)
})

describe('useMyWork', () => {
  it('does not fetch before settings have loaded, even on focus', async () => {
    let release!: () => void
    gate.settingsLoad = new Promise<void>((r) => { release = r })
    files.set('settings.json', new Map([['settings', { mine: { created: true } }]]))
    renderHook(() => useMyWork('main'))
    act(() => { window.dispatchEvent(new Event('focus')) })
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).not.toHaveBeenCalled()
    await act(async () => { release() })
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(1))
    expect(fetchMineMock.mock.calls[0][1]).toMatchObject({ created: true })
  })

  it('recovers from a cache open failure and is not stuck loading', async () => {
    gate.cacheFail = true
    const { result: hook } = renderHook(() => useMyWork('main'))
    await waitFor(() => expect(hook.current.state.kind).toBe('error'))
    gate.cacheFail = false
    act(() => hook.current.refresh())
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalled())
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
  })

  it('refetches when the mine settings change, and once more if a fetch was running', async () => {
    let finish!: () => void
    fetchMineMock.mockImplementationOnce(() => new Promise((r) => { finish = () => r(result) }))
    const { result: hook } = renderHook(() => useMyWork('main'))
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(1))
    act(() => hook.current.setSettings({ ...DEFAULT_SETTINGS, mine: { ...DEFAULT_SETTINGS.mine, created: true } }))
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
    await act(async () => { finish() })
    await waitFor(() => expect(fetchMineMock).toHaveBeenCalledTimes(2))
    expect(fetchMineMock.mock.calls[1][1]).toMatchObject({ created: true })
  })

  it('does not refetch for a settings change that leaves the query alone', async () => {
    const { result: hook } = renderHook(() => useMyWork('main'))
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    act(() => hook.current.setSettings({ ...DEFAULT_SETTINGS, theme: 'dark' }))
    await new Promise((r) => setTimeout(r, 20))
    expect(fetchMineMock).toHaveBeenCalledTimes(1)
  })

  it('panel never fetches and never reads the token', async () => {
    renderHook(() => useMyWork('panel'))
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('token_exists'))
    expect(fetchMineMock).not.toHaveBeenCalled()
    expect(invokeMock).not.toHaveBeenCalledWith('token_get')
  })

  it('derives the auth notice from a stored 401 plus a snapshot (panel)', async () => {
    files.set('cache.json', new Map<string, unknown>([
      ['snapshot', { ...result, fetchedAt: '2026-12-16T09:00:00Z' }],
      ['refreshError', { message: 'Bad credentials', missing: null, status: 401 }],
    ]))
    const { result: hook } = renderHook(() => useMyWork('panel'))
    await waitFor(() => expect(hook.current.state).toMatchObject({ kind: 'ready', notice: { kind: 'auth' } }))
  })

  it('signOut deletes the token, clears the cache and resets the in-memory state', async () => {
    const { result: hook } = renderHook(() => useMyWork('main'))
    await waitFor(() => expect(hook.current.state.kind).toBe('ready'))
    await act(async () => { await hook.current.signOut() })
    expect(invokeMock).toHaveBeenCalledWith('token_delete')
    expect(files.get('cache.json')!.has('snapshot')).toBe(false)
    expect(hook.current.state.kind).toBe('signed_out')
    expect(hook.current.lastUpdated).toBeNull()
  })

  it('exposes the fetched projects for the project filter', async () => {
    const project = { id: 'P1', title: 'Acme App' }
    fetchMineMock.mockResolvedValue({ ...result, projects: [project] })
    const { result: hook } = renderHook(() => useMyWork('main'))
    expect(hook.current.projects).toEqual([])
    await waitFor(() => expect(hook.current.projects).toEqual([project]))
  })
})
